import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';

import { db } from '@/lib/firebase';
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
  courseId: string;
  courseName: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  defaultGracePeriodMinutes: number;
  defaultFineAmount: number;
};

export async function saveLab(input: LabInput, userId: string, existing?: StoredLab): Promise<string> {
  if (existing) {
    await updateDoc(doc(db, 'labs', existing.id), {
      ...input,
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
    ...input,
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
