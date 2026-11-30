import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';

import { buildLeaveRequestDocId } from '../../../types/contracts.ts';
import {
  inferAttachmentMimeType,
  isAllowedAttachmentMimeType,
  MAX_ATTACHMENT_SIZE_BYTES,
  parseLeaveAttachment,
  resolveLeaveAttachment,
  sanitizeAttachmentFileName,
} from '../attachment-store.ts';
import {
  aiStatusLabel,
  isLeaveEligibleStatus,
  sortLeaveRequests,
  validateLeaveReason,
} from '../port.ts';
import {
  formatLeaveSentiment,
  needsLeaveSentimentAnalysis,
  parseLeaveSentiment,
  tryAnalyzeLeaveWithEdom,
} from '../sentiment.ts';

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === './ai-analysis' ? './ai-analysis.ts' : specifier, context);
  },
});
const { parseGeminiClassificationPayload } = await import('../classify-leave-reason.ts');
hooks.deregister();

test('leave request uses deterministic {sessionId}_{studentId} IDs and validates reasons', () => {
  assert.equal(buildLeaveRequestDocId('sesi-01', 'student-01'), 'sesi-01_student-01');
  assert.equal(validateLeaveReason('izin'), 'Alasan izin minimal 5 karakter.');
  assert.equal(validateLeaveReason('x'.repeat(1001)), 'Alasan izin maksimal 1000 karakter.');
  assert.equal(validateLeaveReason('Sakit demam.'), null);
});

test('only scheduled and open sessions are eligible for leave requests', () => {
  assert.equal(isLeaveEligibleStatus('scheduled'), true);
  assert.equal(isLeaveEligibleStatus('open'), true);
  assert.equal(isLeaveEligibleStatus('closed'), false);
});

test('leave requests sort newest first and AI labels remain informational', () => {
  const entries = [
    { id: 'old', createdAtMs: 100, sessionId: 's1', classId: 'c1', studentId: 'u1', reason: 'Sakit', status: 'pending', aiStatus: 'pending', aiClassifiedAtMs: null, reviewedAtMs: null, updatedAtMs: 100 },
    { id: 'new', createdAtMs: 200, sessionId: 's2', classId: 'c1', studentId: 'u1', reason: 'Keluarga', status: 'pending', aiStatus: 'success', aiClassifiedAtMs: 200, reviewedAtMs: null, updatedAtMs: 200 },
  ];
  assert.deepEqual(sortLeaveRequests(entries).map((entry) => entry.id), ['new', 'old']);
  assert.equal(aiStatusLabel('success'), 'Klasifikasi AI tersedia');
});

test('unrecognized leave sentiment stays distinct from neutral and legacy categories', () => {
  assert.equal(formatLeaveSentiment(parseLeaveSentiment({ model: 'edom-v1', label: 'netral' })), 'Netral');
  assert.equal(formatLeaveSentiment(parseLeaveSentiment({ model: 'edom-v1', label: null })), 'Tidak dapat ditentukan');
  assert.equal(formatLeaveSentiment(parseLeaveSentiment({ model: 'edom-v1', label: 'sakit' })), 'Belum dianalisis');
  assert.equal(parseLeaveSentiment({ model: 'unknown-model', label: 'netral' }), undefined);
});

test('EDOM returns a valid label within its budget and stops at one second', (t) => {
  const originalRequire = Object.getOwnPropertyDescriptor(globalThis, 'require');
  Object.defineProperty(globalThis, 'require', {
    configurable: true,
    value: createRequire(new URL('../sentiment.ts', import.meta.url)),
  });
  t.after(() => {
    if (originalRequire) Object.defineProperty(globalThis, 'require', originalRequire);
    else delete globalThis.require;
  });

  let reads = 0;
  let timeAtCheck = 999;
  t.mock.method(performance, 'now', () => ++reads < 5 ? 0 : timeAtCheck);

  const reason = 'Saya izin karena sakit demam.';
  assert.deepEqual(tryAnalyzeLeaveWithEdom(reason), { model: 'edom-v1', label: 'negatif' });

  reads = 0;
  timeAtCheck = 1_000;
  assert.equal(tryAnalyzeLeaveWithEdom(reason), undefined);
  assert.equal(reads, 5);

  reads = 0;
  timeAtCheck = 999;
  assert.equal(tryAnalyzeLeaveWithEdom('qzxqz qwzxq'), undefined);
});

test('Gemini analysis is needed for missing or unresolved EDOM results', () => {
  assert.equal(needsLeaveSentimentAnalysis(undefined), true);
  assert.equal(needsLeaveSentimentAnalysis(parseLeaveSentiment({ model: 'edom-v1', label: null })), true);
  assert.equal(needsLeaveSentimentAnalysis(parseLeaveSentiment({ model: 'edom-v1', label: 'netral' })), false);
  const gemini = parseLeaveSentiment({ model: 'gemini', label: 'negatif' });
  assert.deepEqual(gemini, { model: 'gemini', label: 'negatif' });
  assert.equal(formatLeaveSentiment(gemini), 'Negatif');
  const geminiUndetermined = parseLeaveSentiment({ model: 'gemini', label: null });
  assert.equal(needsLeaveSentimentAnalysis(geminiUndetermined), false);
  assert.equal(formatLeaveSentiment(geminiUndetermined), 'Tidak dapat ditentukan');
});

test('leave rules restrict decisions to class assistants and limit student updates to AI classification', () => {
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  const leaveMatch = rules.slice(rules.indexOf('match /leaveRequests/{leaveId}'), rules.indexOf('match /{document=**}'));
  const failureHelper = rules.slice(rules.indexOf('function validLeaveClassificationFailure()'), rules.indexOf('match /users/{userId}'));
  const updateStart = leaveMatch.indexOf('allow update:');
  const updateEnd = leaveMatch.indexOf('allow delete:', updateStart);
  assert.notEqual(updateStart, -1);
  assert.notEqual(updateEnd, -1);
  const updateRule = leaveMatch.slice(updateStart, updateEnd);

  assert.match(leaveMatch, /allow create:\s*if hasRole\('student'\) && validLeaveCreate\(leaveId\);/);
  assert.match(
    updateRule,
    /isClassAssistant\(resource\.data\.classId\)[\s\S]*validLeaveDecision\(\)[\s\S]*validLeaveClassificationFailure\(\)[\s\S]*validLeaveClassificationSuccess\(\)/,
  );
  assert.match(
    updateRule,
    /hasRole\('student'\)[\s\S]*request\.auth\.uid == resource\.data\.studentId[\s\S]*validLeaveClassificationFailure\(\)[\s\S]*validLeaveClassificationSuccess\(\)/,
  );
  assert.doesNotMatch(
    updateRule,
    /request\.auth\.uid == resource\.data\.studentId[\s\S]*validLeaveDecision\(\)/,
  );
  assert.match(failureHelper, /resource\.data\.aiStatus == 'pending'/);
  assert.match(failureHelper, /request\.resource\.data\.aiStatus == 'failed'/);
  assert.match(failureHelper, /function validLeaveClassificationSuccess\(\)/);
  assert.match(failureHelper, /request\.resource\.data\.aiStatus == 'success'/);
  assert.match(failureHelper, /request\.resource\.data\.aiConfidence >= 0/);

  assert.match(rules, /function validLeaveAttachment\(attachment\)/);
  assert.match(rules, /function validLeaveCreate\(leaveId\)[\s\S]*'attachment'/);
  assert.match(rules, /validLeaveAttachment\(request\.resource\.data\.attachment\)/);

  const storageRules = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf8');
  assert.match(storageRules, /match \/leaveAttachments\/\{studentId\}\/\{leaveId\}\/\{fileName\}/);
  assert.match(storageRules, /request\.auth\.uid == studentId/);
  assert.match(storageRules, /request\.resource\.size <= 2 \* 1024 \* 1024/);
});

test('leave attachment validation, MIME inference, and Firestore resolution work across devices', () => {
  assert.equal(inferAttachmentMimeType('surat_dokter.jpg'), 'image/jpeg');
  assert.equal(inferAttachmentMimeType('bukti.PNG', 'application/octet-stream'), 'image/png');
  assert.equal(inferAttachmentMimeType('surat.pdf'), 'application/pdf');
  assert.equal(isAllowedAttachmentMimeType('image/jpeg'), true);
  assert.equal(isAllowedAttachmentMimeType('application/pdf'), true);
  assert.equal(isAllowedAttachmentMimeType('application/zip'), false);
  assert.equal(sanitizeAttachmentFileName('foto surat/izin?.jpg'), 'foto_surat_izin_.jpg');

  const valid = parseLeaveAttachment({
    name: 'bukti.jpg',
    sizeBytes: 120000,
    mimeType: 'image/jpeg',
    url: 'https://firebasestorage.googleapis.com/v0/b/test/o/bukti.jpg',
    storagePath: 'leaveAttachments/u1/s1_u1/bukti.jpg',
  });
  assert.deepEqual(valid, {
    name: 'bukti.jpg',
    sizeBytes: 120000,
    mimeType: 'image/jpeg',
    url: 'https://firebasestorage.googleapis.com/v0/b/test/o/bukti.jpg',
    storagePath: 'leaveAttachments/u1/s1_u1/bukti.jpg',
  });

  const dataUrlAttachment = parseLeaveAttachment({
    name: 'surat.png',
    sizeBytes: 4096,
    mimeType: 'image/png',
    url: 'data:image/png;base64,iVBORw0KGgo=',
  });
  assert.ok(dataUrlAttachment);

  assert.equal(
    parseLeaveAttachment({
      name: 'oversized.jpg',
      sizeBytes: MAX_ATTACHMENT_SIZE_BYTES + 1,
      mimeType: 'image/jpeg',
      url: 'https://example.com/a.jpg',
    }),
    undefined,
  );
  assert.equal(
    parseLeaveAttachment({
      name: 'bad.exe',
      sizeBytes: 100,
      mimeType: 'application/x-msdownload',
      url: 'https://example.com/bad.exe',
    }),
    undefined,
  );

  const resolved = resolveLeaveAttachment({
    id: 's1_u1',
    sessionId: 's1',
    studentId: 'u1',
    attachment: valid,
  });
  assert.equal(resolved?.uri, valid?.url);
  assert.equal(resolved?.name, 'bukti.jpg');
});

test('parseGeminiClassificationPayload validates category, clamps confidence, and rejects bad JSON', () => {
  assert.deepEqual(
    parseGeminiClassificationPayload('{"category":"sakit","confidence":0.95}'),
    { category: 'sakit', confidence: 0.95 },
  );
  assert.deepEqual(
    parseGeminiClassificationPayload('{"category":"akademik","confidence":1.4}'),
    { category: 'akademik', confidence: 1 },
  );
  assert.equal(parseGeminiClassificationPayload('{"category":"invalid","confidence":0.5}'), null);
  assert.equal(parseGeminiClassificationPayload('not-json'), null);
});

test('classifyLeaveReason runs strictly through Cloud Function without client-side Gemini API key', () => {
  const serviceSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/features/leave/classify-leave-reason.ts'),
    'utf8',
  );
  assert.doesNotMatch(serviceSource, /EXPO_PUBLIC_AI_API_KEY/);
  assert.doesNotMatch(serviceSource, /generativelanguage\.googleapis\.com/);
});
