import { getAuth } from 'firebase-admin/auth';
import { FieldValue } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { onRequest } from 'firebase-functions/v2/https';

import { db, region } from './firebase-admin.js';
import {
  buildMidtransOrderId,
  formatMidtransItemId,
  getMidtransEndpoints,
  mapMidtransStatus,
  truncateMidtransItemName,
  verifyMidtransSignature,
  type FineStatus,
  type PaymentTransactionStatus,
} from './midtrans-helpers.js';

function readBearerToken(authorization: string | undefined): string | null {
  if (!authorization?.startsWith('Bearer ')) {
    return null;
  }
  const token = authorization.slice('Bearer '.length).trim();
  return token || null;
}

function readMidtransConfig(): {
  serverKey: string;
  signatureSecretKey: string;
  isProduction: boolean;
} {
  return {
    serverKey: process.env.MIDTRANS_SERVER_KEY?.trim() ?? '',
    signatureSecretKey: process.env.MIDTRANS_SIGNATURE_SECRET_KEY?.trim() ?? '',
    isProduction: process.env.MIDTRANS_IS_PRODUCTION?.trim().toLowerCase() === 'true',
  };
}

function isValidDocId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && !value.includes('/');
}

type ApplyWebhookUpdateInput = {
  orderId: string;
  transactionStatus: PaymentTransactionStatus;
  fineStatus: FineStatus;
  paymentType: string | null;
  fraudStatus: string | null;
  grossAmountNum: number | null;
  rawCallback: Record<string, unknown>;
};

async function applyTransactionStatusUpdate(
  input: ApplyWebhookUpdateInput,
): Promise<{ found: boolean; idempotent: boolean; fineId?: string }> {
  const txRef = db.collection('paymentTransactions').doc(input.orderId);

  return db.runTransaction(async (tx) => {
    const txSnap = await tx.get(txRef);
    if (!txSnap.exists) {
      return { found: false, idempotent: false };
    }

    const txData = txSnap.data() ?? {};
    const fineId = typeof txData.fineId === 'string' ? txData.fineId : '';
    const existingStatus = typeof txData.transactionStatus === 'string' ? txData.transactionStatus : '';
    const expectedGross =
      typeof txData.grossAmount === 'number' && Number.isFinite(txData.grossAmount)
        ? Math.round(txData.grossAmount)
        : null;

    if (
      input.grossAmountNum !== null &&
      expectedGross !== null &&
      Math.round(input.grossAmountNum) !== expectedGross
    ) {
      throw new Error('AMOUNT_MISMATCH');
    }

    if (existingStatus === 'success') {
      return { found: true, idempotent: true, fineId };
    }

    if (existingStatus === input.transactionStatus && input.transactionStatus !== 'pending') {
      return { found: true, idempotent: true, fineId };
    }

    const fineRef = fineId ? db.collection('fines').doc(fineId) : null;
    const fineSnap = fineRef ? await tx.get(fineRef) : null;
    const fineData = fineSnap?.exists ? (fineSnap.data() ?? {}) : null;

    tx.update(txRef, {
      transactionStatus: input.transactionStatus,
      paymentType: input.paymentType ?? txData.paymentType ?? null,
      fraudStatus: input.fraudStatus ?? txData.fraudStatus ?? null,
      rawCallback: input.rawCallback,
      updatedAt: FieldValue.serverTimestamp(),
    });

    if (fineRef && fineData) {
      const currentFineStatus = typeof fineData.status === 'string' ? fineData.status : '';
      const alreadyFinalized = currentFineStatus === 'paid' || currentFineStatus === 'waived' || fineData.isWaived === true;
      const activeFineTxId = typeof fineData.transactionId === 'string' ? fineData.transactionId.trim() : '';
      const belongsToCurrentOrder = !activeFineTxId || activeFineTxId === input.orderId;

      if (!alreadyFinalized && belongsToCurrentOrder) {
        if (input.fineStatus === 'paid') {
          tx.update(fineRef, {
            status: 'paid',
            paidAt: FieldValue.serverTimestamp(),
            transactionId: input.orderId,
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else {
          tx.update(fineRef, {
            status: input.fineStatus,
            transactionId: input.orderId,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }
    }

    return { found: true, idempotent: false, fineId };
  });
}

/**
 * Membuat transaksi Midtrans Snap di backend menggunakan Server Key (FR-14 / AL-05).
 */
export const createMidtransSnapTransaction = onRequest(
  {
    region,
    cors: true,
    maxInstances: 10,
    timeoutSeconds: 30,
  },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ message: 'Gunakan method POST.' });
      return;
    }

    const idToken = readBearerToken(request.header('authorization'));
    if (!idToken) {
      response.status(401).json({ message: 'Token autentikasi tidak tersedia.' });
      return;
    }

    const body = (request.body ?? {}) as { fineId?: unknown };
    if (!isValidDocId(body.fineId)) {
      response.status(400).json({ message: 'fineId tidak valid.' });
      return;
    }
    const fineId = body.fineId.trim();

    const config = readMidtransConfig();
    if (!config.serverKey) {
      logger.error('MIDTRANS_SERVER_KEY belum dikonfigurasi.');
      response.status(500).json({
        message: 'Konfigurasi MIDTRANS_SERVER_KEY pada server belum tersedia.',
      });
      return;
    }

    try {
      const decodedToken = await getAuth().verifyIdToken(idToken, true);
      const fineRef = db.collection('fines').doc(fineId);
      const fineSnap = await fineRef.get();

      if (!fineSnap.exists) {
        response.status(404).json({ message: 'Tagihan denda tidak ditemukan.' });
        return;
      }

      const fine = fineSnap.data() ?? {};
      if (fine.studentId !== decodedToken.uid) {
        response.status(403).json({ message: 'Anda tidak memiliki akses ke tagihan ini.' });
        return;
      }

      if (fine.status === 'paid') {
        response.status(409).json({ message: 'Tagihan denda sudah lunas.' });
        return;
      }

      if (fine.status === 'waived' || fine.isWaived === true) {
        response.status(409).json({ message: 'Tagihan denda ini telah dibebaskan.' });
        return;
      }

      const grossAmount =
        typeof fine.amount === 'number' && Number.isFinite(fine.amount) && fine.amount > 0
          ? Math.round(fine.amount)
          : 0;
      if (grossAmount <= 0) {
        response.status(400).json({ message: 'Nominal tagihan denda tidak valid.' });
        return;
      }

      // Gunakan kembali transaksi pending yang masih berlaku (< 23 jam) dan memiliki Snap Token.
      const existingOrderId = typeof fine.transactionId === 'string' ? fine.transactionId.trim() : '';
      if (fine.status === 'pending' && existingOrderId) {
        const existingTxSnap = await db.collection('paymentTransactions').doc(existingOrderId).get();
        const existingTx = existingTxSnap.data();
        const createdAtMs =
          existingTx?.createdAt && typeof existingTx.createdAt.toMillis === 'function'
            ? existingTx.createdAt.toMillis()
            : null;
        const withinSnapLifetime =
          createdAtMs !== null && Date.now() - createdAtMs < 23 * 60 * 60 * 1000;
        if (
          existingTxSnap.exists &&
          withinSnapLifetime &&
          existingTx?.transactionStatus === 'pending' &&
          typeof existingTx.snapToken === 'string' &&
          existingTx.snapToken.length > 0 &&
          typeof existingTx.redirectUrl === 'string' &&
          existingTx.redirectUrl.length > 0
        ) {
          response.status(200).json({
            orderId: existingOrderId,
            fineId,
            snapToken: existingTx.snapToken,
            redirectUrl: existingTx.redirectUrl,
            grossAmount: existingTx.grossAmount ?? grossAmount,
            transactionStatus: 'pending',
            reused: true,
          });
          return;
        }
      }

      const orderId = buildMidtransOrderId();
      const sessionTitle =
        typeof fine.sessionTitle === 'string' && fine.sessionTitle.trim().length > 0
          ? fine.sessionTitle.trim()
          : 'Denda Keterlambatan Praktikum';
      const studentName =
        typeof fine.studentName === 'string' && fine.studentName.trim().length > 0
          ? fine.studentName.trim()
          : 'Praktikan';

      const endpoints = getMidtransEndpoints(config.isProduction);
      const authHeader = `Basic ${Buffer.from(`${config.serverKey}:`, 'utf8').toString('base64')}`;

      const midtransPayload = {
        transaction_details: {
          order_id: orderId,
          gross_amount: grossAmount,
        },
        item_details: [
          {
            id: formatMidtransItemId(fineId),
            price: grossAmount,
            quantity: 1,
            name: truncateMidtransItemName(`Denda: ${sessionTitle}`),
          },
        ],
        customer_details: {
          first_name: studentName,
          ...(typeof decodedToken.email === 'string' && decodedToken.email ? { email: decodedToken.email } : {}),
        },
        custom_field1: fineId,
        custom_field2: decodedToken.uid,
      };

      const midtransRes = await fetch(endpoints.snapCreateUrl, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: authHeader,
        },
        body: JSON.stringify(midtransPayload),
      });

      const midtransData = (await midtransRes.json().catch(() => ({}))) as {
        token?: string;
        redirect_url?: string;
        error_messages?: string[];
      };

      if (!midtransRes.ok || !midtransData.token || !midtransData.redirect_url) {
        logger.error('Midtrans Snap API gagal membuat transaksi.', {
          fineId,
          orderId,
          status: midtransRes.status,
          errors: midtransData.error_messages,
        });
        response.status(502).json({
          message:
            midtransData.error_messages?.[0] ??
            'Gagal membuat transaksi pembayaran pada Midtrans Sandbox.',
        });
        return;
      }

      const batch = db.batch();
      batch.set(db.collection('paymentTransactions').doc(orderId), {
        orderId,
        fineId,
        studentId: decodedToken.uid,
        sessionTitle,
        grossAmount,
        paymentType: null,
        transactionStatus: 'pending',
        snapToken: midtransData.token,
        redirectUrl: midtransData.redirect_url,
        fraudStatus: null,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      batch.update(fineRef, {
        status: 'pending',
        transactionId: orderId,
        updatedAt: FieldValue.serverTimestamp(),
      });
      await batch.commit();

      response.status(200).json({
        orderId,
        fineId,
        snapToken: midtransData.token,
        redirectUrl: midtransData.redirect_url,
        grossAmount,
        transactionStatus: 'pending',
        reused: false,
      });
    } catch (error) {
      logger.error('Gagal memproses createMidtransSnapTransaction.', {
        fineId,
        error: error instanceof Error ? error.message : String(error),
      });
      response.status(500).json({
        message: 'Terjadi kesalahan saat menyiapkan transaksi Midtrans.',
      });
    }
  },
);

/**
 * Webhook callback resmi Midtrans Sandbox untuk verifikasi signature_key
 * dan pembaruan status tagihan serta transaksi secara idempoten (FR-15 / AL-06).
 */
export const midtransWebhook = onRequest(
  {
    region,
    cors: true,
    maxInstances: 10,
    timeoutSeconds: 30,
  },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ message: 'Gunakan method POST.' });
      return;
    }

    const config = readMidtransConfig();
    if (!config.serverKey && !config.signatureSecretKey) {
      logger.error('MIDTRANS_SERVER_KEY belum dikonfigurasi untuk verifikasi webhook.');
      response.status(500).json({ message: 'Konfigurasi Midtrans server belum lengkap.' });
      return;
    }

    const payload = (request.body ?? {}) as Record<string, unknown>;
    const orderId = typeof payload.order_id === 'string' ? payload.order_id.trim() : '';
    const statusCode = typeof payload.status_code === 'string' ? payload.status_code.trim() : '';
    const grossAmountRaw =
      typeof payload.gross_amount === 'string'
        ? payload.gross_amount.trim()
        : typeof payload.gross_amount === 'number'
          ? String(payload.gross_amount)
          : '';
    const signatureKey = typeof payload.signature_key === 'string' ? payload.signature_key.trim() : '';
    const rawTxStatus =
      typeof payload.transaction_status === 'string' ? payload.transaction_status.trim() : '';
    const fraudStatus = typeof payload.fraud_status === 'string' ? payload.fraud_status.trim() : null;
    const paymentType = typeof payload.payment_type === 'string' ? payload.payment_type.trim() : null;

    if (!isValidDocId(orderId) || !statusCode || !grossAmountRaw || !signatureKey || !rawTxStatus) {
      response.status(400).json({ message: 'Payload webhook Midtrans tidak lengkap.' });
      return;
    }

    const signatureValid = verifyMidtransSignature({
      orderId,
      statusCode,
      grossAmount: grossAmountRaw,
      signatureKey,
      candidateKeys: [config.serverKey, config.signatureSecretKey],
    });

    if (!signatureValid) {
      logger.warn('Signature webhook Midtrans ditolak.', { orderId, statusCode });
      response.status(403).json({ message: 'Signature webhook tidak valid.' });
      return;
    }

    const mapped = mapMidtransStatus(rawTxStatus, fraudStatus);
    const parsedAmount = Number(grossAmountRaw);
    const grossAmountNum = Number.isFinite(parsedAmount) ? parsedAmount : null;

    try {
      const outcome = await applyTransactionStatusUpdate({
        orderId,
        transactionStatus: mapped.transactionStatus,
        fineStatus: mapped.fineStatus,
        paymentType,
        fraudStatus,
        grossAmountNum,
        rawCallback: {
          status_code: statusCode,
          transaction_status: rawTxStatus,
          fraud_status: fraudStatus,
          payment_type: paymentType,
          transaction_id: typeof payload.transaction_id === 'string' ? payload.transaction_id : null,
          settlement_time: typeof payload.settlement_time === 'string' ? payload.settlement_time : null,
        },
      });

      if (!outcome.found) {
        response.status(404).json({ message: 'Transaksi pembayaran tidak ditemukan.' });
        return;
      }

      response.status(200).json({
        ok: true,
        orderId,
        fineId: outcome.fineId,
        transactionStatus: mapped.transactionStatus,
        idempotent: outcome.idempotent,
      });
    } catch (error) {
      if (error instanceof Error && error.message === 'AMOUNT_MISMATCH') {
        logger.warn('Nominal webhook Midtrans tidak cocok dengan transaksi.', { orderId, grossAmountRaw });
        response.status(400).json({ message: 'Nominal transaksi tidak sesuai.' });
        return;
      }

      logger.error('Gagal memproses webhook Midtrans.', {
        orderId,
        error: error instanceof Error ? error.message : String(error),
      });
      response.status(500).json({ message: 'Gagal memperbarui status pembayaran.' });
    }
  },
);

/**
 * Menyinkronkan status transaksi langsung dari Midtrans Core API di backend
 * (aman tanpa membocorkan Server Key ke client) ketika pengguna kembali dari Snap Checkout.
 */
export const syncMidtransTransactionStatus = onRequest(
  {
    region,
    cors: true,
    maxInstances: 10,
    timeoutSeconds: 30,
  },
  async (request, response) => {
    if (request.method !== 'POST') {
      response.status(405).json({ message: 'Gunakan method POST.' });
      return;
    }

    const idToken = readBearerToken(request.header('authorization'));
    if (!idToken) {
      response.status(401).json({ message: 'Token autentikasi tidak tersedia.' });
      return;
    }

    const body = (request.body ?? {}) as { orderId?: unknown };
    if (!isValidDocId(body.orderId)) {
      response.status(400).json({ message: 'orderId tidak valid.' });
      return;
    }
    const orderId = body.orderId.trim();

    const config = readMidtransConfig();
    if (!config.serverKey) {
      response.status(500).json({ message: 'Konfigurasi MIDTRANS_SERVER_KEY belum tersedia.' });
      return;
    }

    try {
      const decodedToken = await getAuth().verifyIdToken(idToken, true);
      const txSnap = await db.collection('paymentTransactions').doc(orderId).get();
      if (!txSnap.exists) {
        response.status(404).json({ message: 'Transaksi tidak ditemukan.' });
        return;
      }

      const txData = txSnap.data() ?? {};
      if (txData.studentId !== decodedToken.uid) {
        response.status(403).json({ message: 'Akses sinkronisasi transaksi ditolak.' });
        return;
      }

      if (txData.transactionStatus === 'success') {
        response.status(200).json({
          ok: true,
          orderId,
          fineId: txData.fineId,
          transactionStatus: 'success',
          synced: false,
        });
        return;
      }

      const endpoints = getMidtransEndpoints(config.isProduction);
      const authHeader = `Basic ${Buffer.from(`${config.serverKey}:`, 'utf8').toString('base64')}`;
      const statusRes = await fetch(`${endpoints.coreStatusBaseUrl}/${encodeURIComponent(orderId)}/status`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: authHeader,
        },
      });

      const statusPayload = (await statusRes.json().catch(() => ({}))) as Record<string, unknown>;
      const midtransCode = typeof statusPayload.status_code === 'string' ? statusPayload.status_code : '';

      // Jika pengguna menutup Snap sebelum memilih metode bayar, Midtrans mengembalikan status_code 404.
      if (statusRes.status === 404 || midtransCode === '404') {
        response.status(200).json({
          ok: true,
          orderId,
          fineId: txData.fineId,
          transactionStatus: txData.transactionStatus ?? 'pending',
          synced: false,
        });
        return;
      }

      const rawTxStatus =
        typeof statusPayload.transaction_status === 'string' ? statusPayload.transaction_status : '';
      if (!statusRes.ok || !rawTxStatus) {
        response.status(502).json({ message: 'Gagal memeriksa status transaksi ke Midtrans.' });
        return;
      }

      const fraudStatus =
        typeof statusPayload.fraud_status === 'string' ? statusPayload.fraud_status : null;
      const paymentType =
        typeof statusPayload.payment_type === 'string' ? statusPayload.payment_type : null;
      const parsedAmount = Number(statusPayload.gross_amount);
      const mapped = mapMidtransStatus(rawTxStatus, fraudStatus);

      await applyTransactionStatusUpdate({
        orderId,
        transactionStatus: mapped.transactionStatus,
        fineStatus: mapped.fineStatus,
        paymentType,
        fraudStatus,
        grossAmountNum: Number.isFinite(parsedAmount) ? parsedAmount : null,
        rawCallback: {
          status_code: midtransCode || String(statusRes.status),
          transaction_status: rawTxStatus,
          fraud_status: fraudStatus,
          payment_type: paymentType,
          transaction_id:
            typeof statusPayload.transaction_id === 'string' ? statusPayload.transaction_id : null,
        },
      });

      response.status(200).json({
        ok: true,
        orderId,
        fineId: txData.fineId,
        transactionStatus: mapped.transactionStatus,
        synced: true,
      });
    } catch (error) {
      logger.error('Gagal menyinkronkan status transaksi Midtrans.', {
        orderId,
        error: error instanceof Error ? error.message : String(error),
      });
      response.status(500).json({ message: 'Gagal menyinkronkan status transaksi.' });
    }
  },
);
