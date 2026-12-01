import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildFineDocId,
  buildFineRecordPayload,
  calculateLateFineAmount,
  DEFAULT_FINE_AMOUNT,
  DEFAULT_GRACE_PERIOD_MINUTES,
  evaluateAttendanceLateness,
  parseTimestampToMs,
  shouldWaiveFine,
} from '../grace-period.ts';

test('buildFineDocId produces deterministic id fine_{sessionId}_{studentId}', () => {
  assert.equal(buildFineDocId('sesi-01', 'uid-abc'), 'fine_sesi-01_uid-abc');
  assert.equal(buildFineDocId(' sesi-02 ', ' uid-xyz '), 'fine_sesi-02_uid-xyz');
});

test('parseTimestampToMs supports ms, Date, ISO string, and Firestore Timestamp-like objects', () => {
  const iso = '2026-11-28T08:00:00.000Z';
  const expected = Date.parse(iso);

  assert.equal(parseTimestampToMs(expected), expected);
  assert.equal(parseTimestampToMs(new Date(expected)), expected);
  assert.equal(parseTimestampToMs(iso), expected);
  assert.equal(parseTimestampToMs({ toMillis: () => expected }), expected);
  assert.equal(
    parseTimestampToMs({ seconds: Math.floor(expected / 1000), nanoseconds: 0 }),
    expected,
  );
  assert.equal(parseTimestampToMs(''), null);
  assert.equal(parseTimestampToMs(null), null);
});

test('evaluateAttendanceLateness handles exact grace period boundary and 1ms late', () => {
  const openedAt = '2026-11-28T08:00:00.000Z';
  const openedMs = Date.parse(openedAt);
  const graceMinutes = 15;
  const deadlineMs = openedMs + graceMinutes * 60_000;

  // Before deadline -> on_time
  const earlyResult = evaluateAttendanceLateness({
    attendedAt: openedMs + 5 * 60_000,
    openedAt,
    gracePeriodMinutes: graceMinutes,
  });
  assert.equal(earlyResult.attendanceStatus, 'on_time');
  assert.equal(earlyResult.isLate, false);
  assert.equal(earlyResult.minutesLate, 0);

  // Exactly on deadline -> on_time
  const boundaryResult = evaluateAttendanceLateness({
    attendedAt: deadlineMs,
    openedAt,
    gracePeriodMinutes: graceMinutes,
  });
  assert.equal(boundaryResult.attendanceStatus, 'on_time');
  assert.equal(boundaryResult.isLate, false);
  assert.equal(boundaryResult.minutesLate, 0);

  // 1 ms past deadline -> late (rounded up to 1 minute)
  const oneMsLate = evaluateAttendanceLateness({
    attendedAt: deadlineMs + 1,
    openedAt,
    gracePeriodMinutes: graceMinutes,
  });
  assert.equal(oneMsLate.attendanceStatus, 'late');
  assert.equal(oneMsLate.isLate, true);
  assert.equal(oneMsLate.minutesLate, 1);

  // 6 minutes past deadline -> late (6 minutes)
  const sixMinLate = evaluateAttendanceLateness({
    attendedAt: deadlineMs + 6 * 60_000,
    openedAt,
    gracePeriodMinutes: graceMinutes,
  });
  assert.equal(sixMinLate.attendanceStatus, 'late');
  assert.equal(sixMinLate.isLate, true);
  assert.equal(sixMinLate.minutesLate, 6);
});

test('evaluateAttendanceLateness prioritizes startsAt over openedAt and uses default grace period', () => {
  const startsAt = '2026-11-28T10:00:00.000Z';
  const openedAtLate = '2026-11-28T10:10:00.000Z';
  const startsMs = Date.parse(startsAt);
  const defaultDeadline = startsMs + DEFAULT_GRACE_PERIOD_MINUTES * 60_000;

  assert.equal(DEFAULT_GRACE_PERIOD_MINUTES, 15);
  assert.equal(DEFAULT_FINE_AMOUNT, 1000);
  assert.equal(calculateLateFineAmount(0, 1000), 0);
  assert.equal(calculateLateFineAmount(1, 1000), 1000);
  assert.equal(calculateLateFineAmount(4, 1000), 4000);
  assert.equal(calculateLateFineAmount(3, 1500), 4500);
  assert.equal(calculateLateFineAmount(5, 0), 0);

  const lateResult = evaluateAttendanceLateness({
    attendedAt: defaultDeadline + 2 * 60_000,
    startsAt,
    openedAt: openedAtLate,
  });
  assert.equal(lateResult.attendanceStatus, 'late');
  assert.equal(lateResult.isLate, true);
  assert.equal(lateResult.minutesLate, 2);
});

test('buildFineRecordPayload and shouldWaiveFine enforce idempotent billing and waiver rules', () => {
  const payload = buildFineRecordPayload({
    sessionId: 'sesi-10',
    sessionTitle: 'Modul 04 Basis Data',
    studentId: 'stu-1',
    studentName: 'Budi Santoso',
    studentIdentifier: '24060122120001',
    attendanceId: 'sesi-10_stu-1',
    minutesLate: 4,
    issuedAt: '2026-11-28T08:20:00.000Z',
  });

  assert.equal(payload.id, 'fine_sesi-10_stu-1');
  assert.equal(payload.amount, 4 * DEFAULT_FINE_AMOUNT);
  assert.equal(payload.status, 'unpaid');
  assert.equal(payload.isWaived, false);
  assert.equal(payload.minutesLate, 4);

  assert.equal(shouldWaiveFine('unpaid', 'approved'), true);
  assert.equal(shouldWaiveFine('pending', 'approved'), true);
  assert.equal(shouldWaiveFine('failed', 'approved'), true);
  assert.equal(shouldWaiveFine('paid', 'approved'), false);
  assert.equal(shouldWaiveFine('waived', 'approved'), false);
  assert.equal(shouldWaiveFine('unpaid', 'pending'), false);
  assert.equal(shouldWaiveFine('unpaid', 'rejected'), false);
});
