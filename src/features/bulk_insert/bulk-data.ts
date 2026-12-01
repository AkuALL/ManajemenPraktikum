import { validateLabDraft } from '../aslab/lab-form';
import type { LabInput } from '../labs/firestore-labs';
import type { BulkInsertType, BulkRowItem } from '@/types';

export type BulkData = Record<string, string>;
export type BulkRow = BulkRowItem<BulkData>;
export type BulkFormat = 'csv' | 'json';
export type BulkTarget = { labId: string; courseId: string; courseName: string };
export type BulkRecord =
  | { kind: 'lab'; id: string; data: LabInput }
  | { kind: 'student' | 'asprak'; id: string; labId: string; identifier: string; displayName: string };

export const MAX_BULK_ROWS = 100;
export const MAX_BULK_FILE_BYTES = 256_000;

export function bulkFileFormat(name: string): BulkFormat {
  const extension = name.toLowerCase().split('.').pop();
  if (extension !== 'json' && extension !== 'csv') throw new Error('Gunakan berkas CSV atau JSON.');
  return extension;
}

export const BULK_LABELS = {
  lab: 'Laboratorium',
  student: 'Praktikan',
  asprak: 'Asisten Praktikum',
} satisfies Record<BulkInsertType, string>;

export const BULK_FIELDS = {
  lab: {
    name: 'Nama lab', building: 'Gedung', roomCode: 'Kode ruang',
    floor: 'Lantai (opsional)', capacity: 'Kapasitas', latitude: 'Latitude',
    longitude: 'Longitude', radiusMeters: 'Radius (meter)',
    defaultGracePeriodMinutes: 'Toleransi (menit)', defaultFineAmount: 'Denda/menit (Rp)',
  },
  student: { nim: 'NIM', displayName: 'Nama praktikan' },
  asprak: { assistantCode: 'Kode Asisten Praktikum', displayName: 'Nama Asisten Praktikum' },
} satisfies Record<BulkInsertType, Record<string, string>>;

const TEMPLATE_ROWS = {
  lab: {
    name: 'Lab Komputer A', building: 'Gedung Informatika', roomCode: 'LAB-A', floor: '2',
    capacity: '32', latitude: '-7.048237', longitude: '110.440766', radiusMeters: '50',
    defaultGracePeriodMinutes: '15', defaultFineAmount: '1000',
  },
  student: { nim: '24060124130101', displayName: 'Contoh Praktikan' },
  asprak: { assistantCode: 'ASPR-01', displayName: 'Contoh Asisten Praktikum' },
};

export function getTemplate(type: BulkInsertType, format: BulkFormat) {
  const example = TEMPLATE_ROWS[type];
  const content = format === 'json'
    ? JSON.stringify([example], null, 2)
    : '\uFEFF' + Object.keys(example).join(',') + '\r\n'
      + Object.values(example).map((value) => '"' + value.replace(/"/g, '""') + '"').join(',') + '\r\n';
  return {
    name: `template-${type === 'student' ? 'praktikan' : type}.${format}`,
    content,
    mimeType: format === 'csv' ? 'text/csv' : 'application/json',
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
  const fields = Object.keys(BULK_FIELDS[type]);
  return {
    rowId: String(index),
    rawIndex: index,
    data: Object.fromEntries(fields.map((key) => [key, data[key] ?? ''])),
    missingFields: fields.filter((key) => key !== 'floor' && !data[key]?.trim()),
    validationError: null,
    reviewStatus: 'pending',
  };
}

export function parseBulkFile(type: BulkInsertType, format: BulkFormat, input: string): BulkRow[] {
  const text = input.replace(/^\uFEFF/, '').trim();
  if (!text) throw new Error('Berkas kosong.');
  const fields = Object.keys(BULK_FIELDS[type]);
  let records: Record<string, unknown>[];
  if (format === 'csv') {
    const [headers, ...rows] = csvRecords(text);
    if (!headers || new Set(headers).size !== headers.length || headers.some((key) => !fields.includes(key))
      || headers.length === 0 || !headers.includes(fields[0])) {
      throw new Error('Header CSV tidak sesuai. Gunakan template untuk jenis data yang dipilih.');
    }
    if (rows.some((cells) => cells.length > headers.length)) {
      throw new Error('Ada baris dengan lebih banyak kolom daripada header CSV.');
    }
    records = rows.map((cells) => Object.fromEntries(headers.map((key, index) => [key, cells[index]])));
  } else {
    const value: unknown = JSON.parse(text);
    if (!Array.isArray(value) || value.some((row) =>
      !row || typeof row !== 'object' || Array.isArray(row)
      || Object.keys(row).some((key) => !fields.includes(key))
    )) {
      throw new Error('Struktur JSON tidak sesuai. Gunakan template untuk jenis data yang dipilih.');
    }
    records = value;
  }
  if (!records.length) throw new Error('Berkas belum berisi baris data.');
  if (records.length > MAX_BULK_ROWS) throw new Error(`Maksimal ${MAX_BULK_ROWS} baris per berkas.`);
  return records.map((record, index) => {
    const values = Object.fromEntries(fields.map((key) => {
      const value = record[key];
      const isLabNumber = type === 'lab' && key in TEMPLATE_ROWS.lab
        && !['name', 'building', 'roomCode'].includes(key);
      return [key, typeof value === 'string' || (isLabNumber && typeof value === 'number') ? String(value) : ''];
    }));
    return newBulkRow(type, index + 1, values);
  });
}

function bulkLabKey(lab: { courseId: string; roomCode: string }) {
  return 'import-' + [lab.courseId, lab.roomCode]
    .map((value) => encodeURIComponent(value.trim().toLowerCase()).replace(/~/g, '%7E')).join('~');
}

export function validateBulkRow(type: BulkInsertType, row: BulkRow, target: BulkTarget):
  { record: BulkRecord } | { error: string } {
  if (row.missingFields.length) return { error: 'Isi semua kolom wajib.' };

  if (type === 'lab') {
    const courseId = target.courseId.trim();
    const courseName = target.courseName.trim();
    if (!courseId || !courseName) {
      return { error: 'Isi kode dan nama mata kuliah terlebih dahulu.' };
    }
    const result = validateLabDraft({
      name: row.data.name, building: row.data.building, floor: row.data.floor,
      roomCode: row.data.roomCode, capacity: row.data.capacity,
      latitude: row.data.latitude, longitude: row.data.longitude,
      radiusMeters: row.data.radiusMeters, defaultFineAmount: row.data.defaultFineAmount,
      defaultGracePeriodMinutes: row.data.defaultGracePeriodMinutes,
      courseId, courseName,
    });
    if ('error' in result) return result;
    let id: string;
    try {
      id = bulkLabKey({ courseId, roomCode: result.data.roomCode });
    } catch {
      return { error: 'Kode ruang atau kode mata kuliah mengandung karakter yang tidak valid.' };
    }
    if (id.length > 1500) return { error: 'Kode ruang dan mata kuliah terlalu panjang.' };
    return { record: { kind: type, id, data: result.data } };
  }

  if (!target.labId) return { error: 'Pilih laboratorium aktif terlebih dahulu.' };
  const identifier = row.data[type === 'student' ? 'nim' : 'assistantCode'].trim();
  const displayName = row.data.displayName.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{2,39}$/.test(identifier)) {
    return { error: 'NIM atau kode Asisten Praktikum harus 3–40 karakter dan tidak boleh mengandung spasi.' };
  }
  if (displayName.length < 2 || displayName.length > 100) {
    return { error: 'Nama harus 2–100 karakter.' };
  }
  const id = buildLabMemberDocId(target.labId, type, identifier);
  return { record: { kind: type, id, identifier, displayName, labId: target.labId } };
}

export function buildLabMemberDocId(labId: string, role: 'student' | 'asprak', identifier: string): string {
  const safeLab = labId.trim();
  const normIdentifier = identifier.trim().toLowerCase().replace(/\//g, '~');
  return `${safeLab}_${role}_${normIdentifier}`;
}
