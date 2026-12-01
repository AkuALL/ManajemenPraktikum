import { arrayUnion, collection, doc, getDocsFromServer, runTransaction, serverTimestamp, Timestamp } from 'firebase/firestore';

import { syncLabMembersToClass } from '@/features/aslab/lab-class-sync';
import { newLabDocument } from '@/features/labs/firestore-labs';
import { buildSessionLabSnapshot, getActiveSessionsForConflictCheck } from '@/features/practicum/firestore-adapter';
import { assertNoScheduleConflict } from '@/features/practicum/sequence';
import { validateClassInput } from '@/features/practicum/validation';
import { db } from '@/lib/firebase';

import type { BulkRecord } from './bulk-data';
import { aslabClassId, hasClassName } from './class-creation';
import { weeklySessionTimes, type WeeklySchedule } from './weekly-schedule';

// Keep transactions small for Firestore rules and mobile retries.
export const BULK_SAVE_LIMIT = 6;
const ENROLLMENT_CLASS_LIMIT = 5;

export async function saveStudentEnrollment(
  student: { id: string; identifier: string; displayName: string },
  selectedClassIds: readonly string[],
  userId: string,
) {
  const classIds = [...new Set(selectedClassIds)];
  if (!classIds.length) throw new Error('Pilih minimal satu kelas praktikum.');

  const studentRef = doc(db, 'labMembers', student.id);
  for (let offset = 0; offset < classIds.length; offset += ENROLLMENT_CLASS_LIMIT) {
    const targets = classIds.slice(offset, offset + ENROLLMENT_CLASS_LIMIT).map((classId) => ({
      cls: doc(db, 'classes', classId),
      member: doc(db, 'classes', classId, 'members', student.identifier),
    }));

    await runTransaction(db, async (transaction) => {
      const [catalog, enrollments] = await Promise.all([
        transaction.get(studentRef),
        Promise.all(targets.map(async ({ cls, member }) => {
          const [classSnapshot, memberSnapshot] = await Promise.all([transaction.get(cls), transaction.get(member)]);
          const data = classSnapshot.data();
          if (!data || data.archived === true) throw new Error('Salah satu kelas tidak tersedia. Periksa pilihan kelas.');
          return { cls, member, data, memberSnapshot };
        })),
      ]);
      const displayName = catalog.data()?.displayName ?? student.displayName;
      if (!catalog.exists()) {
        transaction.set(studentRef, {
          id: student.id, role: 'student', identifier: student.identifier, displayName, labId: null,
          createdBy: userId, createdAt: serverTimestamp(),
        });
      }

      for (const { cls, member, data, memberSnapshot } of enrollments) {
        if (!memberSnapshot.exists()) {
          transaction.set(member, {
            userId: student.identifier, role: 'student', displayName,
            identifier: student.identifier, joinedAt: serverTimestamp(),
          });
        }
        if (!Array.isArray(data.memberUids) || !data.memberUids.includes(student.identifier)) {
          transaction.update(cls, { memberUids: arrayUnion(student.identifier), updatedAt: serverTimestamp() });
        }
      }
    });
  }
}

export async function createClassInLab(course: string, name: string, labId: string, userId: string, schedule?: WeeklySchedule) {
  const validation = validateClassInput({ courseName: course, className: name });
  if ('error' in validation) throw new Error(validation.error);
  const { courseName, className } = validation.value;
  const id = aslabClassId(courseName, className);
  await saveBulkRecords([{ kind: 'class', id, courseName, className, labId, schedule }], userId);
  return id;
}

function duplicateClassMessage(className: string): string {
  return 'Kelas ' + className + ' sudah ada pada mata kuliah ini. Masukkan nama kelas baru.';
}

export async function saveBulkRecords(
  records: BulkRecord[],
  userId: string,
  preferredClassId?: string,
) {
  if (!records.length || records.length > BULK_SAVE_LIMIT
    || new Set(records.map((record) => record.id)).size !== records.length) {
    throw new Error('Jumlah atau kode data yang dipilih tidak valid.');
  }

  // Seeded classes have random IDs, so also check existing names before writing.
  const classRecords = records.filter((record) => record.kind === 'class');
  if (classRecords.length) {
    const snapshot = await getDocsFromServer(collection(db, 'classes'));
    const classes = snapshot.docs.flatMap((item) => {
      const data = item.data();
      if (data.archived === true || typeof data.practicumName !== 'string' || typeof data.className !== 'string') {
        return [];
      }
      return [{ courseName: data.practicumName, className: data.className }];
    });
    for (const { courseName, className } of classRecords) {
      if (!classes.some((cls) => cls.courseName.trim() === courseName)) {
        throw new Error('Mata kuliah ' + courseName + ' sudah tidak tersedia.');
      }
      if (hasClassName(classes, courseName, className)) throw new Error(duplicateClassMessage(className));
    }
  }

  const sessionSeries = classRecords.flatMap((record) => record.schedule ? [{
    record,
    sessions: weeklySessionTimes(record.schedule).map((times, index) => ({
      ...times,
      title: `Pertemuan ${index + 1} - ${record.courseName}`,
      ref: doc(collection(db, 'sessions')),
    })),
  }] : []);
  const existingSessions = sessionSeries.length ? await getActiveSessionsForConflictCheck(db) : [];

  // Check absence and write together, so concurrent imports cannot overwrite data.
  await runTransaction(db, async (transaction) => {
    const references = records.map((record) => {
      const target = record.kind === 'lab' ? 'labs' : record.kind === 'class' ? 'classes' : 'labMembers';
      return doc(db, target, record.id);
    });
    const labIds = [...new Set(classRecords.map((record) => record.labId))];
    const [snapshots, labSnapshots] = await Promise.all([
      Promise.all(references.map((reference) => transaction.get(reference))),
      Promise.all(labIds.map((labId) => transaction.get(doc(db, 'labs', labId)))),
    ]);
    const duplicate = snapshots.findIndex((snapshot) => snapshot.exists());
    if (duplicate >= 0) {
      const record = records[duplicate];
      if (record.kind === 'class') throw new Error(duplicateClassMessage(record.className));
      const label = record.kind === 'lab' ? record.data.roomCode : record.identifier;
      throw new Error(`Kode ${label} sudah terdaftar. Tolak atau ubah baris tersebut.`);
    }

    const labs = new Map(labSnapshots.map((snapshot) => {
      const lab = snapshot.data();
      if (lab?.isActive !== true || typeof lab.name !== 'string') {
        throw new Error('Laboratorium sudah tidak tersedia. Pilih lab lain.');
      }
      return [snapshot.id, lab];
    }));

    const checkedSessions = [...existingSessions];
    for (const { record, sessions } of sessionSeries) {
      const lab = buildSessionLabSnapshot(record.labId, labs.get(record.labId));
      for (const { ref, title, startsAt, endsAt } of sessions) {
        const session = { classId: record.id, title, ...lab, startsAt, endsAt, status: 'scheduled' as const };
        assertNoScheduleConflict(checkedSessions, session);
        checkedSessions.push({ ...session, id: ref.id, createdBy: userId, createdAt: '', updatedAt: '' });
        transaction.set(ref, {
          ...session,
          startsAt: Timestamp.fromDate(new Date(startsAt)), endsAt: Timestamp.fromDate(new Date(endsAt)),
          createdBy: userId, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        });
      }
    }

    records.forEach((record, index) => {
      if (record.kind === 'lab') {
        transaction.set(references[index], newLabDocument(record.id, record.data, userId));
      } else if (record.kind === 'class') {
        transaction.set(references[index], {
          practicumName: record.courseName,
          className: record.className,
          labId: record.labId,
          lab: labs.get(record.labId)?.name,
          assistantIds: [],
          memberUids: [],
          createdBy: userId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const { id, kind, identifier, displayName } = record;
        transaction.set(references[index], {
          id, role: kind, identifier, displayName, labId: null,
          ...(record.kind === 'asprak' && record.classId ? { classId: record.classId } : {}),
          createdBy: userId, createdAt: serverTimestamp(),
        });
      }
    });
  });

  const memberRecords = records.filter(
    (record): record is Extract<BulkRecord, { kind: 'student' | 'asprak' }> =>
      record.kind === 'student' || record.kind === 'asprak',
  );
  if (memberRecords.length > 0 && preferredClassId) {
    await syncLabMembersToClass(
      memberRecords.map((record) => ({
        role: record.kind,
        identifier: record.identifier,
        displayName: record.displayName,
        labId: '',
      })),
      userId,
      preferredClassId,
    );
  }
}
