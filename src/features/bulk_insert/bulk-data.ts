import { makeLabDraft, validateLabDraft } from '../aslab/lab-form';
import type { LabInput, StoredLab } from '../labs/firestore-labs';
import type { PracticumClass } from '../practicum/types';
import { validateClassInput } from '../practicum/validation';
import type { BulkInsertType, BulkRowItem } from '@/types';

import { aslabClassId, hasClassName } from './class-creation';
import { DEFAULT_SESSION_COUNT, validateWeeklySchedule, type WeeklySchedule } from './weekly-schedule';

export type BulkData = Record<string, string>;
export type BulkRow = BulkRowItem<BulkData>;
type MemberRecord = { id: string; identifier: string; displayName: string };
type ClassSummary = Pick<PracticumClass, 'id' | 'courseName' | 'className'>;
type LabSummary = Pick<StoredLab, 'id' | 'roomCode' | 'isActive'>;
export type BulkRecord =
  | { kind: 'lab'; id: string; data: LabInput }
  | { kind: 'class'; id: string; courseName: string; className: string; labId: string; schedule?: WeeklySchedule }
  | (MemberRecord & { kind: 'student' })
  | (MemberRecord & { kind: 'asprak'; classId?: string });

export const MAX_BULK_ROWS = 100;
export const MAX_BULK_FILE_BYTES = 256_000;

export function assertCsvFileName(name: string) {
  if (!name.toLowerCase().endsWith('.csv')) throw new Error('Unggah berkas dengan ekstensi .csv.');
}

export const BULK_LABELS = {
  lab: 'Laboratorium',
  student: 'Praktikan',
  asprak: 'Asisten Praktikum',
} satisfies Record<BulkInsertType, string>;

export const BULK_FIELDS = {
  lab: {
    name: 'Nama lab', roomCode: 'Kode ruang', latitude: 'Latitude', longitude: 'Longitude',
  },
  student: { nim: 'NIM', displayName: 'Nama praktikan' },
  asprak: { classLabel: 'Kelas Praktikum', assistantCode: 'ID Asprak', displayName: 'Nama' },
} satisfies Record<BulkInsertType, Record<string, string>>;

const LAB_CLASS_FIELDS = {
  courseName: 'Matakuliah', className: 'Kelas Praktikum', roomId: 'ID ruang',
  sessionPeriod: 'Periode Sesi', sessionCount: 'Jumlah Sesi',
};
const TEMPLATE_EXAMPLES = {
  lab: {
    courseName: 'Dasar Pemrograman',
    className: 'A3',
    roomId: 'E202',
    sessionPeriod: '2026-12-07 08:00-10:00',
    sessionCount: String(DEFAULT_SESSION_COUNT),
  },
  student: {
    nim: '24060124130101',
    displayName: 'Contoh Praktikan',
  },
  asprak: {
    classLabel: 'Dasar Pemrograman - A3',
    assistantCode: '24060122120099',
    displayName: 'Contoh Asisten Praktikum',
  },
} as const;

export function getBulkRowFields(type: BulkInsertType, data: BulkData): Record<string, string> {
  return type === 'lab' && Object.hasOwn(data, 'courseName') ? LAB_CLASS_FIELDS : BULK_FIELDS[type];
}

export function assistantClassLabel(cls: ClassSummary): string {
  return `${cls.courseName} - ${cls.className}`;
}

export function getTemplate(type: BulkInsertType) {
  const headers = type === 'student' ? Object.keys(TEMPLATE_EXAMPLES.student)
    : Object.values(type === 'lab' ? LAB_CLASS_FIELDS : BULK_FIELDS.asprak);
  const exampleCells = Object.values(TEMPLATE_EXAMPLES[type]).map(
    (value) => '"' + value.replace(/"/g, '""') + '"',
  );
  const lines = [headers.join(','), exampleCells.join(',')];
  return {
    name: `template-${type === 'student' ? 'praktikan' : type}.csv`,
    content: '\uFEFF' + lines.join('\r\n') + '\r\n',
    mimeType: 'text/csv',
  };
}

function csvRecords(text: string): string[][] {
  const delimiter = text.split(/\r?\n/, 1)[0].includes(';') ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let closed = false;

  function endCell() {
    row.push(cell.trim());
    cell = '';
    closed = false;
  }

  function endRow() {
    endCell();
    if (row.some(Boolean)) rows.push(row);
    row = [];
  }

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (char === delimiter) {
      endCell();
    } else if (char === '\r' || char === '\n') {
      endRow();
      if (char === '\r' && text[i + 1] === '\n') i++;
    } else if (char === '"' && !closed && !cell.trim()) {
      cell = '';
      quoted = true;
    } else if (closed ? !/\s/.test(char) : char === '"') {
      throw new Error('Tanda kutip CSV tidak valid.');
    } else if (!closed) {
      cell += char;
    }
  }
  if (quoted) throw new Error('Ada tanda kutip CSV yang belum ditutup.');
  endRow();
  return rows;
}

export function newBulkRow(type: BulkInsertType, index: number, data: BulkData = {}): BulkRow {
  const fields = Object.keys(getBulkRowFields(type, data)).filter((key) =>
    (key !== 'classLabel' && key !== 'sessionPeriod') || Object.hasOwn(data, key));
  const values = Object.fromEntries(fields.map((key) => [key, data[key] ?? '']));
  if (Object.hasOwn(values, 'sessionCount')) values.sessionCount ||= String(DEFAULT_SESSION_COUNT);
  return {
    rowId: String(index),
    rawIndex: index,
    data: values,
    missingFields: fields.filter((key) => !values[key].trim()),
    validationError: null,
    reviewStatus: 'pending',
  };
}

function normalizeHeader(value: string): string {
  return value.toLowerCase().replace(/\s+/g, '');
}

function matchHeader(header: string, labels: Record<string, string>): string | undefined {
  const normalized = normalizeHeader(header);
  return Object.entries(labels).find(([key, label]) =>
    normalized === normalizeHeader(key) || normalized === normalizeHeader(label))?.[0];
}

export function parseBulkFile(type: BulkInsertType, input: string): BulkRow[] {
  const text = input.replace(/^\uFEFF/, '').trim();
  if (!text) throw new Error('Berkas kosong.');
  const [csvHeaders, ...rows] = csvRecords(text);
  const isLabClass = type === 'lab' && csvHeaders?.some((header) => matchHeader(header, LAB_CLASS_FIELDS));
  const labels = isLabClass ? LAB_CLASS_FIELDS : BULK_FIELDS[type];
  const fields = Object.keys(labels);
  const headers = isLabClass || type === 'asprak'
    ? csvHeaders?.map((header) => matchHeader(header, labels) ?? header) : csvHeaders;
  const requiredHeaders = isLabClass ? ['courseName', 'className', 'roomId'] : [type === 'asprak' ? 'assistantCode' : fields[0]];
  if (!headers || new Set(headers).size !== headers.length || headers.some((key) => !fields.includes(key))
    || requiredHeaders.some((key) => !headers.includes(key))
    || (isLabClass && headers.includes('sessionCount') && !headers.includes('sessionPeriod'))) {
    throw new Error('Header CSV tidak sesuai. Gunakan template untuk jenis data yang dipilih.');
  }
  if (rows.some((cells) => cells.length > headers.length)) {
    throw new Error('Ada baris dengan lebih banyak kolom daripada header CSV.');
  }
  const parsed = rows.flatMap((cells, index) => {
    const values = Object.fromEntries(headers.map((key, column) => [key, cells[column] ?? '']));
    if (isLabClass && values.sessionCount === String(DEFAULT_SESSION_COUNT)
      && Object.entries(values).every(([key, value]) => key === 'sessionCount' || !value)) return [];
    return [newBulkRow(type, index + 1, values)];
  });
  if (!parsed.length) throw new Error('Berkas belum berisi baris data.');
  if (parsed.length > MAX_BULK_ROWS) throw new Error(`Maksimal ${MAX_BULK_ROWS} baris per berkas.`);
  return parsed;
}

function normalizeClassLabel(value: string): string {
  return value.trim().replace(/\s*[·\-–]\s*/g, ' - ').replace(/\s+/g, ' ').toLowerCase();
}

export function validateBulkRow(
  type: BulkInsertType, row: BulkRow, classes: readonly ClassSummary[] = [], labs: readonly LabSummary[] = [],
):
  { record: BulkRecord } | { error: string } {
  if (row.missingFields.length) return { error: 'Isi semua kolom wajib.' };

  if (type === 'lab') {
    if (Object.hasOwn(row.data, 'courseName')) {
      const validation = validateClassInput({
        courseName: row.data.courseName,
        className: row.data.className,
        lab: row.data.roomId.trim() || 'lab',
      });
      if ('error' in validation) return validation;
      const { courseName, className } = validation.value;
      const registeredCourse = classes.find((cls) =>
        normalizeClassLabel(cls.courseName) === normalizeClassLabel(courseName))?.courseName.trim();
      if (!registeredCourse) return { error: 'Mata kuliah tidak ditemukan. Isi nama mata kuliah yang terdaftar.' };
      if (hasClassName(classes, registeredCourse, className)) {
        return { error: 'Kelas ' + className + ' sudah ada pada mata kuliah ini.' };
      }

      const roomId = row.data.roomId.trim();
      const exactLab = labs.find((lab) => lab.id === roomId);
      const rooms = exactLab ? [exactLab] : labs.filter((lab) => lab.isActive
        && lab.roomCode?.trim().toLowerCase() === roomId.toLowerCase());
      if (rooms.length > 1) return { error: 'Kode ruang dipakai lebih dari satu lab. Gunakan ID unik ruang.' };
      if (!rooms[0]?.isActive) return { error: 'ID ruang tidak ditemukan pada laboratorium aktif.' };
      const planned = Object.hasOwn(row.data, 'sessionPeriod')
        ? validateWeeklySchedule(row.data.sessionPeriod, row.data.sessionCount) : undefined;
      if (planned && 'error' in planned) return planned;
      return { record: {
        kind: 'class', id: aslabClassId(registeredCourse, className),
        courseName: registeredCourse, className, labId: rooms[0].id,
        ...(planned ? { schedule: planned.schedule } : {}),
      } };
    }
    const result = validateLabDraft({
      ...makeLabDraft(),
      capacity: '32',
      name: row.data.name, roomCode: row.data.roomCode,
      latitude: row.data.latitude, longitude: row.data.longitude,
    });
    if ('error' in result) return result;
    let id: string;
    try {
      id = 'import-' + encodeURIComponent(result.data.roomCode.toLowerCase()).replace(/~/g, '%7E');
    } catch {
      return { error: 'Kode ruang mengandung karakter yang tidak valid.' };
    }
    if (id.length > 1500) return { error: 'Kode ruang terlalu panjang.' };
    return { record: { kind: type, id, data: result.data } };
  }

  const identifier = row.data[type === 'student' ? 'nim' : 'assistantCode'].trim();
  const displayName = row.data.displayName.trim();
  if (type === 'student' && identifier.includes('/')) {
    return { error: 'NIM tidak boleh mengandung garis miring.' };
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{2,39}$/.test(identifier)) {
    return { error: 'NIM atau kode Asisten Praktikum harus 3–40 karakter dan tidak boleh mengandung spasi.' };
  }
  if (displayName.length < 2 || displayName.length > 100) {
    return { error: 'Nama harus 2–100 karakter.' };
  }
  const id = `${type}_${identifier.toLowerCase().replace(/\//g, '~')}`;
  if (type === 'asprak' && row.data.classLabel) {
    const value = normalizeClassLabel(row.data.classLabel);
    const matches = classes.filter((cls) => value === normalizeClassLabel(cls.className)
      || value === normalizeClassLabel(assistantClassLabel(cls)));
    if (!matches.length) return { error: 'Kelas praktikum tidak ditemukan. Gunakan nama kelas yang terdaftar.' };
    if (matches.length > 1) {
      return { error: 'Kode kelas dipakai di lebih dari satu kelas. Isi dengan format Mata Kuliah - Kode Kelas.' };
    }
    return { record: { kind: type, id, identifier, displayName, classId: matches[0].id } };
  }
  return { record: { kind: type, id, identifier, displayName } };
}

export function buildLabMemberDocId(labId: string, role: 'student' | 'asprak', identifier: string): string {
  const safeLab = labId.trim();
  const normIdentifier = identifier.trim().toLowerCase().replace(/\//g, '~');
  return `${safeLab}_${role}_${normIdentifier}`;
}
