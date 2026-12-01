import { useEffect, useState } from 'react';
import {
  collection, doc, onSnapshot, query, runTransaction, serverTimestamp, where,
} from 'firebase/firestore';

import { db } from '@/lib/firebase';

import {
  checkCurrentAssignment, legacyAslabMember, readLabMember, transferError, type LabMember,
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

export async function transferLabMember(member: LabMember, targetId: string, actorId: string) {
  const memberRef = doc(db, 'labMembers', member.id);
  const targetRef = doc(db, 'labs', targetId);

  await runTransaction(db, async (transaction) => {
    const [memberSnapshot, targetSnapshot] = await Promise.all([
      transaction.get(memberRef),
      transaction.get(targetRef),
    ]);
    const error = transferError(member, targetSnapshot.exists()
      ? { id: targetId, isActive: targetSnapshot.data().isActive === true } : undefined);
    if (error) throw new Error(error);

    if (memberSnapshot.exists()) {
      checkCurrentAssignment(member, readLabMember(member.id, memberSnapshot.data()));
      transaction.update(memberRef, {
        labId: targetId, updatedBy: actorId, updatedAt: serverTimestamp(),
      });
      return;
    }

    if (member.role !== 'aslab' || member.initialLabId !== member.labId) {
      throw new Error('Anggota sudah tidak terdaftar di lab asal.');
    }
    const source = await transaction.get(doc(db, 'labs', member.labId));
    if (source.data()?.managedBy !== member.userId) {
      throw new Error('Penanggung jawab lab asal sudah berubah. Muat ulang daftar.');
    }
    transaction.set(memberRef, {
      id: member.id, role: 'aslab', userId: member.userId, labId: targetId,
      initialLabId: member.initialLabId, createdBy: actorId, createdAt: serverTimestamp(),
    });
  });
}
