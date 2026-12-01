import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildMidtransOrderId,
  computeMidtransSignature,
  formatMidtransItemId,
  getMidtransEndpoints,
  mapMidtransStatus,
  truncateMidtransItemName,
  verifyMidtransSignature,
} from '../../../../functions/src/midtrans-helpers.ts';

test('buildMidtransOrderId generates <= 50 char unique order ids and truncateMidtransItemName caps at 50', () => {
  const orderId = buildMidtransOrderId(1732535000000, 'ab12cd');
  assert.equal(orderId, 'FINE-1732535000000-AB12CD');
  assert.ok(orderId.length <= 50);

  const longTitle = 'Denda: Praktikum Pemrograman Komputer Modul Integrasi Midtrans Panjang Sekali';
  const truncated = truncateMidtransItemName(longTitle);
  assert.ok(truncated.length <= 50);
  assert.ok(truncated.endsWith('...'));
});

test('formatMidtransItemId preserves <= 50 char IDs and deterministically compacts longer IDs', () => {
  const shortId = 'fine_short_123';
  assert.equal(formatMidtransItemId(shortId), shortId);

  const realFineId = 'fine_sz0aOuapiYO7p3gGmjg3_iwjgc90EgtfQxCjEGASp9YiT1a42';
  assert.equal(realFineId.length, 54);
  const formatted = formatMidtransItemId(realFineId);
  assert.ok(formatted.length <= 50);
  assert.equal(formatted, formatMidtransItemId(realFineId));

  const samePrefixA = 'fine_sz0aOuapiYO7p3gGmjg3_iwjgc90EgtfQxCjEGASp9AAAAA';
  const samePrefixB = 'fine_sz0aOuapiYO7p3gGmjg3_iwjgc90EgtfQxCjEGASp9BBBBB';
  assert.notEqual(formatMidtransItemId(samePrefixA), formatMidtransItemId(samePrefixB));
  assert.ok(formatMidtransItemId(samePrefixA).length <= 50);
  assert.ok(formatMidtransItemId(samePrefixB).length <= 50);
});

test('verifyMidtransSignature validates SHA-512 webhook signature and rejects tampered payloads', () => {
  const serverKey = 'SB-Mid-server-TEST_KEY_123';
  const orderId = 'FINE-1732535000000-AB12CD';
  const statusCode = '200';
  const grossAmount = '10000.00';

  const validSig = computeMidtransSignature({
    orderId,
    statusCode,
    grossAmount,
    serverKey,
  });

  assert.equal(
    verifyMidtransSignature({
      orderId,
      statusCode,
      grossAmount,
      signatureKey: validSig,
      candidateKeys: [serverKey],
    }),
    true,
  );

  // Tampered grossAmount must fail
  assert.equal(
    verifyMidtransSignature({
      orderId,
      statusCode,
      grossAmount: '5000.00',
      signatureKey: validSig,
      candidateKeys: [serverKey],
    }),
    false,
  );

  // Malformed signature must fail
  assert.equal(
    verifyMidtransSignature({
      orderId,
      statusCode,
      grossAmount,
      signatureKey: 'invalid-sig',
      candidateKeys: [serverKey],
    }),
    false,
  );
});

test('mapMidtransStatus maps settlement, capture, pending, and failure statuses accurately', () => {
  assert.deepEqual(mapMidtransStatus('settlement'), {
    transactionStatus: 'success',
    fineStatus: 'paid',
  });
  assert.deepEqual(mapMidtransStatus('capture', 'accept'), {
    transactionStatus: 'success',
    fineStatus: 'paid',
  });
  assert.deepEqual(mapMidtransStatus('capture', 'challenge'), {
    transactionStatus: 'pending',
    fineStatus: 'pending',
  });
  assert.deepEqual(mapMidtransStatus('pending'), {
    transactionStatus: 'pending',
    fineStatus: 'pending',
  });
  assert.deepEqual(mapMidtransStatus('expire'), {
    transactionStatus: 'failed',
    fineStatus: 'failed',
  });
  assert.deepEqual(mapMidtransStatus('deny'), {
    transactionStatus: 'failed',
    fineStatus: 'failed',
  });
  assert.deepEqual(mapMidtransStatus('cancel'), {
    transactionStatus: 'failed',
    fineStatus: 'failed',
  });
});

test('getMidtransEndpoints switches cleanly between sandbox and production', () => {
  const sandbox = getMidtransEndpoints(false);
  assert.match(sandbox.snapCreateUrl, /app\.sandbox\.midtrans\.com/);
  assert.match(sandbox.coreStatusBaseUrl, /api\.sandbox\.midtrans\.com/);

  const prod = getMidtransEndpoints(true);
  assert.match(prod.snapCreateUrl, /app\.midtrans\.com/);
  assert.match(prod.coreStatusBaseUrl, /api\.midtrans\.com/);
});
