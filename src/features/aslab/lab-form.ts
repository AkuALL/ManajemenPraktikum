import { DEFAULT_FINE_AMOUNT, DEFAULT_GRACE_PERIOD_MINUTES } from '@/features/fines/grace-period';
import type { LabInput, StoredLab } from '@/features/labs/firestore-labs';
import { DEFAULT_LAB_RADIUS_METERS } from '@/features/labs/fsm-undip-labs';

export type LabDraft = Record<Exclude<keyof LabInput, 'courseId' | 'courseName'>, string> & {
  courseId?: string;
  courseName?: string;
};

export type GlobalAttendancePolicy = {
  radiusMeters: number;
  defaultGracePeriodMinutes: number;
  defaultFineAmount: number;
};

export type GlobalAttendancePolicyDraft = {
  radiusMeters: string;
  defaultGracePeriodMinutes: string;
  defaultFineAmount: string;
};

function readValidRadius(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 10 && value <= 500
    ? value
    : DEFAULT_LAB_RADIUS_METERS;
}

function readValidGracePeriod(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : DEFAULT_GRACE_PERIOD_MINUTES;
}

function readValidFineAmount(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : DEFAULT_FINE_AMOUNT;
}

export function resolveGlobalAttendancePolicy(
  labs: readonly Pick<
    StoredLab,
    'radiusMeters' | 'defaultGracePeriodMinutes' | 'defaultFineAmount' | 'isActive'
  >[],
): GlobalAttendancePolicy & { hasInconsistentValues: boolean } {
  const baselineLab = labs.find((lab) => lab.isActive) ?? labs[0];
  const radiusMeters = readValidRadius(baselineLab?.radiusMeters);
  const defaultGracePeriodMinutes = readValidGracePeriod(baselineLab?.defaultGracePeriodMinutes);
  const defaultFineAmount = readValidFineAmount(baselineLab?.defaultFineAmount);
  const hasInconsistentValues = labs.some(
    (lab) =>
      readValidRadius(lab.radiusMeters) !== radiusMeters
      || readValidGracePeriod(lab.defaultGracePeriodMinutes) !== defaultGracePeriodMinutes
      || readValidFineAmount(lab.defaultFineAmount) !== defaultFineAmount,
  );

  return {
    radiusMeters,
    defaultGracePeriodMinutes,
    defaultFineAmount,
    hasInconsistentValues,
  };
}

export function makeGlobalPolicyDraft(
  policy: GlobalAttendancePolicy,
): GlobalAttendancePolicyDraft {
  return {
    radiusMeters: String(policy.radiusMeters),
    defaultGracePeriodMinutes: String(policy.defaultGracePeriodMinutes),
    defaultFineAmount: String(policy.defaultFineAmount),
  };
}

export function validateGlobalPolicyDraft(
  draft: GlobalAttendancePolicyDraft,
): { data: GlobalAttendancePolicy } | { error: string } {
  const radiusMeters = parseLabNumber(draft.radiusMeters);
  const defaultGracePeriodMinutes = parseLabNumber(draft.defaultGracePeriodMinutes);
  const defaultFineAmount = parseLabNumber(draft.defaultFineAmount);

  if (!Number.isFinite(radiusMeters) || radiusMeters < 10 || radiusMeters > 500) {
    return { error: 'Cakupan lokasi presensi harus antara 10 dan 500 meter.' };
  }
  if (!Number.isSafeInteger(defaultGracePeriodMinutes) || defaultGracePeriodMinutes < 0) {
    return { error: 'Toleransi keterlambatan harus berupa bilangan bulat mulai dari 0 menit.' };
  }
  if (!Number.isSafeInteger(defaultFineAmount) || defaultFineAmount < 0) {
    return { error: 'Denda keterlambatan per menit harus berupa bilangan bulat mulai dari Rp0.' };
  }

  return {
    data: {
      radiusMeters,
      defaultGracePeriodMinutes,
      defaultFineAmount,
    },
  };
}

export function makeLabDraft(lab?: StoredLab, globalPolicy?: GlobalAttendancePolicy): LabDraft {
  return {
    name: lab?.name ?? '',
    building: lab?.building ?? '',
    floor: lab?.floor?.toString() ?? '',
    capacity: lab ? String(lab.capacity) : '',
    roomCode: lab?.roomCode ?? lab?.id.toUpperCase() ?? '',
    latitude: lab ? String(lab.latitude) : '',
    longitude: lab ? String(lab.longitude) : '',
    radiusMeters: String(globalPolicy?.radiusMeters ?? lab?.radiusMeters ?? DEFAULT_LAB_RADIUS_METERS),
    defaultGracePeriodMinutes: String(
      globalPolicy?.defaultGracePeriodMinutes ?? lab?.defaultGracePeriodMinutes ?? DEFAULT_GRACE_PERIOD_MINUTES,
    ),
    defaultFineAmount: String(
      globalPolicy?.defaultFineAmount ?? lab?.defaultFineAmount ?? DEFAULT_FINE_AMOUNT,
    ),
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
  const courseId = draft.courseId?.trim() || undefined;
  const courseName = draft.courseName?.trim() || undefined;
  const floor = draft.floor.trim() ? parseLabNumber(draft.floor) : null;
  const capacity = parseLabNumber(draft.capacity);
  const latitude = parseLabNumber(draft.latitude);
  const longitude = parseLabNumber(draft.longitude);
  const radiusMeters = parseLabNumber(draft.radiusMeters);
  const defaultGracePeriodMinutes = parseLabNumber(draft.defaultGracePeriodMinutes);
  const defaultFineAmount = parseLabNumber(draft.defaultFineAmount);

  if (name.length < 2 || name.length > 120) return { error: 'Nama lab harus 2–120 karakter.' };
  if (building && (building.length < 2 || building.length > 160)) {
    return { error: 'Nama gedung harus 2–160 karakter jika diisi.' };
  }
  if (!roomCode || roomCode.length > 160) return { error: 'Isi kode ruang (maksimal 160 karakter).' };
  if ((courseId && courseId.length > 160) || (courseName && courseName.length > 160)) {
    return { error: 'Kode dan nama mata kuliah maksimal 160 karakter.' };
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
      name, building, roomCode, floor, capacity, latitude, longitude,
      radiusMeters, defaultGracePeriodMinutes, defaultFineAmount,
      ...(courseId ? { courseId } : {}),
      ...(courseName ? { courseName } : {}),
    },
  };
}
