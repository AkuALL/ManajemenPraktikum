import { useEffect, useState } from 'react';
import {
  collection, doc, getDocs, onSnapshot, query, runTransaction, serverTimestamp, where,
} from 'firebase/firestore';

import { buildLabMemberDocId } from '@/features/bulk_insert/bulk-data';
import { db } from '@/lib/firebase';

import { transferMemberBetweenLabClasses, type SyncLabInfo } from './lab-class-sync';
import {
  checkCurrentAssignment, legacyAslabMember, readLabMember, transferError, type LabMember,
} from './lab-members';

type MembersState =
  | { key: string; status: 'ready'; members: LabMember[] }
  | { key: string; status: 'error' };

export function useLabMembers(lab: { id: string; managedBy?: string } | undefined) {
  const labId = lab?.id;
  const legacyMember = legacyAslabMember(lab);
  const legacyId = legacyMember?.id;
  const [attempt, setAttempt] = useState(0);
  const key = `${labId ?? ''}:${legacyId ?? ''}:${attempt}`;
  const [state, setState] = useState<MembersState>();
  const [legacyState, setLegacyState] = useState<{ key: string; exists?: boolean }>();

  useEffect(() => {
    if (!labId) return;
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
    loading: Boolean(labId && (!current || (legacyId && !currentLegacy))),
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

export async function transferLabMember(
  member: LabMember,
  targetId: string,
  actorId: string,
  targetClassId?: string,
) {
  const memberRef = doc(db, 'labMembers', member.id);
  const targetRef = doc(db, 'labs', targetId);
  const sourceRef = doc(db, 'labs', member.labId);

  let fromLab: SyncLabInfo = { id: member.labId, name: member.labId };
  let toLab: SyncLabInfo = { id: targetId, name: targetId };

  await runTransaction(db, async (transaction) => {
    const [memberSnapshot, targetSnapshot, sourceSnapshot] = await Promise.all([
      transaction.get(memberRef),
      transaction.get(targetRef),
      transaction.get(sourceRef),
    ]);
    const targetData = targetSnapshot.data();
    const sourceData = sourceSnapshot.data();
    const error = transferError(member, targetSnapshot.exists()
      ? { id: targetId, isActive: targetData?.isActive === true } : undefined);
    if (error) throw new Error(error);

    fromLab = {
      id: member.labId,
      name: typeof sourceData?.name === 'string' ? sourceData.name : member.labId,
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
