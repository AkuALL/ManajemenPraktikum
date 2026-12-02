/**
 * Mesin evaluasi keterlambatan, grace period presensi, pembentukan tagihan denda,
 * dan aturan pembebasan denda (FR-12 & FR-13 / AL-03 & AL-04).
 */
import type { FineRecord, FineStatus } from '@/types';

export const DEFAULT_GRACE_PERIOD_MINUTES = 15;
export const DEFAULT_FINE_AMOUNT = 1000;

/**
 * Menghitung total nominal denda keterlambatan berdasarkan kelipatan per menit.
 * Contoh: tarif Rp1.000/menit × 3 menit terlambat = Rp3.000.
 */
export function calculateLateFineAmount(
  minutesLate: number,
  ratePerMinute?: number | null,
): number {
  const safeMinutes =
    typeof minutesLate === 'number' && Number.isFinite(minutesLate) && minutesLate > 0
      ? Math.max(1, Math.round(minutesLate))
      : 0;
  if (safeMinutes <= 0) return 0;

  if (ratePerMinute === 0) return 0;
  const safeRate =
    typeof ratePerMinute === 'number' && Number.isFinite(ratePerMinute) && ratePerMinute > 0
      ? Math.round(ratePerMinute)
      : DEFAULT_FINE_AMOUNT;

  return safeMinutes * safeRate;
}

export type LatenessEvaluationInput = {
  attendedAt: unknown;
  openedAt?: unknown;
  startsAt?: unknown;
  endsAt?: unknown;
  gracePeriodMinutes?: number | null;
};

export type LatenessEvaluationResult = {
  attendanceStatus: 'on_time' | 'late';
  isLate: boolean;
  minutesLate: number;
  deadlineMs: number | null;
  attendedAtMs: number | null;
  baseTimeMs: number | null;
};

export type BuildFinePayloadInput = {
  sessionId: string;
  sessionTitle: string;
  studentId: string;
  studentName: string;
  studentIdentifier: string;
  attendanceId: string;
  amount?: number | null;
  minutesLate: number;
  issuedAt?: string;
};

/**
 * Menghasilkan ID dokumen denda deterministik agar penerbitan tagihan selalu idempoten.
 */
export function buildFineDocId(sessionId: string, studentId: string): string {
  return `fine_${sessionId.trim()}_${studentId.trim()}`;
}

/**
 * Mengonversi nilai waktu (number ms, Date, ISO string, atau Firestore Timestamp) menjadi milidetik epoch.
 */
export function parseTimestampToMs(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }

  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? ms : null;
  }

  if (typeof value === 'object' && value !== null) {
    const candidate = value as { toMillis?: unknown; seconds?: unknown; nanoseconds?: unknown };
    if (typeof candidate.toMillis === 'function') {
      const ms = (candidate.toMillis as () => number)();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof candidate.seconds === 'number' && Number.isFinite(candidate.seconds)) {
      const nanos =
        typeof candidate.nanoseconds === 'number' && Number.isFinite(candidate.nanoseconds)
          ? candidate.nanoseconds
          : 0;
      return candidate.seconds * 1000 + Math.floor(nanos / 1_000_000);
    }
  }

  return null;
}

/**
 * Mengevaluasi apakah presensi tepat waktu atau terlambat terhadap batas grace period.
 * Basis waktu menggunakan jadwal mulai (`startsAt`) sesi bila tersedia, atau fallback ke `openedAt`.
 */
export function evaluateAttendanceLateness(
  input: LatenessEvaluationInput,
): LatenessEvaluationResult {
  const attendedAtMs = parseTimestampToMs(input.attendedAt);
  const openedAtMs = parseTimestampToMs(input.openedAt);
  const startsAtMs = parseTimestampToMs(input.startsAt);
  const endsAtMs = parseTimestampToMs(input.endsAt);
  const baseTimeMs = startsAtMs ?? openedAtMs;

  if (attendedAtMs === null || baseTimeMs === null) {
    return {
      attendanceStatus: 'on_time',
      isLate: false,
      minutesLate: 0,
      deadlineMs: null,
      attendedAtMs,
      baseTimeMs,
    };
  }

  const rawGrace = input.gracePeriodMinutes;
  const graceMinutes =
    typeof rawGrace === 'number' && Number.isFinite(rawGrace)
      ? Math.max(0, rawGrace)
      : DEFAULT_GRACE_PERIOD_MINUTES;

  const deadlineMs = baseTimeMs + graceMinutes * 60_000;
  // Hentikan penghitungan keterlambatan & denda pada jam berakhir sesi (endsAt).
  const effectiveAttendedMs =
    endsAtMs !== null && attendedAtMs > endsAtMs ? endsAtMs : attendedAtMs;

  if (effectiveAttendedMs <= deadlineMs) {
    return {
      attendanceStatus: 'on_time',
      isLate: false,
      minutesLate: 0,
      deadlineMs,
      attendedAtMs,
      baseTimeMs,
    };
  }

  const minutesLate = Math.max(1, Math.ceil((effectiveAttendedMs - deadlineMs) / 60_000));
  return {
    attendanceStatus: 'late',
    isLate: true,
    minutesLate,
    deadlineMs,
    attendedAtMs,
    baseTimeMs,
  };
}

/**
 * Menyusun objek tagihan denda deterministik (`fine_{sessionId}_{studentId}`).
 */
export function buildFineRecordPayload(input: BuildFinePayloadInput): FineRecord {
  const id = buildFineDocId(input.sessionId, input.studentId);
  const minutesLate = Math.max(1, Math.round(input.minutesLate));
  const amount = calculateLateFineAmount(minutesLate, input.amount);

  return {
    id,
    sessionId: input.sessionId,
    sessionTitle: input.sessionTitle.trim() || 'Sesi Praktikum',
    studentId: input.studentId,
    studentName: input.studentName.trim() || 'Praktikan',
    studentIdentifier: input.studentIdentifier.trim() || '-',
    attendanceId: input.attendanceId,
    amount,
    minutesLate,
    status: 'unpaid',
    issuedAt: input.issuedAt ?? new Date().toISOString(),
    paidAt: null,
    transactionId: null,
    isWaived: false,
    waiveReason: null,
  };
}

/**
 * Menentukan apakah tagihan denda harus dibebaskan saat izin praktikan disetujui.
 * Tagihan yang sudah lunas (`paid`) atau sudah dibebaskan (`waived`) tidak diubah.
 */
export function shouldWaiveFine(
  fineStatus: FineStatus,
  leaveStatus: 'pending' | 'approved' | 'rejected',
): boolean {
  return leaveStatus === 'approved' && fineStatus !== 'paid' && fineStatus !== 'waived';
}
