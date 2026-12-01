import crypto from 'node:crypto';

export type PaymentTransactionStatus = 'pending' | 'success' | 'failed';
export type FineStatus = 'unpaid' | 'pending' | 'paid' | 'waived' | 'failed';

export type MidtransStatusMapping = {
  transactionStatus: PaymentTransactionStatus;
  fineStatus: FineStatus;
};

/**
 * Menghasilkan `order_id` unik yang memenuhi batas panjang Midtrans (maks 50 karakter).
 */
export function buildMidtransOrderId(nowMs: number = Date.now(), randomHex?: string): string {
  const suffix = (randomHex ?? crypto.randomBytes(3).toString('hex')).toUpperCase().slice(0, 6);
  return `FINE-${nowMs}-${suffix}`;
}

/**
 * Memotong nama item agar sesuai batas maksimal 50 karakter pada Midtrans `item_details`.
 */
export function truncateMidtransItemName(name: string, maxLen = 50): string {
  const cleaned = name.trim() || 'Denda Keterlambatan Praktikum';
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(1, maxLen - 3)).trimEnd()}...`;
}

/**
 * Memformat ID item agar memenuhi batas maksimal 50 karakter pada Midtrans `item_details[].id`
 * secara deterministik dan tahan tabrakan menggunakan prefix + hash SHA-256.
 */
export function formatMidtransItemId(itemId: string, maxLen = 50): string {
  const cleaned = itemId.trim() || 'FINE-ITEM';
  if (cleaned.length <= maxLen) return cleaned;

  const hash = crypto.createHash('sha256').update(cleaned, 'utf8').digest('hex').slice(0, 10);
  if (maxLen <= hash.length + 1) {
    return hash.slice(0, Math.max(1, maxLen));
  }

  const prefixLen = maxLen - hash.length - 1;
  return `${cleaned.slice(0, prefixLen)}-${hash}`;
}

/**
 * Menghitung hash SHA-512 sesuai spesifikasi webhook Midtrans:
 * `SHA512(order_id + status_code + gross_amount + server_key)`.
 */
export function computeMidtransSignature(input: {
  orderId: string;
  statusCode: string;
  grossAmount: string;
  serverKey: string;
}): string {
  const raw = `${input.orderId}${input.statusCode}${input.grossAmount}${input.serverKey}`;
  return crypto.createHash('sha512').update(raw, 'utf8').digest('hex').toLowerCase();
}

/**
 * Memverifikasi `signature_key` webhook Midtrans dengan perbandingan waktu konstan (`timingSafeEqual`).
 */
export function verifyMidtransSignature(input: {
  orderId: string;
  statusCode: string;
  grossAmount: string;
  signatureKey: string;
  candidateKeys: readonly string[];
}): boolean {
  const incoming = input.signatureKey.trim().toLowerCase();
  if (!/^[a-f0-9]{128}$/.test(incoming)) {
    return false;
  }

  const incomingBuf = Buffer.from(incoming, 'utf8');
  for (const rawKey of input.candidateKeys) {
    const key = rawKey.trim();
    if (!key) continue;
    const expected = computeMidtransSignature({
      orderId: input.orderId,
      statusCode: input.statusCode,
      grossAmount: input.grossAmount,
      serverKey: key,
    });
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (expectedBuf.length === incomingBuf.length && crypto.timingSafeEqual(expectedBuf, incomingBuf)) {
      return true;
    }
  }

  return false;
}

/**
 * Memetakan `transaction_status` dan `fraud_status` dari Midtrans menjadi status internal aplikasi.
 */
export function mapMidtransStatus(
  transactionStatusRaw: string,
  fraudStatusRaw?: string | null,
): MidtransStatusMapping {
  const txStatus = transactionStatusRaw.trim().toLowerCase();
  const fraudStatus = fraudStatusRaw?.trim().toLowerCase() ?? '';

  if (txStatus === 'settlement') {
    return { transactionStatus: 'success', fineStatus: 'paid' };
  }

  if (txStatus === 'capture') {
    if (fraudStatus === 'challenge') {
      return { transactionStatus: 'pending', fineStatus: 'pending' };
    }
    if (!fraudStatus || fraudStatus === 'accept') {
      return { transactionStatus: 'success', fineStatus: 'paid' };
    }
    return { transactionStatus: 'failed', fineStatus: 'failed' };
  }

  if (txStatus === 'pending' || txStatus === 'authorize') {
    return { transactionStatus: 'pending', fineStatus: 'pending' };
  }

  if (
    txStatus === 'deny' ||
    txStatus === 'cancel' ||
    txStatus === 'expire' ||
    txStatus === 'failure'
  ) {
    return { transactionStatus: 'failed', fineStatus: 'failed' };
  }

  return { transactionStatus: 'pending', fineStatus: 'pending' };
}

/**
 * Menentukan URL API Midtrans berdasarkan flag `MIDTRANS_IS_PRODUCTION`.
 */
export function getMidtransEndpoints(isProduction: boolean): {
  snapCreateUrl: string;
  coreStatusBaseUrl: string;
} {
  if (isProduction) {
    return {
      snapCreateUrl: 'https://app.midtrans.com/snap/v1/transactions',
      coreStatusBaseUrl: 'https://api.midtrans.com/v2',
    };
  }
  return {
    snapCreateUrl: 'https://app.sandbox.midtrans.com/snap/v1/transactions',
    coreStatusBaseUrl: 'https://api.sandbox.midtrans.com/v2',
  };
}
