import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  DEFAULT_GEMINI_MODEL,
  fallbackAnalysis,
  parseCompletedAnalysis,
  readCompletedAnalysis,
  resolveGeminiClientConfig,
} from '../../../../functions/src/leave-analysis.ts';
import { MANUAL_LEAVE_ANALYSIS, parseLeaveAnalysis } from '../ai-analysis.ts';

test('initial manual review data matches the server fallback and remains readable by the client', () => {
  assert.deepEqual(MANUAL_LEAVE_ANALYSIS, fallbackAnalysis);
  assert.deepEqual(parseLeaveAnalysis(fallbackAnalysis), MANUAL_LEAVE_ANALYSIS);
  assert.equal(readCompletedAnalysis(fallbackAnalysis), null);
});

test('structured analysis round trips and rejects invalid model output', () => {
  const valid = {
    sentiment: 'akademik',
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
    { sentiment: 'urgent_medical' }, { sentiment: 'weak_reason' }, { sentiment: 'unknown' },
    { recommendation: 'approve_automatically' },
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

test('resolveGeminiClientConfig picks balanced Gemini 3 Flash model and respects overrides', () => {
  const studio = resolveGeminiClientConfig('  AQ.Ab8RN6ExampleKey  ');
  assert.equal(studio.isVertexExpress, false);
  assert.equal(studio.model, DEFAULT_GEMINI_MODEL);
  assert.equal(DEFAULT_GEMINI_MODEL, 'gemini-3.5-flash-lite');
  assert.deepEqual(studio.clientOptions, { apiKey: 'AQ.Ab8RN6ExampleKey' });

  const vertex = resolveGeminiClientConfig('AQ.Ab8RN6ExampleKey', undefined, 'true');
  assert.equal(vertex.isVertexExpress, true);
  assert.equal(vertex.model, DEFAULT_GEMINI_MODEL);
  assert.deepEqual(vertex.clientOptions, { vertexai: true, apiKey: 'AQ.Ab8RN6ExampleKey' });

  const overridden = resolveGeminiClientConfig('AIzaSyExampleKey123', ' gemini-2.5-flash ');
  assert.equal(overridden.isVertexExpress, false);
  assert.equal(overridden.model, 'gemini-2.5-flash');
  assert.deepEqual(overridden.clientOptions, { apiKey: 'AIzaSyExampleKey123' });
});
