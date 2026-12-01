import assert from 'node:assert/strict';
import test from 'node:test';

import { filterClassGroups } from '../student-class-filters.ts';

const classes = [
  { id: 'basis-b10', courseName: 'Basis Data', className: 'B10' },
  { id: 'basis-a1', courseName: 'Basis Data', className: 'A1' },
  { id: 'struktur-b1', courseName: 'Struktur Data', className: 'B1' },
  { id: 'basis-b1', courseName: 'Basis Data', className: 'Kelas b1' },
  { id: 'lanjut-b2', courseName: 'Basis Data Lanjut', className: 'B2' },
];
const all = { courseName: '', series: '', query: '' };
const ids = (filters) => filterClassGroups(classes, { ...all, ...filters })
  .flatMap((group) => group.classes.map((cls) => cls.id));

test('initial filters show all practical classes', () => {
  assert.deepEqual(new Set(ids()), new Set(classes.map((cls) => cls.id)));
});

test('course and class series filters combine without showing other courses', () => {
  assert.deepEqual(new Set(ids({ courseName: 'Basis Data' })), new Set(['basis-a1', 'basis-b10', 'basis-b1']));
  assert.deepEqual(new Set(ids({ courseName: 'Basis Data', series: 'B' })), new Set(['basis-b10', 'basis-b1']));
  assert.deepEqual(ids({ courseName: 'Basis Data', series: 'C' }), []);
});

test('search and series filters can also be used independently', () => {
  assert.deepEqual(ids({ query: ' struktur ' }), ['struktur-b1']);
  assert.deepEqual(new Set(ids({ series: 'B' })), new Set(['basis-b10', 'basis-b1', 'struktur-b1', 'lanjut-b2']));
});
