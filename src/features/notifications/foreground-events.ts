import type { PracticumSession } from '../practicum/types';
import type { FineRecord, LeaveRequest, PaymentTransaction, UserRole } from '../../types';

export type ForegroundEvent = { id: string; title: string; body: string; route: string; sessionId?: string };

export const FOREGROUND_NOTIFICATION_DURATION_MS = 3000;

function formatRupiah(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `Rp ${safe.toLocaleString('id-ID')}`;
}

export function dismissForegroundEvent(queue: ForegroundEvent[], target: ForegroundEvent): ForegroundEvent[] {
  return queue.filter((item) => item !== target);
}

export function getSessionEvents(previous: PracticumSession[], current: PracticumSession[]): ForegroundEvent[] {
  const old = new Map(previous.map((session) => [session.id, session]));
  return current.flatMap((session) => {
    const prior = old.get(session.id);
    if ((!prior || prior.status === 'scheduled') && session.status === 'open') {
      return [{ id: `session-open-${session.id}`, title: 'Sesi Praktikum Dibuka', body: `${session.title} sudah dibuka. Silakan lakukan presensi.`, route: '/presensi', sessionId: session.id }];
    }
    if (!prior && session.status === 'scheduled') {
      return [{ id: `session-new-${session.id}`, title: 'Sesi Praktikum Baru', body: `${session.title} telah ditambahkan di ${session.location}.`, route: '/schedule' }];
    }
    if (prior && session.status === 'scheduled' && (prior.startsAt !== session.startsAt || prior.endsAt !== session.endsAt || prior.location !== session.location || prior.labId !== session.labId)) {
      return [{ id: `session-changed-${session.id}`, title: 'Jadwal Praktikum Diperbarui', body: `Jadwal atau lokasi ${session.title} telah diperbarui.`, route: '/schedule' }];
    }
    return [];
  });
}

export function getLeaveEvents(previous: LeaveRequest[], current: LeaveRequest[], role: UserRole): ForegroundEvent[] {
  if (role === 'aslab') return [];
  const old = new Map(previous.map((request) => [request.id, request]));
  return current.flatMap((request) => {
    const prior = old.get(request.id);
    if (role === 'assistant' && !prior && request.status === 'pending') {
      return [{ id: `leave-new-${request.id}`, title: 'Pengajuan Izin Baru', body: 'Ada pengajuan izin praktikan yang perlu ditinjau.', route: '/review-izin' }];
    }
    if (role === 'student' && prior?.status === 'pending' && (request.status === 'approved' || request.status === 'rejected')) {
      const approved = request.status === 'approved';
      return [{ id: `leave-${request.status}-${request.id}`, title: approved ? 'Pengajuan Izin Disetujui' : 'Pengajuan Izin Ditolak', body: `Pengajuan izin Anda ${approved ? 'disetujui' : 'ditolak'} oleh asisten.`, route: '/kehadiran' }];
    }
    return [];
  });
}

export function getAslabFineEvents(previous: FineRecord[], current: FineRecord[]): ForegroundEvent[] {
  const old = new Map(previous.map((fine) => [fine.id, fine]));
  return current.flatMap((fine) => {
    if (fine.isWaived || fine.status === 'waived') return [];
    const prior = old.get(fine.id);
    if (fine.status === 'paid' && prior?.status !== 'paid') {
      return [{
        id: `fine-paid-${fine.id}`,
        title: 'Pembayaran Denda Masuk',
        body: `${fine.studentName} melunasi denda ${fine.sessionTitle} (${formatRupiah(fine.amount)}).`,
        route: '/payments/history',
      }];
    }
    if (!prior) {
      return [{
        id: `fine-new-${fine.id}`,
        title: 'Denda Masuk',
        body: `${fine.studentName} terkena denda ${fine.sessionTitle} (${formatRupiah(fine.amount)}).`,
        route: '/payments/history',
      }];
    }
    return [];
  });
}

export function getStudentFineEvents(previous: FineRecord[], current: FineRecord[]): ForegroundEvent[] {
  const old = new Map(previous.map((fine) => [fine.id, fine]));
  return current.flatMap((fine) => {
    if (fine.isWaived || fine.status === 'waived' || fine.status === 'paid') return [];
    const prior = old.get(fine.id);
    if (!prior) {
      return [{
        id: `student-fine-new-${fine.id}`,
        title: 'Tagihan Denda Baru',
        body: `Terlambat ${fine.minutesLate} menit pada ${fine.sessionTitle} (${formatRupiah(fine.amount)}).`,
        route: '/payments/history',
      }];
    }
    return [];
  });
}

export function getStudentPaymentEvents(
  previous: PaymentTransaction[],
  current: PaymentTransaction[],
): ForegroundEvent[] {
  const old = new Map(previous.map((tx) => [tx.orderId, tx]));
  return current.flatMap((tx) => {
    const prior = old.get(tx.orderId);
    if (prior?.transactionStatus === tx.transactionStatus) return [];
    if (tx.transactionStatus === 'success') {
      return [{
        id: `student-pay-success-${tx.orderId}`,
        title: 'Pembayaran Denda Berhasil',
        body: `Pembayaran ${tx.sessionTitle} (${formatRupiah(tx.grossAmount)}) telah diverifikasi.`,
        route: '/payments/history',
      }];
    }
    if (tx.transactionStatus === 'failed') {
      return [{
        id: `student-pay-failed-${tx.orderId}`,
        title: 'Pembayaran Denda Gagal',
        body: `Transaksi ${tx.sessionTitle} (${formatRupiah(tx.grossAmount)}) gagal atau kedaluwarsa.`,
        route: '/payments/history',
      }];
    }
    if (tx.transactionStatus === 'pending' && prior?.transactionStatus !== 'pending') {
      return [{
        id: `student-pay-pending-${tx.orderId}`,
        title: 'Pembayaran Menunggu Penyelesaian',
        body: `Selesaikan pembayaran ${tx.sessionTitle} (${formatRupiah(tx.grossAmount)}) sebelum kedaluwarsa.`,
        route: '/payments/history',
      }];
    }
    return [];
  });
}
