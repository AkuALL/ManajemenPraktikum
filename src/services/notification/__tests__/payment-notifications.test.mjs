import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildFineIssuedNotificationPayload,
  buildPaymentFailedNotificationPayload,
  buildPaymentSuccessNotificationPayload,
} from '../payment-notification-payload.ts';

test('buildFineIssuedNotificationPayload constructs FINE_ISSUED payload targeting /payments/history', () => {
  const payload = buildFineIssuedNotificationPayload({
    studentId: 'stu-01',
    fineId: 'fine_sesi-1_stu-01',
    sessionId: 'sesi-1',
    sessionTitle: 'Modul 04 Basis Data',
    amount: 10000,
    minutesLate: 7,
  });

  assert.equal(payload.type, 'FINE_ISSUED');
  assert.deepEqual(payload.recipientUids, ['stu-01']);
  assert.equal(payload.data.route, '/payments/history');
  assert.equal(payload.data.fineId, 'fine_sesi-1_stu-01');
  assert.equal(payload.data.sessionId, 'sesi-1');
  assert.match(payload.body, /7 menit/);
  assert.match(payload.body, /10\.000/);
});

test('buildPaymentSuccessNotificationPayload and buildPaymentFailedNotificationPayload construct valid payloads', () => {
  const successPayload = buildPaymentSuccessNotificationPayload({
    studentId: 'stu-01',
    fineId: 'fine_sesi-1_stu-01',
    orderId: 'ORD-123',
    sessionTitle: 'Modul 04 Basis Data',
    grossAmount: 10000,
  });

  assert.equal(successPayload.type, 'PAYMENT_SUCCESS');
  assert.equal(successPayload.data.orderId, 'ORD-123');
  assert.equal(successPayload.data.route, '/payments/history');

  const failedPayload = buildPaymentFailedNotificationPayload({
    studentId: 'stu-01',
    fineId: 'fine_sesi-1_stu-01',
    orderId: 'ORD-124',
    sessionTitle: 'Modul 04 Basis Data',
    grossAmount: 10000,
  });

  assert.equal(failedPayload.type, 'PAYMENT_FAILED');
  assert.equal(failedPayload.data.orderId, 'ORD-124');
  assert.equal(failedPayload.data.route, '/payments/history');
});
