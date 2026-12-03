import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

import { groupClasses } from '../student-class-filters.ts';
import { validateWeeklySchedule, weeklySessionTimes } from '../weekly-schedule.ts';

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '../aslab/lab-form') return nextResolve('../aslab/lab-form.ts', context);
    if (specifier === '../practicum/validation') return nextResolve('../practicum/validation.ts', context);
    if (specifier === './class-creation') return nextResolve('./class-creation.ts', context);
    if (specifier === './weekly-schedule') return nextResolve('./weekly-schedule.ts', context);
    if (specifier.startsWith('@/features/')) {
      return nextResolve(specifier.replace('@/features/', '../') + '.ts', context);
    }
    if (specifier === '@/features/fines/grace-period') {
      return nextResolve('../fines/grace-period.ts', context);
    }
    return nextResolve(specifier, context);
  },
});
const { assertCsvFileName, getTemplate, MAX_BULK_ROWS, newBulkRow, parseBulkFile, validateBulkRow } =
  await import('../bulk-data.ts');
hooks.deregister();

const classes = [
  { id: 'daspro-a1', courseName: 'Dasar Pemrograman', className: 'A1' },
  { id: 'basis-data-c1', courseName: 'Basis Data', className: 'C1' },
  { id: 'struktur-data-a1', courseName: 'Struktur Data', className: 'A1' },
];
const labs = [
  { id: 'lab-informatika-b', roomCode: 'E202', isActive: true },
  { id: 'lab-nonaktif', roomCode: 'E203', isActive: false },
];

test('student CSV template includes a valid example row', () => {
  const template = getTemplate('student');
  assert.equal(template.name, 'template-praktikan.csv');
  assert.equal(template.mimeType, 'text/csv');
  const [row] = parseBulkFile('student', template.content);
  assert.equal(row.reviewStatus, 'pending');
  assert.equal(validateBulkRow('student', row).record.kind, 'student');
  assert.throws(() => parseBulkFile('asprak', template.content), /Header CSV/);
});

test('Laboratorium template defaults to 12 sessions and imports a schedule into an active room', () => {
  const template = getTemplate('lab');
  assert.equal(template.name, 'template-lab.csv');
  assert.equal(template.mimeType, 'text/csv');
  const header = '\uFEFFMatakuliah,Kelas Praktikum,ID ruang,Periode Sesi,Jumlah Sesi\r\n';
  assert.equal(
    template.content,
    header + '"Dasar Pemrograman","A3","E202","2026-12-07 08:00-10:00","12"\r\n',
  );
  assert.throws(() => parseBulkFile('lab', header + ',,,,12\r\n'), /belum berisi baris data/);
  const [byCode] = parseBulkFile('lab', header + 'dasar pemrograman,A3,e202,2099-01-05 13:00-15:00,');
  assert.deepEqual(validateBulkRow('lab', byCode, classes, labs).record, {
    kind: 'class', id: 'aslab-dasar pemrograman~a3',
    courseName: 'Dasar Pemrograman', className: 'A3', labId: 'lab-informatika-b',
    schedule: { startsAt: '2099-01-05T06:00:00.000Z', endsAt: '2099-01-05T08:00:00.000Z', count: 12 },
  });

  const [byId] = parseBulkFile('lab', 'Mata Kuliah;Kelas Praktikum;ID Ruang\nBasis Data;A1;lab-informatika-b');
  assert.equal(validateBulkRow('lab', byId, classes, labs).record.labId, 'lab-informatika-b');
});

test('period validation and weekly dates preserve Jakarta start time, duration and chosen count', () => {
  const now = Date.parse('2026-12-01T00:00:00Z');
  const period = '2026-12-28 13:00–15:00';
  const { schedule } = validateWeeklySchedule(period, '', now);
  const times = weeklySessionTimes(schedule);
  assert.equal(times.length, 12);
  assert.deepEqual(times[1], { startsAt: '2027-01-04T06:00:00.000Z', endsAt: '2027-01-04T08:00:00.000Z' });
  assert.equal(times.at(-1).startsAt, '2027-03-15T06:00:00.000Z');
  assert.equal(validateWeeklySchedule(period, '1', now).schedule.count, 1);
  assert.match(validateWeeklySchedule(period, '0', now).error, /Jumlah Sesi/);
  assert.match(validateWeeklySchedule(period, '25', now).error, /Jumlah Sesi/);
  assert.match(validateWeeklySchedule('2027-02-30 13:00-15:00', '12', now).error, /Tanggal/);
  assert.match(validateWeeklySchedule('2026-12-26 13:00-15:00', '12', now).error, /Senin sampai Jumat/);
  assert.match(validateWeeklySchedule('2026-12-28 15:00-13:00', '12', now).error, /Jam selesai/);
  assert.match(validateWeeklySchedule('2026-11-30 13:00-15:00', '12', now).error, /sudah lewat/);
});

test('Laboratorium class imports flag duplicates and invalid courses or rooms', () => {
  const csv = 'Matakuliah,Kelas Praktikum,ID ruang\r\n' + [
    'Dasar Pemrograman,a1,E202', 'Matematika,A3,E202', 'Dasar Pemrograman,A3,E203', 'Dasar Pemrograman,A4,',
  ].join('\r\n');
  const [duplicate, unknownCourse, inactive, missing] = parseBulkFile('lab', csv);
  assert.match(validateBulkRow('lab', duplicate, classes, labs).error, /sudah ada/);
  assert.match(validateBulkRow('lab', unknownCourse, classes, labs).error, /Mata kuliah tidak ditemukan/);
  assert.match(validateBulkRow('lab', inactive, classes, labs).error, /laboratorium aktif/);
  assert.deepEqual(missing.missingFields, ['roomId']);
  assert.throws(() => parseBulkFile('lab', 'Matakuliah,Kelas Praktikum\nBasis Data,A1'), /Header CSV/);
  const [ambiguous] = parseBulkFile('lab', 'Matakuliah,Kelas Praktikum,ID ruang\nBasis Data,A1,E202');
  assert.match(validateBulkRow('lab', ambiguous, classes, [...labs, { ...labs[0], id: 'lab-lain' }]).error,
    /lebih dari satu/);
});

test('Asprak template contains only the requested headers and can be filled for import', () => {
  const template = getTemplate('asprak');
  assert.equal(template.name, 'template-asprak.csv');
  assert.equal(template.mimeType, 'text/csv');
  const header = '\uFEFFKelas Praktikum,ID Asprak,Nama\r\n';
  assert.equal(
    template.content,
    header + '"Dasar Pemrograman - A3","24060122120099","Contoh Asisten Praktikum"\r\n',
  );
  assert.throws(() => parseBulkFile('asprak', header), /belum berisi baris data/);
  const [dashSep] = parseBulkFile('asprak', header + 'Dasar Pemrograman - A1,ASPR-01,Maya');
  assert.equal(validateBulkRow('asprak', dashSep, classes).record.classId, 'daspro-a1');
  const [legacySep] = parseBulkFile('asprak', header + 'Dasar Pemrograman · A1,ASPR-04,Budi');
  assert.equal(validateBulkRow('asprak', legacySep, classes).record.classId, 'daspro-a1');

  const [shortCode] = parseBulkFile('asprak', 'kelas praktikum;ID  ASPRAK;nama\nc1;0012;Sari');
  const { record } = validateBulkRow('asprak', shortCode, classes);
  assert.equal(record.identifier, '0012');
  assert.equal(record.classId, 'basis-data-c1');
});

test('Asprak CSV validates missing, unknown, and ambiguous class values', () => {
  const [missing, unknown, ambiguous] = parseBulkFile('asprak',
    'Kelas Praktikum,Id Asprak,Nama\n,ASP-01,Maya\nZ9,ASP-02,Rani\nA1,ASP-03,Sari');
  assert.deepEqual(missing.missingFields, ['classLabel']);
  assert.match(validateBulkRow('asprak', unknown, classes).error, /tidak ditemukan/);
  assert.match(validateBulkRow('asprak', ambiguous, classes).error, /lebih dari satu/);
  const repaired = newBulkRow('asprak', 3, { ...ambiguous.data, classLabel: 'struktur data·a1' });
  assert.equal(validateBulkRow('asprak', repaired, classes).record.classId, 'struktur-data-a1');
  assert.throws(() => parseBulkFile('asprak', 'Id Asprak,assistantCode,Nama\nASP-01,ASP-01,Maya'), /Header CSV/);
});

test('Asprak CSV resolves a shared class code within the selected course', () => {
  const header = '\uFEFFKelas Praktikum,ID Asprak,Nama\r\n';
  const [sharedCode, otherCourse] = parseBulkFile('asprak', header
    + 'A1,ASP-01,Maya\nDasar Pemrograman - A1,ASP-02,Rani');
  const groups = groupClasses(classes);
  assert.equal(validateBulkRow('asprak', sharedCode, groups.get('Struktur Data')).record.classId, 'struktur-data-a1');
  assert.equal(validateBulkRow('asprak', sharedCode, groups.get('Dasar Pemrograman')).record.classId, 'daspro-a1');
  assert.match(validateBulkRow('asprak', otherCourse, groups.get('Struktur Data')).error, /tidak ditemukan/);
  assert.match(validateBulkRow('asprak', sharedCode, classes).error, /lebih dari satu/);
});

test('uploads accept only CSV filenames and reject content disguised as CSV', () => {
  assert.doesNotThrow(() => assertCsvFileName('praktikan.CSV'));
  assert.throws(() => assertCsvFileName('praktikan.json'), /\.csv/);
  assert.throws(() => assertCsvFileName('praktikan.csv.xlsx'), /\.csv/);
  assert.throws(() => parseBulkFile('student', '[{"nim":"1234","displayName":"Maya"}]'), /CSV/);
});

test('CSV handles BOM, semicolons, quotes, newlines, and empty required cells', () => {
  const csv = ['\uFEFFnim;displayName', '001-02;"Maya, ""Alias""', 'Putri"', '002-03;'].join('\r\n');
  const rows = parseBulkFile('student', csv);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].data.nim, '001-02');
  assert.match(rows[0].data.displayName, /Maya,.*Alias/);
  assert.deepEqual(rows[1].missingFields, ['displayName']);
  const repaired = newBulkRow('student', 2, { ...rows[1].data, displayName: 'Rani Putri' });
  assert.equal(validateBulkRow('student', repaired).record.id, 'student_002-03');
});

test('member imports preserve textual identifiers without requiring lab assignment', () => {
  const [row] = parseBulkFile('student', 'nim,displayName\n,Maya');
  assert.deepEqual(row.missingFields, ['nim']);
  const [student] = parseBulkFile('student', 'nim,displayName\n001234,Maya');
  assert.equal(validateBulkRow('student', student).record.identifier, '001234');
  const [invalid] = parseBulkFile('student', 'nim,displayName\n001/23,Maya');
  assert.match(validateBulkRow('student', invalid).error, /garis miring/);
  const [data] = parseBulkFile('asprak', 'assistantCode,displayName\nAspr-01,Maya');
  assert.deepEqual(validateBulkRow('asprak', data).record, {
    kind: 'asprak', id: 'asprak_aspr-01', identifier: 'Aspr-01', displayName: 'Maya',
  });
});

test('older lab imports use room code and coordinates', () => {
  const [row] = parseBulkFile('lab', 'name,roomCode,latitude,longitude\nLab Komputer A,LAB-A,-7.048237,110.440766');
  const { record } = validateBulkRow('lab', row);
  assert.deepEqual(Object.keys(row.data), ['name', 'roomCode', 'latitude', 'longitude']);
  assert.equal(record.id, 'import-lab-a');
  assert.equal(record.data.latitude, -7.048237);
  assert.equal(record.data.longitude, 110.440766);
  assert.equal('courseId' in record.data || 'courseName' in record.data, false);
  const bad = newBulkRow('lab', 1, { ...row.data, latitude: '91' });
  assert.match(validateBulkRow('lab', bad).error, /Latitude/);
});

test('invalid or oversized bulk files are rejected', () => {
  assert.throws(() => parseBulkFile('student', 'nim,displayName\n001,"Unclosed'), /belum ditutup/);
  const rows = ['nim,displayName', ...Array(MAX_BULK_ROWS + 1).fill('123,Maya')];
  assert.throws(() => parseBulkFile('student', rows.join('\n')), /Maksimal/);
});
