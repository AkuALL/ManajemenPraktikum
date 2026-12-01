import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';

import { db } from '@/lib/firebase';

export type SyncLabInfo = {
  id: string;
  name: string;
  courseName?: string;
};

export type SyncMemberEntry = {
  role: 'student' | 'asprak';
  identifier: string;
  displayName: string;
  labId: string;
};

async function findActiveClassesForLab(lab: SyncLabInfo) {
  const classesRef = collection(db, 'classes');
  const byLabIdSnap = await getDocs(query(classesRef, where('labId', '==', lab.id)));
  const byId = byLabIdSnap.docs.filter((snap) => snap.data().archived !== true);
  if (byId.length > 0) return byId;

  if (!lab.name.trim()) return [];
  const byLabNameSnap = await getDocs(query(classesRef, where('lab', '==', lab.name)));
  return byLabNameSnap.docs.filter((snap) => snap.data().archived !== true);
}

async function resolveAssistantUidByIdentifier(identifier: string): Promise<string | null> {
  const normalized = identifier.trim().toLowerCase();
  if (!normalized) return null;
  const usersSnap = await getDocs(query(collection(db, 'users'), where('role', '==', 'assistant')));
  const matched = usersSnap.docs.find(
    (snap) => String(snap.data().identifier ?? '').trim().toLowerCase() === normalized,
  );
  return matched ? matched.id : null;
}

async function readLabInfo(labId: string): Promise<SyncLabInfo> {
  const snap = await getDoc(doc(db, 'labs', labId));
  const data = snap.data();
  return {
    id: labId,
    name: typeof data?.name === 'string' && data.name.trim() ? data.name.trim() : labId,
    courseName: typeof data?.courseName === 'string' ? data.courseName.trim() : undefined,
  };
}

/**
 * Mencari kelas yang terhubung ke laboratorium atau membuat kelas default bila belum ada (Opsi A).
 */
export async function ensureLabClass(
  lab: SyncLabInfo,
  actorUid: string,
  preferredClassId?: string,
): Promise<string> {
  const existing = await findActiveClassesForLab(lab);
  if (preferredClassId) {
    const preferred = existing.find((snap) => snap.id === preferredClassId);
    if (preferred) return preferred.id;
  }
  if (existing.length > 0) {
    return existing[0].id;
  }

  const created = await addDoc(collection(db, 'classes'), {
    practicumName: lab.courseName?.trim() || lab.name,
    className: lab.name,
    lab: lab.name,
    labId: lab.id,
    assistantIds: [],
    memberUids: [],
    createdBy: actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return created.id;
}

/**
 * Menyinkronkan hasil bulk/single insert praktikan atau asprak ke dokumen `classes` terkait.
 */
export async function syncLabMembersToClass(
  entries: readonly SyncMemberEntry[],
  actorUid: string,
  preferredClassId?: string,
): Promise<void> {
  if (!entries.length) return;

  const byLab = new Map<string, SyncMemberEntry[]>();
  for (const entry of entries) {
    const list = byLab.get(entry.labId) ?? [];
    list.push(entry);
    byLab.set(entry.labId, list);
  }

  for (const [labId, labEntries] of byLab.entries()) {
    const lab = await readLabInfo(labId);
    const classId = await ensureLabClass(lab, actorUid, preferredClassId);
    const classRef = doc(db, 'classes', classId);
    const batch = writeBatch(db);

    const studentIdentifiers: string[] = [];
    const assistantUids: string[] = [];

    for (const entry of labEntries) {
      const identifier = entry.identifier.trim();
      if (!identifier) continue;

      if (entry.role === 'student') {
        studentIdentifiers.push(identifier);
        batch.set(doc(db, 'classes', classId, 'members', identifier), {
          userId: identifier,
          role: 'student',
          displayName: entry.displayName.trim(),
          identifier,
          joinedAt: serverTimestamp(),
        });
      } else {
        const uid = await resolveAssistantUidByIdentifier(identifier);
        if (uid) assistantUids.push(uid);
      }
    }

    const classUpdate: Record<string, unknown> = {
      lab: lab.name,
      labId: lab.id,
      updatedAt: serverTimestamp(),
    };
    if (studentIdentifiers.length > 0) {
      classUpdate.memberUids = arrayUnion(...studentIdentifiers);
    }
    if (assistantUids.length > 0) {
      classUpdate.assistantIds = arrayUnion(...assistantUids);
    }
    batch.update(classRef, classUpdate);
    await batch.commit();
  }
}

/**
 * Memindahkan keanggotaan praktikan atau asprak pada koleksi `classes` saat transfer antar lab.
 */
export async function transferMemberBetweenLabClasses(input: {
  role: 'student' | 'asprak';
  identifier: string;
  displayName: string;
  fromLab: SyncLabInfo;
  toLab: SyncLabInfo;
  actorUid: string;
  targetClassId?: string;
}): Promise<void> {
  const identifier = input.identifier.trim();
  if (!identifier) return;

  const sourceClasses = await findActiveClassesForLab(input.fromLab);
  const targetClassId = await ensureLabClass(input.toLab, input.actorUid, input.targetClassId);

  const batch = writeBatch(db);
  if (input.role === 'student') {
    for (const sourceDoc of sourceClasses) {
      if (sourceDoc.id === targetClassId) continue;
      batch.delete(doc(db, 'classes', sourceDoc.id, 'members', identifier));
      batch.update(doc(db, 'classes', sourceDoc.id), {
        memberUids: arrayRemove(identifier),
        updatedAt: serverTimestamp(),
      });
    }
    batch.set(doc(db, 'classes', targetClassId, 'members', identifier), {
      userId: identifier,
      role: 'student',
      displayName: input.displayName.trim(),
      identifier,
      joinedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'classes', targetClassId), {
      lab: input.toLab.name,
      labId: input.toLab.id,
      memberUids: arrayUnion(identifier),
      updatedAt: serverTimestamp(),
    });
  } else {
    const uid = await resolveAssistantUidByIdentifier(identifier);
    if (!uid) return;
    for (const sourceDoc of sourceClasses) {
      if (sourceDoc.id === targetClassId) continue;
      batch.update(doc(db, 'classes', sourceDoc.id), {
        assistantIds: arrayRemove(uid),
        updatedAt: serverTimestamp(),
      });
    }
    batch.update(doc(db, 'classes', targetClassId), {
      lab: input.toLab.name,
      labId: input.toLab.id,
      assistantIds: arrayUnion(uid),
      updatedAt: serverTimestamp(),
    });
  }

  await batch.commit();
}

/**
 * Memindahkan anggota (praktikan atau asprak) langsung dari satu kelas ke kelas tujuan
 * pada mata kuliah praktikum yang sama.
 */
export async function transferMemberBetweenSpecificClasses(input: {
  role: 'student' | 'asprak';
  identifier: string;
  displayName: string;
  assistantUid?: string;
  sourceClassId: string;
  targetClassId: string;
  toLab: SyncLabInfo;
}): Promise<void> {
  const identifier = input.identifier.trim();
  const [sourceSnap, targetSnap] = await Promise.all([
    getDoc(doc(db, 'classes', input.sourceClassId)),
    getDoc(doc(db, 'classes', input.targetClassId)),
  ]);

  if (!sourceSnap.exists() || !targetSnap.exists()) {
    throw new Error('Kelas asal atau kelas tujuan tidak ditemukan.');
  }

  const sourceCourse = String(sourceSnap.data().practicumName ?? '').trim().toLowerCase();
  const targetCourse = String(targetSnap.data().practicumName ?? '').trim().toLowerCase();
  if (!sourceCourse || sourceCourse !== targetCourse) {
    throw new Error('Pemindahan anggota hanya diperbolehkan dalam mata kuliah praktikum yang sama.');
  }

  const batch = writeBatch(db);
  if (input.role === 'student') {
    if (!identifier) {
      throw new Error('NIM praktikan tidak valid.');
    }
    const existingTargetMember = await getDoc(
      doc(db, 'classes', input.targetClassId, 'members', identifier),
    );
    if (existingTargetMember.exists()) {
      throw new Error(`${input.displayName} sudah terdaftar di kelas tujuan.`);
    }

    batch.delete(doc(db, 'classes', input.sourceClassId, 'members', identifier));
    batch.update(doc(db, 'classes', input.sourceClassId), {
      memberUids: arrayRemove(identifier),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'classes', input.targetClassId, 'members', identifier), {
      userId: identifier,
      role: 'student',
      displayName: input.displayName.trim(),
      identifier,
      joinedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'classes', input.targetClassId), {
      lab: input.toLab.name,
      labId: input.toLab.id,
      memberUids: arrayUnion(identifier),
      updatedAt: serverTimestamp(),
    });
  } else {
    const uid = input.assistantUid?.trim() || (await resolveAssistantUidByIdentifier(identifier));
    if (!uid) {
      throw new Error('Akun asisten praktikum tidak ditemukan.');
    }
    const targetAssistants = Array.isArray(targetSnap.data().assistantIds)
      ? (targetSnap.data().assistantIds as string[])
      : [];
    if (targetAssistants.includes(uid)) {
      throw new Error(`${input.displayName} sudah terdaftar di kelas tujuan.`);
    }

    batch.update(doc(db, 'classes', input.sourceClassId), {
      assistantIds: arrayRemove(uid),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'classes', input.targetClassId), {
      lab: input.toLab.name,
      labId: input.toLab.id,
      assistantIds: arrayUnion(uid),
      updatedAt: serverTimestamp(),
    });
  }

  await batch.commit();
}
