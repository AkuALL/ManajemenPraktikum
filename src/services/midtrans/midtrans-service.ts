import type { PaymentTransactionStatus } from '@/types';

const MIDTRANS_REGION = 'asia-southeast2';
const MIDTRANS_REQUEST_TIMEOUT_MS = 15_000;

export type CreateSnapTransactionResult = {
  orderId: string;
  fineId: string;
  snapToken: string;
  redirectUrl: string;
  grossAmount: number;
  transactionStatus: PaymentTransactionStatus;
  reused: boolean;
};

export type SyncMidtransStatusResult = {
  ok: boolean;
  orderId: string;
  fineId?: string;
  transactionStatus: PaymentTransactionStatus;
  synced: boolean;
};

function readFunctionUrl(envOverride: string | undefined, functionName: string, projectId?: string): string {
  const override = envOverride?.trim();
  if (override) return override;
  if (!projectId) {
    throw new Error('Project ID Firebase belum dikonfigurasi untuk endpoint Midtrans.');
  }
  return `https://${MIDTRANS_REGION}-${projectId}.cloudfunctions.net/${functionName}`;
}

async function fetchJsonWithAuth<T>(
  url: string,
  idToken: string,
  body: Record<string, unknown>,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MIDTRANS_REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const payload = (await response.json().catch(() => ({}))) as { message?: string } & Partial<T>;
    if (!response.ok) {
      throw new Error(
        typeof payload.message === 'string' && payload.message.trim().length > 0
          ? payload.message
          : 'Permintaan ke layanan pembayaran Midtrans gagal.',
      );
    }

    return payload as T;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('Koneksi ke server Midtrans melebihi batas waktu.');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function getAuthenticatedContext(): Promise<{ idToken: string; projectId?: string }> {
  const { auth, firebaseApp } = await import('@/lib/firebase');
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Silakan masuk kembali sebelum melakukan pembayaran.');
  }
  const idToken = await currentUser.getIdToken();
  return {
    idToken,
    projectId: firebaseApp.options.projectId,
  };
}

/**
 * Meminta backend membuat transaksi Midtrans Sandbox dan mengembalikan Snap Token + Redirect URL (FR-14).
 */
export async function createSnapTransaction(fineId: string): Promise<CreateSnapTransactionResult> {
  const trimmedFineId = fineId.trim();
  if (!trimmedFineId) {
    throw new Error('ID tagihan denda tidak valid.');
  }

  const { idToken, projectId } = await getAuthenticatedContext();
  const url = readFunctionUrl(
    process.env.EXPO_PUBLIC_MIDTRANS_CREATE_TX_URL,
    'createMidtransSnapTransaction',
    projectId,
  );

  const result = await fetchJsonWithAuth<CreateSnapTransactionResult>(url, idToken, {
    fineId: trimmedFineId,
  });

  if (!result.snapToken || !result.redirectUrl || !result.orderId) {
    throw new Error('Respons server Midtrans tidak menyertakan Snap Token yang valid.');
  }

  return result;
}

/**
 * Meminta backend menyinkronkan status transaksi terbaru langsung dari API Midtrans (FR-15).
 */
export async function syncMidtransTransactionStatus(
  orderId: string,
): Promise<SyncMidtransStatusResult> {
  const trimmedOrderId = orderId.trim();
  if (!trimmedOrderId) {
    throw new Error('Order ID transaksi tidak valid.');
  }

  const { idToken, projectId } = await getAuthenticatedContext();
  const url = readFunctionUrl(
    process.env.EXPO_PUBLIC_MIDTRANS_SYNC_STATUS_URL,
    'syncMidtransTransactionStatus',
    projectId,
  );

  return fetchJsonWithAuth<SyncMidtransStatusResult>(url, idToken, {
    orderId: trimmedOrderId,
  });
}
