import assert from 'node:assert/strict';
import test from 'node:test';

import { aslabClassId, hasClassName } from '../class-creation.ts';

const classes = [
  { courseName: 'Dasar Pemrograman', className: 'A1' },
  { courseName: 'Dasar Pemrograman', className: 'A2' },
  { courseName: 'Sistem Operasi', className: 'A3' },
];

test('an existing class name blocks creation only within the same course', () => {
  assert.equal(hasClassName(classes, 'Dasar Pemrograman', ' a1 '), true);
  assert.equal(hasClassName(classes, 'dasar  pemrograman', 'A2'), true);
  assert.equal(hasClassName(classes, 'Dasar Pemrograman', 'A3'), false);
});

test('simultaneous Aslab requests use the same document for equivalent labels', () => {
  assert.equal(aslabClassId('Dasar Pemrograman', 'A3'), aslabClassId('dasar  pemrograman', ' a3 '));
  assert.notEqual(aslabClassId('Dasar Pemrograman', 'A3'), aslabClassId('Sistem Operasi', 'A3'));
  assert.notEqual(aslabClassId('Data/Struktur', 'A~3'), aslabClassId('Data%2FStruktur', 'A~3'));
  assert.equal(aslabClassId('Data/Struktur', 'A~3').includes('/'), false);
});
