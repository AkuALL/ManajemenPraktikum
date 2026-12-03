import {
  assertNoScheduleConflict,
  assertPreviousSessionsClosed,
  assertSessionWithinStartWindow,
} from './sequence';
import {
  AddMemberInput,
  AssistantCandidate,
  ClassMember,
  CreateClassInput,
  CreateSessionInput,
  PracticumClass,
  PracticumSession,
  StudentCandidate,
  UpdateClassInput,
  UpdateSessionInput,
} from './types';
import { PracticumPort } from './port';
import type { Firestore } from 'firebase/firestore';
import { aslabClassId } from '../bulk_insert/class-creation';
import { hasSessionPolicy, readPolicyAmount, resolveSessionPolicy } from './session-policy';

function formatTimestamp(ts: any): string {
  if (!ts) return new Date().toISOString();
  if (typeof ts.toDate === 'function') {
    return ts.toDate().toISOString();
  }
  if (ts instanceof Date) {
    return ts.toISOString();
  }
  return String(ts);
}

function parseSessionDate(value: unknown): Date {
  if (value && typeof (value as { toDate?: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate();
  }
  if (value instanceof Date) return value;
  return new Date(String(value ?? ''));
}

function mapClassDoc(id: string, data: Record<string, any>): PracticumClass {
  const currentLabId = typeof data.labId === 'string' && data.labId ? data.labId : undefined;
  const currentLabName = typeof data.lab === 'string' && data.lab.trim() ? data.lab : undefined;
  const useDefaultLab = !currentLabId && !currentLabName;
  return {
    id,
    courseName: data.practicumName ?? '',
    className: data.className ?? '',
    lab: useDefaultLab && typeof data.defaultLabName === 'string' ? data.defaultLabName : currentLabName,
    labId: useDefaultLab && typeof data.defaultLabId === 'string' ? data.defaultLabId : currentLabId,
    assistantIds: Array.isArray(data.assistantIds) ? data.assistantIds : [],
    memberUids: Array.isArray(data.memberUids) ? data.memberUids : [],
    createdBy: data.createdBy ?? '',
    createdAt: formatTimestamp(data.createdAt),
    updatedAt: formatTimestamp(data.updatedAt),
  };
}

function mapSessionDoc(id: string, data: Record<string, any>): PracticumSession {
  return {
    id,
    classId: data.classId,
    title: data.title ?? '',
    location: data.location ?? '',
    labId: typeof data.labId === 'string' ? data.labId : undefined,
    locationName: typeof data.locationName === 'string' ? data.locationName : undefined,
    latitude:
      typeof data.latitude === 'number' && Number.isFinite(data.latitude)
        ? data.latitude
        : undefined,
    longitude:
      typeof data.longitude === 'number' && Number.isFinite(data.longitude)
        ? data.longitude
        : undefined,
    radiusMeters:
      typeof data.radiusMeters === 'number' && Number.isFinite(data.radiusMeters)
        ? data.radiusMeters
        : undefined,
    gracePeriodMinutes: readPolicyAmount(data.gracePeriodMinutes),
    fineAmount: readPolicyAmount(data.fineAmount),
    startsAt: formatTimestamp(data.startsAt),
    endsAt: formatTimestamp(data.endsAt),
    status: data.status,
    openedBy: data.openedBy,
    openedAt: data.openedAt ? formatTimestamp(data.openedAt) : undefined,
    closedBy: data.closedBy,
    closedAt: data.closedAt ? formatTimestamp(data.closedAt) : undefined,
    createdBy: data.createdBy,
    createdAt: formatTimestamp(data.createdAt),
    updatedAt: formatTimestamp(data.updatedAt),
  };
}

export function buildSessionLabSnapshot(id: string, lab: Record<string, unknown> | undefined) {
  if (
    lab?.isActive !== true ||
    typeof lab.name !== 'string' || typeof lab.latitude !== 'number' ||
    typeof lab.longitude !== 'number' || typeof lab.radiusMeters !== 'number'
  ) {
    throw new Error('Snapshot lokasi Master Lab tidak valid. Pilih ulang laboratorium.');
  }

  return {
    labId: id,
    location: lab.name,
    locationName: lab.name,
    latitude: lab.latitude,
    longitude: lab.longitude,
    radiusMeters: lab.radiusMeters,
    ...resolveSessionPolicy(undefined, lab),
  };
}

async function readSessionLab(db: Firestore, labId: string | undefined) {
  const id = labId?.trim();
  if (!id || id.includes('/') || id === '.' || id === '..') {
    throw new Error('Pilih laboratorium aktif untuk sesi ini.');
  }
  const { doc, getDoc } = await import('firebase/firestore');
  return buildSessionLabSnapshot(id, (await getDoc(doc(db, 'labs', id))).data());
}

export async function getActiveSessionsForConflictCheck(db: Firestore): Promise<PracticumSession[]> {
  const { collection, getDocsFromServer, query, where } = await import('firebase/firestore');
  const sessionsRef = collection(db, 'sessions');
  const [scheduled, open] = await Promise.all([
    getDocsFromServer(query(sessionsRef, where('status', '==', 'scheduled'))),
    getDocsFromServer(query(sessionsRef, where('status', '==', 'open'))),
  ]);
  const sessions = new Map<string, PracticumSession>();
  for (const snapshot of [...scheduled.docs, ...open.docs]) {
    sessions.set(snapshot.id, mapSessionDoc(snapshot.id, snapshot.data()));
  }
  return [...sessions.values()];
}

function sortSessionsByStart(items: PracticumSession[]): PracticumSession[] {
  return [...items].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

export class FirestorePracticumAdapter implements PracticumPort {
  private firestoreInstance: Firestore | null = null;

  private async getDb(): Promise<Firestore> {
    if (!this.firestoreInstance) {
      const { db } = await import('@/lib/firebase');
      this.firestoreInstance = db;
    }
    return this.firestoreInstance;
  }

  private async getActorUid(assistantId?: string): Promise<string> {
    const candidate = assistantId?.trim();
    if (candidate) return candidate;
    const { auth } = await import('@/lib/firebase');
    const currentUid = auth.currentUser?.uid;
    if (!currentUid) {
      throw new Error('Pengguna belum terautentikasi.');
    }
    return currentUid;
  }

  // === KELAS ===

  async getClasses(assistantId?: string): Promise<PracticumClass[]> {
    const db = await this.getDb();
    const { collection, getDocs, query, where } = await import('firebase/firestore');

    const classesRef = collection(db, 'classes');
    const q = assistantId
      ? query(classesRef, where('assistantIds', 'array-contains', assistantId))
      : classesRef;

    const snapshot = await getDocs(q);
    return snapshot.docs
      .filter((docSnap) => docSnap.data().archived !== true)
      .map((docSnap) => mapClassDoc(docSnap.id, docSnap.data()));
  }

  subscribeClasses(
    assistantId: string | undefined,
    onData: (classes: PracticumClass[], meta: { fromCache: boolean }) => void,
    onError?: (err: Error) => void,
    studentId?: string
  ): () => void {
    let unsubscribe: (() => void) | null = null;
    let isCancelled = false;

    this.getDb()
      .then(async (db) => {
        if (isCancelled) return;
        const { collection, onSnapshot, query, where } = await import('firebase/firestore');

        if (assistantId || studentId) {
          const classesRef = collection(db, 'classes');
          const q = assistantId
            ? query(classesRef, where('assistantIds', 'array-contains', assistantId))
            : query(classesRef, where('memberUids', 'array-contains', studentId));

          unsubscribe = onSnapshot(
            q,
            { includeMetadataChanges: true },
            (snapshot) => {
              const list = snapshot.docs
                .filter((docSnap) => docSnap.data().archived !== true)
                .map((docSnap) => mapClassDoc(docSnap.id, docSnap.data()));
              onData(list, { fromCache: snapshot.metadata.fromCache });
            },
            (err) => {
              onError?.(err);
            }
          );
        } else {
          // Aslab membaca seluruh kelas aktif untuk Dashboard Monitoring Lab
          const classesRef = collection(db, 'classes');
          unsubscribe = onSnapshot(
            classesRef,
            { includeMetadataChanges: true },
            (snapshot) => {
              const list = snapshot.docs
                .filter((docSnap) => docSnap.data().archived !== true)
                .map((docSnap) => mapClassDoc(docSnap.id, docSnap.data()));
              onData(list, { fromCache: snapshot.metadata.fromCache });
            },
            (err) => {
              onError?.(err);
            }
          );
        }
      })
      .catch((err) => onError?.(err));

    return () => {
      isCancelled = true;
      if (unsubscribe) unsubscribe();
    };
  }

  async createClass(input: CreateClassInput, aslabId: string): Promise<PracticumClass> {
    if (!input.lab?.trim() || !input.labId?.trim()) {
      throw new Error('Ruang laboratorium harus dipilih dari daftar lab aktif.');
    }

    const db = await this.getDb();
    const { doc, getDoc, serverTimestamp, setDoc } = await import('firebase/firestore');

    const courseName = input.courseName.trim();
    const className = input.className.trim();
    const lab = input.lab.trim();
    const labId = input.labId.trim();
    const classId = aslabClassId(courseName, className);
    const classRef = doc(db, 'classes', classId);
    const existing = await getDoc(classRef);

    if (existing.exists()) {
      throw new Error('Kelas dengan nama praktikum dan kelas ini sudah ada.');
    }

    const payload = {
      practicumName: courseName,
      className,
      labId,
      lab,
      assistantIds: [] as string[],
      memberUids: [] as string[],
      createdBy: aslabId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(classRef, payload);

    return {
      id: classId,
      courseName,
      className,
      lab,
      labId,
      assistantIds: [],
      memberUids: [],
      createdBy: aslabId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }

  async updateClass(classId: string, input: UpdateClassInput): Promise<void> {
    const db = await this.getDb();
    const { deleteField, doc, getDoc, serverTimestamp, updateDoc } = await import('firebase/firestore');

    const updatePayload: Record<string, any> = {
      updatedAt: serverTimestamp(),
    };
    if (input.courseName !== undefined) updatePayload.practicumName = input.courseName;
    if (input.className !== undefined) updatePayload.className = input.className;
    if (input.labId) {
      const lab = (await getDoc(doc(db, 'labs', input.labId))).data();
      if (lab?.isActive !== true || typeof lab.name !== 'string') {
        throw new Error('Ruang laboratorium sudah tidak aktif atau tidak ditemukan. Pilih ulang ruang.');
      }
      updatePayload.lab = lab.name;
      updatePayload.labId = input.labId;
    } else if (input.lab !== undefined) {
      updatePayload.lab = input.lab;
      updatePayload.labId = deleteField();
    }
    if (input.assistantIds !== undefined) updatePayload.assistantIds = input.assistantIds;

    await updateDoc(doc(db, 'classes', classId), updatePayload);
  }

  async deleteClass(classId: string, assistantId?: string): Promise<void> {
    const db = await this.getDb();
    const { collection, doc, getDoc, getDocs, limit, query, serverTimestamp, where, writeBatch } =
      await import('firebase/firestore');

    const classRef = doc(db, 'classes', classId);
    const classSnap = await getDoc(classRef);
    if (!classSnap.exists() || classSnap.data().archived === true) {
      throw new Error('Kelas tidak ditemukan');
    }

    // Ambil semua sesi milik kelas ini
    const sessionsQuery = query(collection(db, 'sessions'), where('classId', '==', classId));
    const sessionsSnap = await getDocs(sessionsQuery);
    const activeSessions = sessionsSnap.docs.filter((d) => d.data().status !== 'cancelled');

    // Pastikan tidak ada sesi aktif yang statusnya bukan scheduled (sedang berjalan atau selesai)
    const nonScheduled = activeSessions.find((d) => d.data().status !== 'scheduled');
    if (nonScheduled) {
      throw new Error('Kelas tidak dapat dihapus karena terdapat sesi yang sedang berjalan atau sudah selesai.');
    }

    // Periksa apakah terdapat data presensi pada kelas ini
    const attByClassSnap = await getDocs(
      query(collection(db, 'attendance'), where('classId', '==', classId), limit(1))
    );
    if (!attByClassSnap.empty) {
      throw new Error('Kelas tidak dapat dihapus karena terdapat sesi yang sudah memiliki data presensi.');
    }

    // Periksa apakah terdapat data pengajuan izin pada kelas ini
    const leaveByClassSnap = await getDocs(
      query(collection(db, 'leaveRequests'), where('classId', '==', classId), limit(1))
    );
    if (!leaveByClassSnap.empty) {
      throw new Error('Kelas tidak dapat dihapus karena terdapat sesi yang sudah memiliki data izin.');
    }

    // Periksa juga per-sessionId untuk memastikan tidak ada presensi/izin yang tertaut
    for (const sDoc of activeSessions) {
      const attSessionSnap = await getDocs(
        query(collection(db, 'attendance'), where('sessionId', '==', sDoc.id), limit(1))
      );
      if (!attSessionSnap.empty) {
        throw new Error('Kelas tidak dapat dihapus karena terdapat sesi yang sudah memiliki data presensi.');
      }

      const leaveSessionSnap = await getDocs(
        query(collection(db, 'leaveRequests'), where('sessionId', '==', sDoc.id), limit(1))
      );
      if (!leaveSessionSnap.empty) {
        throw new Error('Kelas tidak dapat dihapus karena terdapat sesi yang sudah memiliki data izin.');
      }
    }

    const actorUid = await this.getActorUid(assistantId);

    // Soft-delete: batalkan sesi terjadwal aktif dan arsipkan kelas tanpa menghapus riwayat anggota
    const batch = writeBatch(db);

    activeSessions.forEach((sDoc) => {
      batch.update(sDoc.ref, {
        status: 'cancelled',
        cancelledBy: actorUid,
        cancelledAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    batch.update(classRef, {
      archived: true,
      archivedBy: actorUid,
      archivedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  }

  // === ANGGOTA KELAS ===

  async getRegisteredStudents(): Promise<StudentCandidate[]> {
    const db = await this.getDb();
    const { collection, getDocs, query, where } = await import('firebase/firestore');
    const q = query(collection(db, 'users'), where('role', '==', 'student'));
    const snapshot = await getDocs(q);

    return snapshot.docs
      .map((d) => {
        const data = d.data();
        const nim = String(data.identifier ?? d.id).trim();
        return {
          userId: nim,
          authUid: d.id,
          displayName: data.displayName ?? '',
          identifier: nim,
        };
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'id'));
  }

  async getRegisteredAssistants(): Promise<AssistantCandidate[]> {
    const db = await this.getDb();
    const { collection, getDocs, query, where } = await import('firebase/firestore');
    const q = query(collection(db, 'users'), where('role', '==', 'assistant'));
    const snapshot = await getDocs(q);

    return snapshot.docs
      .map((d) => {
        const data = d.data();
        return {
          uid: d.id,
          displayName: String(data.displayName ?? ''),
          identifier: String(data.identifier ?? d.id).trim(),
        };
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'id'));
  }

  async getClassMembers(classId: string): Promise<ClassMember[]> {
    const db = await this.getDb();
    const { collection, getDocs } = await import('firebase/firestore');
    const membersRef = collection(db, 'classes', classId, 'members');
    const snapshot = await getDocs(membersRef);

    return snapshot.docs.map((d) => {
      const data = d.data();
      const nim = String(data.identifier ?? data.userId ?? d.id).trim();
      return {
        userId: nim,
        role: 'student',
        displayName: data.displayName ?? '',
        identifier: nim,
        joinedAt: formatTimestamp(data.joinedAt),
      };
    });
  }

  subscribeClassMembers(
    classId: string,
    onData: (members: ClassMember[]) => void,
    onError?: (err: Error) => void
  ): () => void {
    let unsubscribe: (() => void) | null = null;
    let isCancelled = false;

    this.getDb()
      .then(async (db) => {
        if (isCancelled) return;
        const { collection, onSnapshot } = await import('firebase/firestore');
        const membersRef = collection(db, 'classes', classId, 'members');

        unsubscribe = onSnapshot(
          membersRef,
          (snapshot) => {
            const list: ClassMember[] = snapshot.docs.map((d) => {
              const data = d.data();
              const nim = String(data.identifier ?? data.userId ?? d.id).trim();
              return {
                userId: nim,
                role: 'student',
                displayName: data.displayName ?? '',
                identifier: nim,
                joinedAt: formatTimestamp(data.joinedAt),
              };
            });
            onData(list);
          },
          (err) => onError?.(err)
        );
      })
      .catch((err) => onError?.(err));

    return () => {
      isCancelled = true;
      if (unsubscribe) unsubscribe();
    };
  }

  async addMember(classId: string, input: AddMemberInput): Promise<ClassMember> {
    const db = await this.getDb();
    const { arrayUnion, doc, serverTimestamp, writeBatch } = await import('firebase/firestore');

    const memberNim = input.identifier.trim() || input.userId.trim();
    const memberDocRef = doc(db, 'classes', classId, 'members', memberNim);
    const classDocRef = doc(db, 'classes', classId);
    const payload = {
      userId: memberNim,
      role: 'student',
      displayName: input.displayName,
      identifier: memberNim,
      joinedAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(memberDocRef, payload);
    batch.update(classDocRef, {
      memberUids: arrayUnion(memberNim),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    return {
      userId: memberNim,
      role: 'student',
      displayName: input.displayName,
      identifier: memberNim,
      joinedAt: new Date().toISOString(),
    };
  }

  async removeMember(classId: string, memberId: string): Promise<void> {
    const db = await this.getDb();
    const { arrayRemove, doc, serverTimestamp, writeBatch } = await import('firebase/firestore');

    const batch = writeBatch(db);
    batch.delete(doc(db, 'classes', classId, 'members', memberId));
    batch.update(doc(db, 'classes', classId), {
      memberUids: arrayRemove(memberId),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  }

  // === SESI PRAKTIKUM & JADWAL ===

  async getSessions(classId?: string): Promise<PracticumSession[]> {
    const db = await this.getDb();
    const { collection, getDocs, query, where } = await import('firebase/firestore');

    const sessionsRef = collection(db, 'sessions');
    const q = classId
      ? query(sessionsRef, where('classId', '==', classId))
      : sessionsRef;

    const snapshot = await getDocs(q);
    return sortSessionsByStart(
      snapshot.docs
        .filter((docSnap) => docSnap.data().status !== 'cancelled')
        .map((docSnap) => mapSessionDoc(docSnap.id, docSnap.data())),
    );
  }

  subscribeSessions(
    classId: string | undefined,
    studentId: string | undefined,
    role: 'aslab' | 'assistant' | 'student',
    onData: (sessions: PracticumSession[], meta: { fromCache: boolean }) => void,
    onError?: (err: Error) => void,
    knownClassIds?: string[]
  ): () => void {
    let unsubscribe: (() => void) | null = null;
    let isCancelled = false;

    this.getDb()
      .then(async (db) => {
        if (isCancelled) return;
        const { collection, onSnapshot, query, where } = await import('firebase/firestore');
        const sessionsRef = collection(db, 'sessions');

        const subscribeForClassIds = (targetClassIds: string[]): (() => void) => {
          if (targetClassIds.length === 0) {
            onData([], { fromCache: false });
            return () => {};
          }

          const byClass = new Map<string, PracticumSession[]>();
          const fromCacheByClass = new Map<string, boolean>();
          const resolved = new Set<string>();
          const unsubs = targetClassIds.map((cId) =>
            onSnapshot(
              query(sessionsRef, where('classId', '==', cId)),
              { includeMetadataChanges: true },
              (snapshot) => {
                byClass.set(
                  cId,
                  snapshot.docs
                    .filter((docSnap) => docSnap.data().status !== 'cancelled')
                    .map((docSnap) => mapSessionDoc(docSnap.id, docSnap.data())),
                );
                fromCacheByClass.set(cId, snapshot.metadata.fromCache);
                resolved.add(cId);
                if (resolved.size >= targetClassIds.length) {
                  onData(sortSessionsByStart(Array.from(byClass.values()).flat()), {
                    fromCache: Array.from(fromCacheByClass.values()).some(Boolean),
                  });
                }
              },
              (err) => onError?.(err),
            ),
          );

          return () => {
            unsubs.forEach((unsub) => unsub());
          };
        };

        if (classId) {
          unsubscribe = subscribeForClassIds([classId]);
        } else if (knownClassIds !== undefined) {
          // Reuse already-subscribed class IDs to avoid opening a duplicate classes listener.
          unsubscribe = subscribeForClassIds(Array.from(new Set(knownClassIds)).filter(Boolean));
        } else if ((role === 'student' && studentId) || role === 'assistant' || role === 'aslab') {
          const classesRef = collection(db, 'classes');
          const qClasses =
            role === 'student'
              ? query(classesRef, where('memberUids', 'array-contains', studentId))
              : role === 'assistant' && studentId
                ? query(classesRef, where('assistantIds', 'array-contains', studentId))
                : classesRef;
          let sessionsUnsub: (() => void) | null = null;
          let prevClassIdsKey: string | null = null;

          const origUnsub = onSnapshot(
            qClasses,
            { includeMetadataChanges: true },
            (classSnap) => {
              const classIds = classSnap.docs
                .filter((d) => d.data().archived !== true)
                .map((d) => d.id);
              const nextKey = [...classIds].sort().join(',');
              if (nextKey === prevClassIdsKey) return;
              prevClassIdsKey = nextKey;

              if (sessionsUnsub) {
                sessionsUnsub();
                sessionsUnsub = null;
              }
              sessionsUnsub = subscribeForClassIds(classIds);
            },
            (err) => onError?.(err),
          );

          unsubscribe = () => {
            origUnsub();
            if (sessionsUnsub) sessionsUnsub();
          };
        } else {
          onData([], { fromCache: false });
        }
      })
      .catch((err) => onError?.(err));

    return () => {
      isCancelled = true;
      if (unsubscribe) unsubscribe();
    };
  }

  async getSession(sessionId: string): Promise<PracticumSession | null> {
    const db = await this.getDb();
    const { doc, getDoc } = await import('firebase/firestore');
    const docSnap = await getDoc(doc(db, 'sessions', sessionId));
    if (!docSnap.exists() || docSnap.data().status === 'cancelled') return null;

    return mapSessionDoc(docSnap.id, docSnap.data());
  }

  subscribeSession(
    sessionId: string,
    onData: (session: PracticumSession | null) => void,
    onError?: (err: Error) => void
  ): () => void {
    let unsubscribe: (() => void) | null = null;
    let isCancelled = false;

    this.getDb()
      .then(async (db) => {
        if (isCancelled) return;
        const { doc, onSnapshot } = await import('firebase/firestore');

        unsubscribe = onSnapshot(
          doc(db, 'sessions', sessionId),
          (docSnap) => {
            if (!docSnap.exists() || docSnap.data().status === 'cancelled') {
              onData(null);
              return;
            }
            onData(mapSessionDoc(docSnap.id, docSnap.data()));
          },
          (err) => onError?.(err)
        );
      })
      .catch((err) => onError?.(err));

    return () => {
      isCancelled = true;
      if (unsubscribe) unsubscribe();
    };
  }

  async createSession(input: CreateSessionInput, assistantId: string): Promise<PracticumSession> {
    const db = await this.getDb();
    const { addDoc, collection, serverTimestamp, Timestamp } = await import('firebase/firestore');

    const startDate = new Date(input.startsAt);
    const endDate = new Date(input.endsAt);

    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
      throw new Error('Format timestamp waktu mulai atau selesai tidak valid');
    }
    if (startDate.getDay() === 0 || startDate.getDay() === 6) {
      throw new Error('Jadwal praktikum tidak dapat dijadwalkan pada hari Sabtu atau Minggu');
    }
    if (startDate >= endDate) {
      throw new Error('Waktu selesai harus lebih lambat dari waktu mulai');
    }

    const lab = await readSessionLab(db, input.labId);
    assertNoScheduleConflict(await getActiveSessionsForConflictCheck(db), {
      classId: input.classId,
      ...lab,
      startsAt: startDate.toISOString(),
      endsAt: endDate.toISOString(),
      date: input.date,
    });

    const payload = {
      classId: input.classId,
      title: input.title,
      ...lab,
      startsAt: Timestamp.fromDate(startDate),
      endsAt: Timestamp.fromDate(endDate),
      status: 'scheduled',
      createdBy: assistantId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const docRef = await addDoc(collection(db, 'sessions'), payload);

    return {
      id: docRef.id,
      classId: input.classId,
      title: input.title,
      ...lab,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      status: 'scheduled',
      createdBy: assistantId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }

  async updateSession(sessionId: string, input: UpdateSessionInput): Promise<void> {
    const db = await this.getDb();
    const { doc, getDoc, serverTimestamp, Timestamp, updateDoc } = await import('firebase/firestore');

    const sessionRef = doc(db, 'sessions', sessionId);
    const snapshot = await getDoc(sessionRef);
    if (!snapshot.exists()) {
      throw new Error('Sesi tidak ditemukan');
    }
    const current = snapshot.data();
    if (current.status !== 'scheduled') {
      throw new Error('Sesi yang sudah dibuka, selesai, atau dibatalkan tidak dapat diubah isinya.');
    }
    const updatePayload: Record<string, any> = {
      updatedAt: serverTimestamp(),
    };

    if (input.title !== undefined) updatePayload.title = input.title;
    const newLab = input.labId && input.labId.trim() !== current.labId
      ? await readSessionLab(db, input.labId)
      : undefined;
    if (newLab) Object.assign(updatePayload, newLab);

    const mergedStartDate =
      input.startsAt !== undefined ? new Date(input.startsAt) : parseSessionDate(current.startsAt);
    const mergedEndDate =
      input.endsAt !== undefined ? new Date(input.endsAt) : parseSessionDate(current.endsAt);

    if (Number.isNaN(mergedStartDate.getTime()) || Number.isNaN(mergedEndDate.getTime())) {
      throw new Error('Format timestamp waktu mulai atau selesai tidak valid');
    }
    if (mergedStartDate.getDay() === 0 || mergedStartDate.getDay() === 6) {
      throw new Error('Jadwal praktikum tidak dapat dipindahkan ke hari Sabtu atau Minggu');
    }
    if (mergedStartDate >= mergedEndDate) {
      throw new Error('Waktu selesai harus lebih lambat dari waktu mulai');
    }

    assertNoScheduleConflict(await getActiveSessionsForConflictCheck(db), {
      classId: current.classId,
      labId: newLab?.labId ?? (typeof current.labId === 'string' ? current.labId : undefined),
      location: newLab?.location ?? (typeof current.location === 'string' ? current.location : undefined),
      locationName:
        newLab?.locationName ??
        (typeof current.locationName === 'string' ? current.locationName : undefined),
      startsAt: mergedStartDate.toISOString(),
      endsAt: mergedEndDate.toISOString(),
      excludeSessionId: sessionId,
    });

    if (input.startsAt !== undefined) updatePayload.startsAt = Timestamp.fromDate(mergedStartDate);
    if (input.endsAt !== undefined) updatePayload.endsAt = Timestamp.fromDate(mergedEndDate);

    await updateDoc(sessionRef, updatePayload);


  }

  async deleteSession(sessionId: string, assistantId?: string): Promise<void> {
    const db = await this.getDb();
    const { collection, doc, getDoc, getDocs, limit, query, serverTimestamp, updateDoc, where } =
      await import('firebase/firestore');

    const sessionRef = doc(db, 'sessions', sessionId);
    const snap = await getDoc(sessionRef);
    if (!snap.exists() || snap.data().status === 'cancelled') throw new Error('Sesi tidak ditemukan');

    const data = snap.data();
    if (data.status !== 'scheduled') {
      throw new Error('Hanya sesi berstatus "scheduled" (belum dibuka) yang boleh dihapus.');
    }

    // Periksa apakah sesi sudah memiliki data presensi
    const attSnap = await getDocs(
      query(collection(db, 'attendance'), where('sessionId', '==', sessionId), limit(1))
    );
    if (!attSnap.empty) {
      throw new Error('Sesi tidak dapat dihapus karena sudah memiliki data presensi.');
    }

    // Periksa apakah sesi sudah memiliki data pengajuan izin
    const leaveSnap = await getDocs(
      query(collection(db, 'leaveRequests'), where('sessionId', '==', sessionId), limit(1))
    );
    if (!leaveSnap.empty) {
      throw new Error('Sesi tidak dapat dihapus karena sudah memiliki data pengajuan izin.');
    }

    const actorUid = await this.getActorUid(assistantId);

    await updateDoc(sessionRef, {
      status: 'cancelled',
      cancelledBy: actorUid,
      cancelledAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // === LIFECYCLE SESI (BUKA & TUTUP) ===

  async openSession(sessionId: string, assistantId: string): Promise<void> {
    const db = await this.getDb();
    const { doc, getDoc, runTransaction, serverTimestamp } = await import('firebase/firestore');

    const sessionRef = doc(db, 'sessions', sessionId);
    const snap = await getDoc(sessionRef);
    if (!snap.exists()) throw new Error('Sesi tidak ditemukan');

    const data = snap.data();
    if (data.status !== 'scheduled') {
      throw new Error(`Sesi tidak dapat dibuka dari status "${data.status}".`);
    }

    assertSessionWithinStartWindow({
      startsAt: formatTimestamp(data.startsAt),
      endsAt: formatTimestamp(data.endsAt),
    });

    assertPreviousSessionsClosed(await this.getSessions(data.classId), sessionId);

    await runTransaction(db, async (transaction) => {
      const latest = (await transaction.get(sessionRef)).data();
      if (latest?.status !== 'scheduled') throw new Error('Sesi sudah diubah. Muat ulang jadwal.');
      assertSessionWithinStartWindow({
        startsAt: formatTimestamp(latest.startsAt),
        endsAt: formatTimestamp(latest.endsAt),
      });
      const labId = latest.labId;
      const lab = !hasSessionPolicy(latest) && typeof labId === 'string' && labId
        && !labId.includes('/') && labId !== '.' && labId !== '..'
        ? (await transaction.get(doc(db, 'labs', labId))).data() : undefined;
      transaction.update(sessionRef, {
        ...resolveSessionPolicy(latest, lab),
        status: 'open',
        openedBy: assistantId,
        openedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });


  }

  async closeSession(sessionId: string, assistantId: string): Promise<void> {
    const db = await this.getDb();
    const { doc, runTransaction, serverTimestamp } = await import('firebase/firestore');

    const sessionRef = doc(db, 'sessions', sessionId);
    await runTransaction(db, async (transaction) => {
      const data = (await transaction.get(sessionRef)).data();
      if (!data) throw new Error('Sesi tidak ditemukan');
      if (data.status !== 'open') throw new Error(`Sesi tidak dapat ditutup dari status "${data.status}".`);
      transaction.update(sessionRef, {
        status: 'closed',
        closedBy: assistantId,
        closedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }
}
