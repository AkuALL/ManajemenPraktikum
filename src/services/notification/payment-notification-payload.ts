/**
 * Builder payload push notification untuk tagihan denda dan hasil pembayaran (FR-18 / AL-09).
 */
import type { Sprint4NotificationType } from '@/types';

export type PaymentNotificationPayload = {
  recipientUids: string[];
  type: Sprint4NotificationType;
  title: string;
  body: string;
  data: {
    fineId: string;
    sessionId?: string;
    orderId?: string;
    route: '/payments/history';
  };
};

function formatRupiah(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `Rp ${safe.toLocaleString('id-ID')}`;
}

export function buildFineIssuedNotificationPayload(input: {
  studentId: string;
  fineId: string;
  sessionId: string;
  sessionTitle: string;
  amount: number;
  minutesLate: number;
}): PaymentNotificationPayload {
  return {
    recipientUids: [input.studentId],
    type: 'FINE_ISSUED',
    title: 'Tagihan Denda Keterlambatan',
    body: `Anda terlambat ${input.minutesLate} menit pada ${input.sessionTitle}. Tagihan sebesar ${formatRupiah(input.amount)} telah diterbitkan.`,
    data: {
      fineId: input.fineId,
      sessionId: input.sessionId,
      route: '/payments/history',
    },
  };
}

export function buildPaymentSuccessNotificationPayload(input: {
  studentId: string;
  fineId: string;
  orderId: string;
  sessionTitle: string;
  grossAmount: number;
}): PaymentNotificationPayload {
  return {
    recipientUids: [input.studentId],
    type: 'PAYMENT_SUCCESS',
    title: 'Pembayaran Denda Berhasil',
    body: `Pembayaran denda ${input.sessionTitle} sebesar ${formatRupiah(input.grossAmount)} telah diverifikasi.`,
    data: {
      fineId: input.fineId,
      orderId: input.orderId,
      route: '/payments/history',
    },
  };
}

export function buildPaymentFailedNotificationPayload(input: {
  studentId: string;
  fineId: string;
  orderId: string;
  sessionTitle: string;
  grossAmount: number;
}): PaymentNotificationPayload {
  return {
    recipientUids: [input.studentId],
    type: 'PAYMENT_FAILED',
    title: 'Pembayaran Denda Gagal',
    body: `Transaksi pembayaran ${input.sessionTitle} sebesar ${formatRupiah(input.grossAmount)} gagal atau kedaluwarsa. Silakan coba lagi.`,
    data: {
      fineId: input.fineId,
      orderId: input.orderId,
      route: '/payments/history',
    },
  };
}
