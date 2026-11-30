import { DEFAULT_LAB_RADIUS_METERS, FSM_UNDIP_LABS } from '@/features/labs/fsm-undip-labs';
import type { LabInput, StoredLab } from '@/features/labs/firestore-labs';

export type LabDraft = Record<keyof LabInput, string>;

export function makeLabDraft(lab?: StoredLab): LabDraft {
  const location = lab ?? FSM_UNDIP_LABS[0];
  return {
    name: lab?.name ?? '',
    building: lab?.building ?? '',
    floor: lab?.floor?.toString() ?? '',
    capacity: String(lab?.capacity ?? 32),
    roomCode: lab?.roomCode ?? lab?.id.toUpperCase() ?? '',
    courseId: lab?.courseId ?? '',
    courseName: lab?.courseName ?? '',
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    radiusMeters: String(lab?.radiusMeters ?? DEFAULT_LAB_RADIUS_METERS),
    defaultGracePeriodMinutes: String(lab?.defaultGracePeriodMinutes ?? 15),
    defaultFineAmount: lab?.defaultFineAmount?.toString() ?? '',
  };
}

export function parseLabNumber(value: string): number {
  const text = value.trim().replace(',', '.');
  return /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text) ? Number(text) : NaN;
}

export function validateLabDraft(draft: LabDraft): { data: LabInput } | { error: string } {
  const name = draft.name.trim();
  const building = draft.building.trim();
  const roomCode = draft.roomCode.trim();
  const courseId = draft.courseId.trim();
  const courseName = draft.courseName.trim();
  const floor = draft.floor.trim() ? parseLabNumber(draft.floor) : null;
  const capacity = parseLabNumber(draft.capacity);
  const latitude = parseLabNumber(draft.latitude);
  const longitude = parseLabNumber(draft.longitude);
  const radiusMeters = parseLabNumber(draft.radiusMeters);
  const defaultGracePeriodMinutes = parseLabNumber(draft.defaultGracePeriodMinutes);
  const defaultFineAmount = parseLabNumber(draft.defaultFineAmount);

  if (name.length < 2 || name.length > 120) return { error: 'Nama lab harus 2–120 karakter.' };
  if (building.length < 2 || building.length > 160) return { error: 'Nama gedung harus 2–160 karakter.' };
  if (!roomCode || roomCode.length > 160) return { error: 'Isi kode ruang (maksimal 160 karakter).' };
  if (!courseId || !courseName || courseId.length > 160 || courseName.length > 160) {
    return { error: 'Isi kode dan nama mata kuliah (masing-masing maksimal 160 karakter).' };
  }
  if (floor !== null && (!Number.isSafeInteger(floor) || floor < 0)) {
    return { error: 'Lantai harus berupa bilangan bulat mulai dari 0.' };
  }
  if (!Number.isSafeInteger(capacity) || capacity <= 0) {
    return { error: 'Kapasitas harus berupa bilangan bulat lebih dari 0.' };
  }
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    return { error: 'Latitude harus antara -90 dan 90.' };
  }
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return { error: 'Longitude harus antara -180 dan 180.' };
  }
  if (!Number.isFinite(radiusMeters) || radiusMeters < 10 || radiusMeters > 500) {
    return { error: 'Radius presensi harus antara 10 dan 500 meter.' };
  }
  if (!Number.isSafeInteger(defaultGracePeriodMinutes) || defaultGracePeriodMinutes < 0) {
    return { error: 'Isi toleransi keterlambatan dalam menit, sebagai bilangan bulat mulai dari 0.' };
  }
  if (!Number.isSafeInteger(defaultFineAmount) || defaultFineAmount < 0) {
    return { error: 'Isi nominal denda dalam rupiah, sebagai bilangan bulat mulai dari 0.' };
  }

  return {
    data: {
      name, building, roomCode, courseId, courseName, floor, capacity, latitude, longitude,
      radiusMeters, defaultGracePeriodMinutes, defaultFineAmount,
    },
  };
}
