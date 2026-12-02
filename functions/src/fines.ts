import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { onDocumentCreated, onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';

import { db, region } from './firebase-admin.js';

const DEFAULT_GRACE_PERIOD_MINUTES = 15;
const DEFAULT_FINE_AMOUNT = 1000;

function toMillis(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof value === 'object' && value !== null) {
    const candidate = value as { toMillis?: unknown };
    if (typeof candidate.toMillis === 'function') {
      const ms = (candidate.toMillis as () => number)();
      return Number.isFinite(ms) ? ms : null;
    }
  }
  return null;
}

/**
 * Mengevaluasi keterlambatan presensi terhadap `openedAt + gracePeriodMinutes`
 * dan menerbitkan tepat 1 tagihan denda idempoten (`fine_{sessionId}_{studentId}`).
 */
export const issueFineOnLateAttendance = onDocumentCreated(
  { document: 'attendance/{attendanceId}', region },
  async (event) => {
    const attendance = event.data?.data();
    if (!attendance || attendance.attendanceStatus === 'excused') return;

    const sessionId = typeof attendance.sessionId === 'string' ? attendance.sessionId : '';
    const studentId = typeof attendance.studentId === 'string' ? attendance.studentId : '';
    if (!sessionId || !studentId) return;

    const attendedMs = toMillis(attendance.attendedAt);
    if (attendedMs === null) return;

    const sessionSnap = await db.collection('sessions').doc(sessionId).get();
    if (!sessionSnap.exists) return;
    const session = sessionSnap.data() ?? {};

    let labGrace: number | undefined;
    let labFineAmount: number | undefined;
    if (typeof session.labId === 'string' && session.labId.trim().length > 0) {
      const labSnap = await db.collection('labs').doc(session.labId).get();
      if (labSnap.exists) {
        const labData = labSnap.data() ?? {};
        if (typeof labData.defaultGracePeriodMinutes === 'number') {
          labGrace = labData.defaultGracePeriodMinutes;
        }
        if (typeof labData.defaultFineAmount === 'number') {
          labFineAmount = labData.defaultFineAmount;
        }
      }
    }

    const baseMs = toMillis(session.startsAt) ?? toMillis(session.openedAt);
    if (baseMs === null) return;
    const endsAtMs = toMillis(session.endsAt);

    const rawGrace =
      typeof session.gracePeriodMinutes === 'number'
        ? session.gracePeriodMinutes
        : labGrace ?? DEFAULT_GRACE_PERIOD_MINUTES;
    const graceMinutes = Number.isFinite(rawGrace) ? Math.max(0, rawGrace) : DEFAULT_GRACE_PERIOD_MINUTES;
    const deadlineMs = baseMs + graceMinutes * 60_000;
    // Hentikan penghitungan keterlambatan & denda pada jam berakhir sesi (endsAt).
    const effectiveAttendedMs =
      endsAtMs !== null && attendedMs > endsAtMs ? endsAtMs : attendedMs;

    if (effectiveAttendedMs <= deadlineMs) {
      return;
    }

    // Jika praktikan sudah memiliki izin yang disetujui pada sesi ini, denda dibebaskan.
    const leaveRef = db.collection('leaveRequests').doc(`${sessionId}_${studentId}`);

    const rawAmount =
      typeof session.fineAmount === 'number'
        ? session.fineAmount
        : labFineAmount ?? DEFAULT_FINE_AMOUNT;
    if (rawAmount === 0) return;
    const ratePerMinute =
      Number.isFinite(rawAmount) && rawAmount > 0 ? Math.round(rawAmount) : DEFAULT_FINE_AMOUNT;
    const minutesLate = Math.max(1, Math.ceil((effectiveAttendedMs - deadlineMs) / 60_000));
    const amount = minutesLate * ratePerMinute;
    const fineId = `fine_${sessionId}_${studentId}`;
    const fineRef = db.collection('fines').doc(fineId);

    try {
      await db.runTransaction(async (tx) => {
        const [existing, leave] = await Promise.all([tx.get(fineRef), tx.get(leaveRef)]);
        if (existing.exists || leave.data()?.status === 'approved') return;

        tx.set(fineRef, {
          id: fineId,
          sessionId,
          sessionTitle: typeof session.title === 'string' ? session.title : 'Sesi Praktikum',
          studentId,
          studentName: typeof attendance.studentName === 'string' ? attendance.studentName : 'Praktikan',
          studentIdentifier:
            typeof attendance.studentIdentifier === 'string' ? attendance.studentIdentifier : '-',
          attendanceId: event.params.attendanceId,
          amount,
          minutesLate,
          status: 'unpaid',
          issuedAt: FieldValue.serverTimestamp(),
          paidAt: null,
          transactionId: null,
          isWaived: false,
          waiveReason: null,
        });
      });
    } catch (error) {
      logger.error('Gagal menerbitkan tagihan denda keterlambatan.', {
        fineId,
        sessionId,
        studentId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  },
);

/**
 * Membebaskan/membatalkan tagihan denda (`waived`) secara otomatis ketika izin disetujui (`approved`).
 */
export const waiveFineOnLeaveApproved = onDocumentUpdated(
  { document: 'leaveRequests/{leaveId}', region, retry: true },
  async (event) => {
    if (!event.data) return;
    const before = event.data.before.data();
    const after = event.data.after.data();
    if (before.status === 'approved' || after.status !== 'approved') return;

    const sessionId = typeof after.sessionId === 'string' ? after.sessionId : '';
    const studentId = typeof after.studentId === 'string' ? after.studentId : '';
    if (!sessionId || !studentId) return;

    const fineId = `fine_${sessionId}_${studentId}`;
    const fineRef = db.collection('fines').doc(fineId);

    try {
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(fineRef);
        if (!snap.exists) return;
        const data = snap.data() ?? {};
        if (data.status === 'paid' || data.status === 'waived') return;

        tx.update(fineRef, {
          status: 'waived',
          isWaived: true,
          waiveReason: 'Izin praktikum disetujui (excused absence)',
          updatedAt: FieldValue.serverTimestamp(),
        });
      });
    } catch (error) {
      logger.error('Gagal membebaskan tagihan denda saat izin disetujui.', {
        fineId,
        leaveId: event.params.leaveId,
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  },
);

/**
 * Menutup otomatis sesi praktikum yang jam berakhirnya (`endsAt`) sudah terlewati
 * agar presensi baru tidak lagi diterima dan penghitungan denda berhenti.
 */
export const autoCloseExpiredSessions = onSchedule(
  { schedule: 'every 5 minutes', region },
  async () => {
    const nowMs = Date.now();
    const snapshot = await db
      .collection('sessions')
      .where('status', 'in', ['open', 'scheduled'])
      .get();

    const expiredDocs = snapshot.docs.filter((docSnap) => {
      const endsAtMs = toMillis(docSnap.data().endsAt);
      return endsAtMs !== null && nowMs >= endsAtMs;
    });

    if (expiredDocs.length === 0) return;

    const chunkSize = 400;
    for (let i = 0; i < expiredDocs.length; i += chunkSize) {
      const batch = db.batch();
      for (const docSnap of expiredDocs.slice(i, i + chunkSize)) {
        batch.update(docSnap.ref, {
          status: 'closed',
          closedBy: 'system',
          closedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      await batch.commit();
    }

    logger.info('Menutup otomatis sesi praktikum yang melewati jam berakhir.', {
      closedCount: expiredDocs.length,
    });
  },
);
