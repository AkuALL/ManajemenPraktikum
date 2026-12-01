import assert from 'node:assert/strict';
import test from 'node:test';

import {
  checkCurrentAssignment, legacyAslabMember, readLabMember, transferError,
} from '../lab-members.ts';

test('student and Asprak records from Bulk Insert can be moved to a different active lab', () => {
  for (const role of ['student', 'asprak']) {
    const member = readLabMember(`${role}_001`, {
      labId: 'lab-awal', role, identifier: '001', displayName: 'Anggota Lab',
    });
    assert.equal(member.identifier, '001');
    assert.equal(transferError(member, { id: 'lab-aktif', isActive: true }), null);
    assert.match(transferError(member, { id: 'lab-awal', isActive: true }), /berbeda/);
    assert.match(transferError(member, { id: 'lab-tutup', isActive: false }), /harus aktif/);
    assert.match(transferError(member, undefined), /tidak ditemukan/);
  }
});

test('the existing manager and their transferred assignment share a stable identity', () => {
  const member = legacyAslabMember({ id: 'lab-awal', managedBy: 'aslab-uid' });
  const moved = readLabMember(member.id, { ...member, labId: 'lab-baru' });
  assert.equal(moved.id, 'aslab_lab-awal');
  assert.equal(moved.userId, 'aslab-uid');
  assert.equal(moved.labId, 'lab-baru');
  assert.equal(moved.initialLabId, 'lab-awal');
  const anotherAssignment = legacyAslabMember({ id: 'lab-lain', managedBy: 'aslab-uid' });
  assert.notEqual(anotherAssignment.id, moved.id);
  assert.equal(readLabMember('aslab_lain', member), null);
  assert.equal(legacyAslabMember({ id: 'lab-awal' }), null);
});

test('unassigned members can be placed in an active lab and cannot replace a prior placement', () => {
  const member = readLabMember('student_001', {
    labId: null, role: 'student', identifier: '001', displayName: 'Anggota Lab',
  });
  assert.equal(member.labId, null);
  assert.equal(transferError(member, { id: 'lab-aktif', isActive: true }), null);
  assert.throws(() => checkCurrentAssignment(member, { ...member, labId: 'lab-lain' }), /sudah berubah/);
});

test('a transfer based on stale data is rejected when an assignment already changed', () => {
  const member = legacyAslabMember({ id: 'lab-awal', managedBy: 'aslab-uid' });
  assert.doesNotThrow(() => checkCurrentAssignment(member, { ...member }));
  assert.throws(() => checkCurrentAssignment(member, { ...member, labId: 'lab-lain' }), /sudah berubah/);
  assert.throws(() => checkCurrentAssignment(member, null), /sudah berubah/);
});
