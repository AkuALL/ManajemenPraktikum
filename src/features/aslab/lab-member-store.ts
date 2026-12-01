import { useEffect, useState } from 'react';
import {
  collection, doc, getDoc, getDocs, onSnapshot, query, runTransaction, serverTimestamp, setDoc, deleteDoc, where,
} from 'firebase/firestore';

import { buildLabMemberDocId } from '@/features/bulk_insert/bulk-data';
import { db } from '@/lib/firebase';

import {
  transferMemberBetweenLabClasses,
  transferMemberBetweenSpecificClasses,
  type SyncLabInfo,
} from './lab-class-sync';
import {
  checkCurrentAssignment,
  isSameCourse,
  legacyAslabMember,
  readLabMember,
  transferError,
  type LabMember,
} from './lab-members';

type MembersState =
  | { key: string; status: 'ready'; members: LabMember[] }
  | { key: string; status: 'error' };

export function useLabMembers(lab: { id: string; managedBy?: string } | undefined, unassigned = false) {
  const labId = unassigned ? null : lab?.id;
  const legacyMember = legacyAslabMember(lab);
  const legacyId = legacyMember?.id;
  const [attempt, setAttempt] = useState(0);
  const key = `${unassigned ? '/unassigned' : labId ?? ''}:${legacyId ?? ''}:${attempt}`;
  const [state, setState] = useState<MembersState>();
  const [legacyState, setLegacyState] = useState<{ key: string; exists?: boolean }>();

  useEffect(() => {
    if (labId === undefined) return;
    return onSnapshot(
      query(collection(db, 'labMembers'), where('labId', '==', labId)),
      (snapshot) => setState({
        key,
        status: 'ready',
        members: snapshot.docs.flatMap((item) => {
          const member = readLabMember(item.id, item.data());
          return member ? [member] : [];
        }),
      }),
      () => setState({ key, status: 'error' }),
    );
  }, [key, labId]);

  useEffect(() => {
    if (!legacyId) return;
    return onSnapshot(
      doc(db, 'labMembers', legacyId),
      (snapshot) => setLegacyState({ key, exists: snapshot.exists() }),
      () => setLegacyState({ key }),
    );
  }, [key, legacyId]);

  const current = state?.key === key ? state : undefined;
  const currentLegacy = legacyState?.key === key ? legacyState : undefined;
  const loaded = current?.status === 'ready' ? current.members : [];
  const members = legacyMember && currentLegacy?.exists === false
    && !loaded.some((member) => member.id === legacyId)
    ? [...loaded, legacyMember] : loaded;

  return {
    members,
    loading: labId !== undefined && (!current || Boolean(legacyId && !currentLegacy)),
    error: current?.status === 'error' || Boolean(legacyId && currentLegacy && currentLegacy.exists === undefined),
    retry: () => setAttempt((value) => value + 1),
  };
}

export async function fetchAslabDirectory(): Promise<Map<string, { displayName: string; identifier: string }>> {
  const snap = await getDocs(query(collection(db, 'users'), where('role', '==', 'aslab')));
  const map = new Map<string, { displayName: string; identifier: string }>();
  snap.docs.forEach((item) => {
    const data = item.data();
    if (typeof data.displayName === 'string' && typeof data.identifier === 'string') {
      map.set(item.id, { displayName: data.displayName, identifier: data.identifier });
    }
  });
  return map;
}

export async function fetchAssistantDirectory(): Promise<Map<string, { displayName: string; identifier: string }>> {
  const snap = await getDocs(query(collection(db, 'users'), where('role', '==', 'assistant')));
  const map = new Map<string, { displayName: string; identifier: string }>();
  snap.docs.forEach((item) => {
    const data = item.data();
    if (typeof data.displayName === 'string' && typeof data.identifier === 'string') {
      map.set(item.id, { displayName: data.displayName, identifier: data.identifier });
    }
  });
  return map;
}

export type ClassTransferMember = {
  id: string;
  role: 'student' | 'asprak';
  displayName: string;
  identifier: string;
  assistantUid?: string;
};

type ClassMembersState =
  | { key: string; status: 'ready'; students: ClassTransferMember[] }
  | { key: string; status: 'error' };

export function useClassStudents(classId: string | undefined) {
  const [attempt, setAttempt] = useState(0);
  const key = `${classId ?? ''}:${attempt}`;
  const [state, setState] = useState<ClassMembersState>();

  useEffect(() => {
    if (!classId) return;
    return onSnapshot(
      collection(db, 'classes', classId, 'members'),
      (snapshot) =>
        setState({
          key,
          status: 'ready',
          students: snapshot.docs.flatMap((item) => {
            const data = item.data();
            const identifier =
              typeof data.identifier === 'string' && data.identifier.trim()
                ? data.identifier.trim()
                : item.id;
            const displayName =
              typeof data.displayName === 'string' && data.displayName.trim()
                ? data.displayName.trim()
                : identifier;
            return [{
              id: `student:${identifier}`,
              role: 'student' as const,
              identifier,
              displayName,
            }];
          }),
        }),
      () => setState({ key, status: 'error' }),
    );
  }, [classId, key]);

  const current = state?.key === key ? state : undefined;
  return {
    students: current?.status === 'ready' ? current.students : [],
    loading: Boolean(classId && !current),
    error: current?.status === 'error',
    retry: () => setAttempt((value) => value + 1),
  };
}

export async function transferClassMember(input: {
  member: ClassTransferMember;
  sourceClass: { id: string; courseName: string; labId?: string };
  targetClass: { id: string; courseName: string; labId?: string };
  sourceLab: SyncLabInfo;
  targetLab: SyncLabInfo & { isActive: boolean };
  actorId: string;
  hasOtherSourceLabAssignment?: boolean;
}): Promise<void> {
  if (!isSameCourse(input.sourceClass.courseName, input.targetClass.courseName)) {
    throw new Error('Pemindahan anggota hanya diperbolehkan dalam mata kuliah praktikum yang sama.');
  }
  if (!input.targetLab.isActive) {
    throw new Error('Laboratorium tujuan harus aktif.');
  }
  if (input.sourceLab.id === input.targetLab.id) {
    throw new Error('Pilih lab tujuan yang berbeda.');
  }

  await transferMemberBetweenSpecificClasses({
    role: input.member.role,
    identifier: input.member.identifier,
    displayName: input.member.displayName,
    assistantUid: input.member.assistantUid,
    sourceClassId: input.sourceClass.id,
    targetClassId: input.targetClass.id,
    toLab: input.targetLab,
  });

  // Sinkronkan koleksi `labMembers` agar konsisten dengan perpindahan lab.
  const identifier = input.member.identifier.trim();
  if (!identifier) return;

  const targetMemberId = buildLabMemberDocId(input.targetLab.id, input.member.role, identifier);
  const targetMemberRef = doc(db, 'labMembers', targetMemberId);
  const targetMemberSnap = await getDoc(targetMemberRef);
  if (!targetMemberSnap.exists()) {
    await setDoc(targetMemberRef, {
      id: targetMemberId,
      role: input.member.role,
      identifier,
      displayName: input.member.displayName.trim(),
      labId: input.targetLab.id,
      createdBy: input.actorId,
      createdAt: serverTimestamp(),
    });
  }

  if (!input.hasOtherSourceLabAssignment) {
    const sourceMemberId = buildLabMemberDocId(input.sourceLab.id, input.member.role, identifier);
    const sourceMemberRef = doc(db, 'labMembers', sourceMemberId);
    const sourceMemberSnap = await getDoc(sourceMemberRef);
    if (sourceMemberSnap.exists()) {
      await deleteDoc(sourceMemberRef);
    }
  }
}

export async function transferLabMember(
  member: LabMember,
  targetId: string,
  actorId: string,
  targetClassId?: string,
) {
  const memberRef = doc(db, 'labMembers', member.id);
  const targetRef = doc(db, 'labs', targetId);
  const sourceLabId = member.labId ?? '';
  const sourceRef = sourceLabId ? doc(db, 'labs', sourceLabId) : null;

  let fromLab: SyncLabInfo = { id: sourceLabId, name: sourceLabId };
  let toLab: SyncLabInfo = { id: targetId, name: targetId };

  await runTransaction(db, async (transaction) => {
    const [memberSnapshot, targetSnapshot, sourceSnapshot] = await Promise.all([
      transaction.get(memberRef),
      transaction.get(targetRef),
      sourceRef ? transaction.get(sourceRef) : Promise.resolve(null),
    ]);
    const targetData = targetSnapshot.data();
    const sourceData = sourceSnapshot?.data();
    const error = transferError(member, targetSnapshot.exists()
      ? { id: targetId, isActive: targetData?.isActive === true } : undefined);
    if (error) throw new Error(error);

    fromLab = {
      id: sourceLabId,
      name: typeof sourceData?.name === 'string' ? sourceData.name : sourceLabId,
      courseName: typeof sourceData?.courseName === 'string' ? sourceData.courseName : undefined,
    };
    toLab = {
      id: targetId,
      name: typeof targetData?.name === 'string' ? targetData.name : targetId,
      courseName: typeof targetData?.courseName === 'string' ? targetData.courseName : undefined,
    };

    if (member.role === 'aslab') {
      if (memberSnapshot.exists()) {
        checkCurrentAssignment(member, readLabMember(member.id, memberSnapshot.data()));
        transaction.update(memberRef, {
          labId: targetId, updatedBy: actorId, updatedAt: serverTimestamp(),
        });
        return;
      }

      if (member.initialLabId !== member.labId) {
        throw new Error('Anggota sudah tidak terdaftar di lab asal.');
      }
      if (sourceData?.managedBy !== member.userId) {
        throw new Error('Penanggung jawab lab asal sudah berubah. Muat ulang daftar.');
      }
      transaction.set(memberRef, {
        id: member.id, role: 'aslab', userId: member.userId, labId: targetId,
        initialLabId: member.initialLabId, createdBy: actorId, createdAt: serverTimestamp(),
      });
      return;
    }

    if (!memberSnapshot.exists()) {
      throw new Error('Anggota sudah tidak terdaftar di lab asal.');
    }
    checkCurrentAssignment(member, readLabMember(member.id, memberSnapshot.data()));

    const newMemberId = buildLabMemberDocId(targetId, member.role, member.identifier);
    const newMemberRef = doc(db, 'labMembers', newMemberId);
    const existingTargetSnap = await transaction.get(newMemberRef);
    if (existingTargetSnap.exists()) {
      throw new Error(`${member.displayName} sudah terdaftar di laboratorium tujuan.`);
    }

    transaction.set(newMemberRef, {
      id: newMemberId,
      role: member.role,
      identifier: member.identifier,
      displayName: member.displayName,
      labId: targetId,
      createdBy: actorId,
      createdAt: serverTimestamp(),
    });
    transaction.delete(memberRef);
  });

  if (member.role === 'student' || member.role === 'asprak') {
    await transferMemberBetweenLabClasses({
      role: member.role,
      identifier: member.identifier,
      displayName: member.displayName,
      fromLab,
      toLab,
      actorUid: actorId,
      targetClassId,
    });
  }
}
