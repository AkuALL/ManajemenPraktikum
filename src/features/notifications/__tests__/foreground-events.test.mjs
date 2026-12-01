import assert from 'node:assert/strict';
import test from 'node:test';
import {
  dismissForegroundEvent,
  FOREGROUND_NOTIFICATION_DURATION_MS,
  getAslabFineEvents,
  getLeaveEvents,
  getSessionEvents,
  getStudentFineEvents,
  getStudentPaymentEvents,
} from '../foreground-events.ts';

const session = { id: 's1', title: 'Pertemuan 1', location: 'Lab B', status: 'scheduled' };
const leave = { id: 'l1', status: 'pending' };

test('sesi baru dan sesi dibuka menghasilkan notifikasi satu kali per perubahan', () => {
  assert.equal(getSessionEvents([], [session])[0].title, 'Sesi Praktikum Baru');
  assert.equal(getSessionEvents([session], [{ ...session, status: 'open' }])[0].title, 'Sesi Praktikum Dibuka');
  assert.deepEqual(getSessionEvents([session], [session]), []);
  assert.equal(getSessionEvents([], [{ ...session, status: 'open' }])[0].title, 'Sesi Praktikum Dibuka');
  assert.equal(getSessionEvents([session], [{ ...session, location: 'Lab C' }])[0].title, 'Jadwal Praktikum Diperbarui');
});

test('izin baru untuk asisten dan keputusan untuk praktikan', () => {
  assert.equal(getLeaveEvents([], [leave], 'assistant')[0].route, '/review-izin');
  assert.deepEqual(getLeaveEvents([], [leave], 'student'), []);
  assert.match(getLeaveEvents([leave], [{ ...leave, status: 'approved' }], 'student')[0].title, /Disetujui/);
  assert.match(getLeaveEvents([leave], [{ ...leave, status: 'rejected' }], 'student')[0].title, /Ditolak/);
  assert.deepEqual(getLeaveEvents([leave], [leave], 'assistant'), []);
});

test('notifikasi foreground menutup otomatis dalam 3 detik dan dismiss hanya menghapus event aktif', () => {
  assert.equal(FOREGROUND_NOTIFICATION_DURATION_MS, 3000);
  const first = { id: 'n1', title: 'Satu', body: 'Pertama', route: '/schedule' };
  const second = { id: 'n2', title: 'Dua', body: 'Kedua', route: '/review-izin' };
  assert.deepEqual(dismissForegroundEvent([first, second], first), [second]);
  assert.deepEqual(dismissForegroundEvent([second], first), [second]);
});

test('aslab hanya menerima event denda masuk dan pelunasan denda', () => {
  assert.deepEqual(getLeaveEvents([], [leave], 'aslab'), []);

  const unpaidFine = {
    id: 'fine_s1_u1',
    sessionId: 's1',
    sessionTitle: 'Dasar Pemrograman A1',
    studentId: 'u1',
    studentName: 'Wawan Sumanto',
    studentIdentifier: '24060124130056',
    attendanceId: 's1_u1',
    amount: 10000,
    minutesLate: 5,
    status: 'unpaid',
    issuedAt: '2026-11-30T01:00:00.000Z',
    isWaived: false,
  };
  const waivedFine = { ...unpaidFine, id: 'fine_s1_u2', status: 'waived', isWaived: true };

  const createdEvents = getAslabFineEvents([], [unpaidFine, waivedFine]);
  assert.equal(createdEvents.length, 1);
  assert.equal(createdEvents[0].title, 'Denda Masuk');
  assert.equal(createdEvents[0].route, '/payments/history');

  assert.deepEqual(getAslabFineEvents([unpaidFine], [unpaidFine]), []);

  const paidEvents = getAslabFineEvents([unpaidFine], [{ ...unpaidFine, status: 'paid' }]);
  assert.equal(paidEvents.length, 1);
  assert.equal(paidEvents[0].title, 'Pembayaran Denda Masuk');
  assert.equal(paidEvents[0].route, '/payments/history');
});

test('praktikan menerima event foreground untuk denda baru dan status pembayaran pending/success/failed', () => {
  const unpaidFine = {
    id: 'fine_s1_u1',
    sessionId: 's1',
    sessionTitle: 'Dasar Pemrograman A1',
    studentId: 'u1',
    studentName: 'Wawan Sumanto',
    studentIdentifier: '24060124130056',
    attendanceId: 's1_u1',
    amount: 5000,
    minutesLate: 5,
    status: 'unpaid',
    issuedAt: '2026-11-30T01:00:00.000Z',
    isWaived: false,
  };
  const fineEvents = getStudentFineEvents([], [unpaidFine]);
  assert.equal(fineEvents.length, 1);
  assert.equal(fineEvents[0].title, 'Tagihan Denda Baru');
  assert.equal(fineEvents[0].route, '/payments/history');

  const pendingTx = {
    orderId: 'ORD-1',
    fineId: 'fine_s1_u1',
    studentId: 'u1',
    sessionTitle: 'Dasar Pemrograman A1',
    grossAmount: 5000,
    transactionStatus: 'pending',
    snapToken: 'tok',
    redirectUrl: 'https://app.sandbox.midtrans.com/snap/v2/vtweb/tok',
    createdAt: '2026-11-30T01:05:00.000Z',
    updatedAt: '2026-11-30T01:05:00.000Z',
  };
  assert.equal(getStudentPaymentEvents([], [pendingTx])[0].title, 'Pembayaran Menunggu Penyelesaian');
  assert.equal(
    getStudentPaymentEvents([pendingTx], [{ ...pendingTx, transactionStatus: 'success' }])[0].title,
    'Pembayaran Denda Berhasil',
  );
  assert.equal(
    getStudentPaymentEvents([pendingTx], [{ ...pendingTx, transactionStatus: 'failed' }])[0].title,
    'Pembayaran Denda Gagal',
  );
});
