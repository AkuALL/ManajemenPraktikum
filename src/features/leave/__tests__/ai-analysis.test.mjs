import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { fallbackAnalysis, parseCompletedAnalysis, readCompletedAnalysis } from '../../../../functions/src/leave-analysis.ts';
import { MANUAL_LEAVE_ANALYSIS, parseLeaveAnalysis } from '../ai-analysis.ts';

test('initial manual review data matches the server fallback and remains readable by the client', () => {
  assert.deepEqual(MANUAL_LEAVE_ANALYSIS, fallbackAnalysis);
  assert.deepEqual(parseLeaveAnalysis(fallbackAnalysis), MANUAL_LEAVE_ANALYSIS);
  assert.equal(readCompletedAnalysis(fallbackAnalysis), null);
});

test('structured analysis round trips and rejects invalid model output', () => {
  const valid = {
    sentiment: 'academic',
    confidenceScore: 0.8,
    summary: '  Mengikuti kegiatan akademik.  ',
    recommendation: 'needs_verification',
  };
  const completed = parseCompletedAnalysis(valid);
  assert.equal(completed?.status, 'completed');
  assert.equal(completed?.summary, 'Mengikuti kegiatan akademik.');
  assert.deepEqual(parseLeaveAnalysis(completed), completed);
  assert.deepEqual(readCompletedAnalysis(completed), completed);
  for (const changed of [
    { confidenceScore: NaN }, { confidenceScore: 1.01 }, { summary: ' ' },
    { sentiment: 'unknown' }, { recommendation: 'approve_automatically' },
  ]) {
    assert.equal(parseCompletedAnalysis({ ...valid, ...changed }), null);
  }
});

test('rules bind an excused write and a leave approval to the same transaction', () => {
  const rules = readFileSync('firestore.rules', 'utf8');
  const approval = rules.slice(rules.indexOf('function hasExcusedAttendanceAfterDecision()'),
    rules.indexOf('function canReadMissingAttendanceForReview('));
  const excused = rules.slice(rules.indexOf('function validExcusedAttendance(attendanceId)'),
    rules.indexOf('function validLeaveSentimentUpdate()'));
  assert.match(approval, /getAfter\(attendancePath\(id\)\)/);
  assert.match(approval, /entry\.attendanceStatus == 'excused'/);
  assert.match(excused, /getAfter\(leavePath\(attendanceId\)\)/);
  assert.match(excused, /get\(leavePath\(attendanceId\)\)\.data\.status == 'pending'/);
  assert.match(excused, /leave\.reviewedAt == request\.time/);
  assert.match(excused, /entry\.attendedAt == null/);
  assert.match(excused, /hasOnly\(\['attendanceStatus', 'leaveRequestId', 'excusedAt', 'excusedBy'\]\)/);
});
