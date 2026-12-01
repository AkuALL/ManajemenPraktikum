import assert from 'node:assert/strict';
import test from 'node:test';

import { resolveClassLabId } from '../class-lab.ts';

const labs = [
  { id: 'lab-informatika-a', name: 'Lab Informatika A' },
  { id: 'lab-informatika-b', name: 'Lab Informatika B' },
];

test('a seeded class resolves its lab by name until an explicit assignment is saved', () => {
  assert.equal(resolveClassLabId({ lab: 'Lab Informatika B' }, labs), 'lab-informatika-b');
  assert.equal(resolveClassLabId({ lab: 'Lab Informatika B', labId: 'lab-informatika-a' }, labs), 'lab-informatika-a');
});

test('an inactive explicit assignment or ambiguous legacy name requires another choice', () => {
  assert.equal(resolveClassLabId({ lab: 'Lab Informatika B', labId: 'inactive' }, labs), undefined);
  assert.equal(resolveClassLabId({ lab: 'Lab Informatika B' }, [
    ...labs, { id: 'another-lab', name: 'Lab Informatika B' },
  ]), undefined);
});
