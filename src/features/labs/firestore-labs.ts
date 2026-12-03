import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';

import { db, firebaseApp } from '@/lib/firebase';
import { DEFAULT_LAB_RADIUS_METERS } from './fsm-undip-labs';

export type StoredLab = {
  id: string;
  name: string;
  building: string;
  floor: number | null;
  capacity: number;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  isActive: boolean;
  courseId?: string;
  courseName?: string;
  defaultGracePeriodMinutes?: number;
  defaultFineAmount?: number;
  managedBy?: string;
  roomCode?: string;
  plusCode?: string;
  pointType?: string;
  roomCenterVerified?: boolean;
};

function readLab(id: string, value: Record<string, unknown>): StoredLab | null {
  if (typeof value.name !== 'string' || typeof value.building !== 'string') return null;
  if (typeof value.latitude !== 'number' || typeof value.longitude !== 'number') return null;
  return {
    id,
    name: value.name,
    building: value.building,
    floor: typeof value.floor === 'number' ? value.floor : null,
    capacity: typeof value.capacity === 'number' ? value.capacity : 32,
    latitude: value.latitude,
    longitude: value.longitude,
    radiusMeters:
      typeof value.radiusMeters === 'number' ? value.radiusMeters : DEFAULT_LAB_RADIUS_METERS,
    isActive: value.isActive !== false,
    courseId: typeof value.courseId === 'string' ? value.courseId : undefined,
    courseName: typeof value.courseName === 'string' ? value.courseName : undefined,
    defaultGracePeriodMinutes:
      typeof value.defaultGracePeriodMinutes === 'number' ? value.defaultGracePeriodMinutes : undefined,
    defaultFineAmount:
      typeof value.defaultFineAmount === 'number' ? value.defaultFineAmount : undefined,
    managedBy: typeof value.managedBy === 'string' ? value.managedBy : undefined,
    roomCode: typeof value.roomCode === 'string' ? value.roomCode : undefined,
    plusCode: typeof value.plusCode === 'string' ? value.plusCode : undefined,
    pointType: typeof value.pointType === 'string' ? value.pointType : undefined,
    roomCenterVerified:
      typeof value.roomCenterVerified === 'boolean' ? value.roomCenterVerified : undefined,
  };
}

export function useLabs() {
  const [labs, setLabs] = useState<StoredLab[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const unsubscribe: Unsubscribe = onSnapshot(
      collection(db, 'labs'),
      (snapshot) => {
        setLabs(
          snapshot.docs
            .map((item) => readLab(item.id, item.data()))
            .filter((item): item is StoredLab => item !== null)
            .sort((left, right) => left.name.localeCompare(right.name)),
        );
        setLoading(false);
      },
      () => {
        setError('Data laboratorium tidak dapat dimuat.');
        setLoading(false);
      },
    );
    return unsubscribe;
  }, [attempt]);

  function retry() {
    setLoading(true);
    setError(null);
    setAttempt((value) => value + 1);
  }

  return { labs, loading, error, retry };
}

export type LabInput = {
  name: string;
  building: string;
  floor: number | null;
  capacity: number;
  roomCode: string;
  courseId?: string;
  courseName?: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  defaultGracePeriodMinutes: number;
  defaultFineAmount: number;
};

function sanitizeLabInput(input: LabInput) {
  const { courseId, courseName, ...rest } = input;
  return {
    ...rest,
    ...(courseId ? { courseId } : {}),
    ...(courseName ? { courseName } : {}),
  };
}

export async function saveLab(input: LabInput, userId: string, existing?: StoredLab): Promise<string> {
  const payload = sanitizeLabInput(input);
  if (existing) {
    await updateDoc(doc(db, 'labs', existing.id), {
      ...payload,
      id: existing.id,
      managedBy: existing.managedBy ?? userId,
      updatedAt: serverTimestamp(),
    });
    return existing.id;
  }

  const reference = doc(collection(db, 'labs'));
  await setDoc(reference, newLabDocument(reference.id, input, userId));
  return reference.id;
}

export function newLabDocument(id: string, input: LabInput, userId: string) {
  return {
    ...sanitizeLabInput(input),
    id,
    isActive: true,
    managedBy: userId,
    createdBy: userId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export async function setLabActive(labId: string, isActive: boolean): Promise<void> {
  await updateDoc(doc(db, 'labs', labId), { isActive, updatedAt: serverTimestamp() });
}

export async function deleteUnusedLab(labId: string): Promise<void> {
  const functions = getFunctions(firebaseApp, 'asia-southeast2');
  await httpsCallable<{ labId: string }, { deleted: boolean }>(functions, 'deleteUnusedLab')({ labId });
}

const MAX_BATCH_SIZE = 450;

function isPermissionDeniedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code) : '';
  return code === 'permission-denied' || code.endsWith('/permission-denied');
}

export async function applyGlobalAttendancePolicy(
  policy: { radiusMeters: number; defaultGracePeriodMinutes: number; defaultFineAmount: number },
  labs: readonly StoredLab[],
  userId: string,
): Promise<{ updatedLabsCount: number; updatedSessionsCount: number; sessionsSyncSkipped: boolean }> {
  for (let start = 0; start < labs.length; start += MAX_BATCH_SIZE) {
    const chunk = labs.slice(start, start + MAX_BATCH_SIZE);
    const batch = writeBatch(db);
    for (const lab of chunk) {
      batch.update(doc(db, 'labs', lab.id), {
        id: lab.id,
        name: lab.name,
        building: lab.building,
        floor: lab.floor ?? null,
        capacity: lab.capacity > 0 ? lab.capacity : 32,
        roomCode: lab.roomCode?.trim() || lab.id.toUpperCase(),
        courseId: lab.courseId?.trim() || '-',
        courseName: lab.courseName?.trim() || lab.name,
        latitude: lab.latitude,
        longitude: lab.longitude,
        radiusMeters: policy.radiusMeters,
        defaultGracePeriodMinutes: policy.defaultGracePeriodMinutes,
        defaultFineAmount: policy.defaultFineAmount,
        managedBy: lab.managedBy ?? userId,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  }

  let updatedSessionsCount = 0;
  let sessionsSyncSkipped = false;

  try {
    const sessionsSnap = await getDocs(
      query(collection(db, 'sessions'), where('status', 'in', ['scheduled', 'open'])),
    );
    const sessionDocs = sessionsSnap.docs;
    for (let start = 0; start < sessionDocs.length; start += MAX_BATCH_SIZE) {
      const chunk = sessionDocs.slice(start, start + MAX_BATCH_SIZE);
      const batch = writeBatch(db);
      for (const sessionDoc of chunk) {
        batch.update(sessionDoc.ref, {
          radiusMeters: policy.radiusMeters,
          gracePeriodMinutes: policy.defaultGracePeriodMinutes,
          fineAmount: policy.defaultFineAmount,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    updatedSessionsCount = sessionDocs.length;
  } catch (error) {
    if (!isPermissionDeniedError(error)) {
      throw error;
    }
    sessionsSyncSkipped = true;
  }

  return {
    updatedLabsCount: labs.length,
    updatedSessionsCount,
    sessionsSyncSkipped,
  };
}
