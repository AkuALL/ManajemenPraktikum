import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';

import { db } from '@/lib/firebase';
import { hasSessionPolicy, resolveSessionPolicy } from '@/features/practicum/session-policy';
import type { FineRecord, FineStatus } from '@/types';

import {
  buildFineDocId,
  buildFineRecordPayload,
  DEFAULT_FINE_AMOUNT,
  evaluateAttendanceLateness,
  parseTimestampToMs,
  shouldWaiveFine,
  type LatenessEvaluationResult,
} from './grace-period';

export type IssueFineInput = {
  sessionId: string;
  sessionTitle: string;
  studentId: string;
  studentName: string;
  studentIdentifier: string;
  attendanceId: string;
  attendedAt: unknown;
  openedAt?: unknown;
  startsAt?: unknown;
  endsAt?: unknown;
  gracePeriodMinutes?: number | null;
  fineAmount?: number | null;
  skipExistingCheck?: boolean;
};

export type IssueFineResult = {
  evaluation: LatenessEvaluationResult;
  fine: FineRecord | null;
  created: boolean;
};

function sortFinesDesc(items: FineRecord[]): FineRecord[] {
  return [...items].sort((left, right) => right.issuedAt.localeCompare(left.issuedAt));
}

export function normalizeFineDoc(
  id: string,
  data: Record<string, unknown>,
): FineRecord | null {
  if (typeof data.sessionId !== 'string' || typeof data.studentId !== 'string') {
    return null;
  }

  const validStatuses: FineStatus[] = ['unpaid', 'pending', 'paid', 'waived', 'failed'];
  const status = validStatuses.includes(data.status as FineStatus)
    ? (data.status as FineStatus)
    : 'unpaid';

  const issuedMs = parseTimestampToMs(data.issuedAt);
  const paidMs = parseTimestampToMs(data.paidAt);

  return {
    id,
    sessionId: data.sessionId,
    sessionTitle: typeof data.sessionTitle === 'string' ? data.sessionTitle : 'Sesi Praktikum',
    studentId: data.studentId,
    studentName: typeof data.studentName === 'string' ? data.studentName : 'Praktikan',
    studentIdentifier:
      typeof data.studentIdentifier === 'string' ? data.studentIdentifier : '-',
    attendanceId:
      typeof data.attendanceId === 'string'
        ? data.attendanceId
        : `${data.sessionId}_${data.studentId}`,
    amount:
      typeof data.amount === 'number' && Number.isFinite(data.amount)
        ? data.amount
        : DEFAULT_FINE_AMOUNT,
    minutesLate:
      typeof data.minutesLate === 'number' && Number.isFinite(data.minutesLate)
        ? data.minutesLate
        : 0,
    status,
    issuedAt: issuedMs !== null ? new Date(issuedMs).toISOString() : new Date().toISOString(),
    paidAt: paidMs !== null ? new Date(paidMs).toISOString() : null,
    transactionId: typeof data.transactionId === 'string' ? data.transactionId : null,
    isWaived: data.isWaived === true || status === 'waived',
    waiveReason: typeof data.waiveReason === 'string' ? data.waiveReason : null,
  };
}

/**
 * Mengevaluasi keterlambatan presensi dan menerbitkan tepat satu tagihan denda idempoten
 * apabila praktikan melewati grace period (FR-12 & FR-13).
 */
export async function issueFineIfLate(input: IssueFineInput): Promise<IssueFineResult> {
  const evaluation = evaluateAttendanceLateness({
    attendedAt: input.attendedAt,
    openedAt: input.openedAt,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    gracePeriodMinutes: input.gracePeriodMinutes,
  });

  if (!evaluation.isLate || input.fineAmount === 0) {
    return { evaluation, fine: null, created: false };
  }

  const fineId = buildFineDocId(input.sessionId, input.studentId);
  const fineRef = doc(db, 'fines', fineId);
  if (!input.skipExistingCheck) {
    const existing = await getDoc(fineRef);

    if (existing.exists()) {
      return {
        evaluation,
        fine: normalizeFineDoc(existing.id, existing.data()) ?? null,
        created: false,
      };
    }
  }

  const payload = buildFineRecordPayload({
    sessionId: input.sessionId,
    sessionTitle: input.sessionTitle,
    studentId: input.studentId,
    studentName: input.studentName,
    studentIdentifier: input.studentIdentifier,
    attendanceId: input.attendanceId,
    amount: input.fineAmount,
    minutesLate: evaluation.minutesLate,
  });

  await setDoc(fineRef, {
    ...payload,
    issuedAt: serverTimestamp(),
  });

  return { evaluation, fine: payload, created: true };
}

/**
 * Membebaskan tagihan denda (`waived`) ketika pengajuan izin disetujui (`excused absence`).
 * Tidak memodifikasi status kehadiran praktikan dan mengabaikan tagihan yang sudah lunas.
 */
export async function waiveFineForApprovedLeave(input: {
  sessionId: string;
  studentId: string;
  waiveReason?: string;
}): Promise<{ waived: boolean; fineId: string }> {
  const fineId = buildFineDocId(input.sessionId, input.studentId);
  const fineRef = doc(db, 'fines', fineId);
  const existing = await getDoc(fineRef);

  if (!existing.exists()) {
    return { waived: false, fineId };
  }

  const current = normalizeFineDoc(existing.id, existing.data());
  if (!current || !shouldWaiveFine(current.status, 'approved')) {
    return { waived: false, fineId };
  }

  await updateDoc(fineRef, {
    status: 'waived',
    isWaived: true,
    waiveReason: input.waiveReason?.trim() || 'Izin praktikum disetujui (excused absence)',
    updatedAt: serverTimestamp(),
  });

  return { waived: true, fineId };
}

/**
 * Berlangganan daftar denda milik praktikan tertentu secara real-time.
 */
export function subscribeStudentFines(
  studentId: string,
  onData: (fines: FineRecord[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  const q = query(collection(db, 'fines'), where('studentId', '==', studentId));
  return onSnapshot(
    q,
    (snapshot) => {
      const records = snapshot.docs
        .map((snap) => normalizeFineDoc(snap.id, snap.data()))
        .filter((item): item is FineRecord => item !== null);
      onData(sortFinesDesc(records));
    },
    () => {
      onError?.('Data tagihan denda tidak dapat dimuat.');
    },
  );
}

/**
 * Berlangganan seluruh data denda untuk kebutuhan rekap Dashboard Aslab/Asisten.
 */
export function subscribeAllFines(
  onData: (fines: FineRecord[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  return onSnapshot(
    collection(db, 'fines'),
    (snapshot) => {
      const records = snapshot.docs
        .map((snap) => normalizeFineDoc(snap.id, snap.data()))
        .filter((item): item is FineRecord => item !== null);
      onData(sortFinesDesc(records));
    },
    () => {
      onError?.('Rekap keuangan denda tidak dapat dimuat.');
    },
  );
}

/**
 * Sinkronisasi otomatis tagihan denda dari presensi terlambat
 * (memastikan denda tetap terbit meskipun Cloud Function trigger belum aktif).
 */
export async function syncLateAttendanceFines(student: {
  uid: string;
  displayName: string;
  identifier?: string;
}): Promise<void> {
  if (!student.uid) return;
  try {
    const q = query(collection(db, 'attendance'), where('studentId', '==', student.uid));
    const [snap, finesSnap] = await Promise.all([
      getDocs(q),
      getDocs(query(collection(db, 'fines'), where('studentId', '==', student.uid))),
    ]);
    const existingFineIds = new Set(finesSnap.docs.map((docSnap) => docSnap.id));

    for (const d of snap.docs) {
      const att = d.data();
      if (att.attendanceStatus === 'excused') continue;
      const sessionId = typeof att.sessionId === 'string' ? att.sessionId : '';
      if (!sessionId) continue;
      const fineId = buildFineDocId(sessionId, student.uid);
      if (existingFineIds.has(fineId)) continue;

      const sessionSnap = await getDoc(doc(db, 'sessions', sessionId));
      if (!sessionSnap.exists()) continue;
      const session = sessionSnap.data();

      const lab = !hasSessionPolicy(session) && typeof session.labId === 'string' && session.labId
        && !session.labId.includes('/')
        ? (await getDoc(doc(db, 'labs', session.labId))).data() : undefined;

      const result = await issueFineIfLate({
        sessionId,
        sessionTitle: typeof session.title === 'string' ? session.title : 'Sesi Praktikum',
        studentId: student.uid,
        studentName: student.displayName,
        studentIdentifier:
          student.identifier ||
          (typeof att.studentIdentifier === 'string' ? att.studentIdentifier : '-'),
        attendanceId: d.id,
        attendedAt: att.attendedAt,
        openedAt: session.openedAt,
        startsAt: session.startsAt,
        endsAt: session.endsAt,
        skipExistingCheck: true,
        ...resolveSessionPolicy(session, lab),
      });
      if (result.created) {
        existingFineIds.add(fineId);
      }
    }
  } catch (error) {
    console.warn('Gagal sinkronisasi denda keterlambatan:', error);
  }
}
