import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '../aslab/lab-form') return nextResolve('../aslab/lab-form.ts', context);
    if (specifier === '@/features/labs/fsm-undip-labs') {
      return nextResolve('../labs/fsm-undip-labs.ts', context);
    }
    if (specifier === '@/features/fines/grace-period') {
      return nextResolve('../fines/grace-period.ts', context);
    }
    return nextResolve(specifier, context);
  },
});
const { getTemplate, MAX_BULK_ROWS, newBulkRow, parseBulkFile, validateBulkRow } =
  await import('../bulk-data.ts');
hooks.deregister();

const target = { labId: 'lab-1', courseId: 'PPK', courseName: 'Pemrograman' };

test('each CSV and JSON template imports into the matching workflow', () => {
  for (const kind of ['lab', 'student', 'asprak']) {
    for (const format of ['csv', 'json']) {
      const [row] = parseBulkFile(kind, format, getTemplate(kind, format).content);
      assert.equal(row.reviewStatus, 'pending');
      assert.equal(validateBulkRow(kind, row, target).record.kind, kind);
    }
  }
  assert.throws(() => parseBulkFile('asprak', 'csv', getTemplate('student', 'csv').content), /Header CSV/);
  assert.throws(() => parseBulkFile('student', 'json', getTemplate('lab', 'json').content), /Struktur JSON/);
});

test('CSV handles BOM, semicolons, quotes, newlines, and empty required cells', () => {
  const csv = ['\uFEFFnim;displayName', '001/02;"Maya, ""Alias""', 'Putri"', '002/03;'].join('\r\n');
  const rows = parseBulkFile('student', 'csv', csv);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].data.nim, '001/02');
  assert.match(rows[0].data.displayName, /Maya,.*Alias/);
  assert.deepEqual(rows[1].missingFields, ['displayName']);
  const repaired = newBulkRow('student', 2, { ...rows[1].data, displayName: 'Rani Putri' });
  assert.equal(validateBulkRow('student', repaired, target).record.id, 'lab-1_student_002~03');
});

test('identifiers stay textual and assignment requires a target lab', () => {
  const [row] = parseBulkFile('student', 'json', '[{"nim":1234,"displayName":"Maya"}]');
  assert.deepEqual(row.missingFields, ['nim']);
  const data = newBulkRow('asprak', 1, { assistantCode: 'Aspr-01', displayName: 'Maya' });
  assert.match(validateBulkRow('asprak', data, { ...target, labId: '' }).error, /Pilih laboratorium/);
  assert.equal(validateBulkRow('asprak', data, target).record.id, 'lab-1_asprak_aspr-01');
  assert.equal(validateBulkRow('asprak', data, { ...target, labId: 'other' }).record.id, 'other_asprak_aspr-01');
});

test('lab keys are stable by course and room, and invalid rows cannot be saved', () => {
  const [row] = parseBulkFile('lab', 'json', getTemplate('lab', 'json').content);
  const { record } = validateBulkRow('lab', row, target);
  assert.equal(record.id, 'import-ppk~lab-a');
  assert.equal(record.data.defaultFineAmount, 1000);
  const bad = newBulkRow('lab', 1, { ...row.data, radiusMeters: '501' });
  assert.match(validateBulkRow('lab', bad, target).error, /Radius/);
  assert.throws(() => parseBulkFile('student', 'csv', 'nim,displayName\n001,"Unclosed'), /belum ditutup/);
  assert.throws(() => parseBulkFile('student', 'json', JSON.stringify(
    Array.from({ length: MAX_BULK_ROWS + 1 }, () => ({ nim: '123', displayName: 'Maya' })),
  )), /Maksimal/);
});
