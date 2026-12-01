import assert from 'node:assert/strict';
import test from 'node:test';

import { computeDashboardMetrics, filterByPeriod, getPeriodBounds } from '../period-filter.ts';

const NOW = new Date('2026-11-28T10:00:00.000Z');

test('getPeriodBounds and filterByPeriod filter day, week, and month accurately', () => {
  const dayBounds = getPeriodBounds('day', NOW);
  const weekBounds = getPeriodBounds('week', NOW);
  const monthBounds = getPeriodBounds('month', NOW);

  assert.ok(dayBounds.startMs <= NOW.getTime() && NOW.getTime() <= dayBounds.endMs);
  assert.ok(weekBounds.startMs <= dayBounds.startMs && dayBounds.endMs <= weekBounds.endMs);
  assert.ok(monthBounds.startMs <= weekBounds.startMs && monthBounds.endMs >= dayBounds.endMs);

  const items = [
    { id: 'today', at: '2026-11-28T08:00:00.000Z' },
    { id: 'earlier-week', at: '2026-11-24T09:00:00.000Z' },
    { id: 'earlier-month', at: '2026-11-05T09:00:00.000Z' },
    { id: 'last-month', at: '2026-10-15T09:00:00.000Z' },
  ];

  const dayItems = filterByPeriod(items, (x) => Date.parse(x.at), 'day', NOW);
  const weekItems = filterByPeriod(items, (x) => Date.parse(x.at), 'week', NOW);
  const monthItems = filterByPeriod(items, (x) => Date.parse(x.at), 'month', NOW);

  assert.deepEqual(
    dayItems.map((x) => x.id),
    ['today'],
  );
  assert.deepEqual(
    weekItems.map((x) => x.id),
    ['today', 'earlier-week'],
  );
  assert.deepEqual(
    monthItems.map((x) => x.id),
    ['today', 'earlier-week', 'earlier-month'],
  );
});

test('computeDashboardMetrics aggregates labs, unique students, sessions, and period financial summary', () => {
  const metrics = computeDashboardMetrics({
    now: NOW,
    period: 'week',
    labs: [
      {
        id: 'lab-a',
        name: 'Lab Informatika A',
        building: 'Gedung E',
        radiusMeters: 50,
        isActive: true,
      },
      {
        id: 'lab-b',
        name: 'Lab Informatika B',
        building: 'Gedung E',
        radiusMeters: 50,
        isActive: true,
      },
      {
        id: 'lab-c',
        name: 'Lab Nonaktif',
        building: 'Gedung F',
        radiusMeters: 50,
        isActive: false,
      },
    ],
    classes: [
      {
        id: 'cls-1',
        courseName: 'PPK',
        className: 'PPK A',
        memberUids: ['stu-1', 'stu-2', 'stu-3'],
      },
      {
        id: 'cls-2',
        courseName: 'Basdat',
        className: 'Basdat B',
        memberUids: ['stu-2', 'stu-4'],
      },
    ],
    labMembers: [
      { role: 'student', identifier: 'stu-5' },
      { role: 'student', identifier: 'stu-2' },
      { role: 'asprak', identifier: 'aspr-1' },
    ],
    sessions: [
      {
        id: 'ses-open',
        classId: 'cls-1',
        title: 'Modul 04',
        location: 'Lab Informatika A',
        labId: 'lab-a',
        startsAt: '2026-11-28T08:00:00.000Z',
        endsAt: '2026-11-28T10:30:00.000Z',
        status: 'open',
      },
      {
        id: 'ses-sched',
        classId: 'cls-2',
        title: 'Modul 05',
        location: 'Lab Informatika B',
        labId: 'lab-b',
        startsAt: '2026-11-29T08:00:00.000Z',
        endsAt: '2026-11-29T10:00:00.000Z',
        status: 'scheduled',
      },
      {
        id: 'ses-sched-next-month',
        classId: 'cls-2',
        title: 'Modul 06',
        location: 'Lab Informatika B',
        labId: 'lab-b',
        startsAt: '2026-12-20T08:00:00.000Z',
        endsAt: '2026-12-20T10:00:00.000Z',
        status: 'scheduled',
      },
      {
        id: 'ses-closed-week',
        classId: 'cls-1',
        title: 'Modul 03',
        location: 'Lab Informatika A',
        labId: 'lab-a',
        startsAt: '2026-11-25T08:00:00.000Z',
        endsAt: '2026-11-25T10:00:00.000Z',
        closedAt: '2026-11-25T10:05:00.000Z',
        status: 'closed',
      },
      {
        id: 'ses-closed-old',
        classId: 'cls-1',
        title: 'Modul 01',
        location: 'Lab Informatika A',
        labId: 'lab-a',
        startsAt: '2026-11-01T08:00:00.000Z',
        endsAt: '2026-11-01T10:00:00.000Z',
        closedAt: '2026-11-01T10:05:00.000Z',
        status: 'closed',
      },
    ],
    fines: [
      {
        id: 'fine_ses-open_stu-1',
        sessionId: 'ses-open',
        sessionTitle: 'Modul 04',
        studentId: 'stu-1',
        studentName: 'Ani',
        studentIdentifier: '240601001',
        attendanceId: 'ses-open_stu-1',
        amount: 10000,
        minutesLate: 5,
        status: 'paid',
        issuedAt: '2026-11-28T08:25:00.000Z',
        paidAt: '2026-11-28T09:00:00.000Z',
        isWaived: false,
      },
      {
        id: 'fine_ses-open_stu-2',
        sessionId: 'ses-open',
        sessionTitle: 'Modul 04',
        studentId: 'stu-2',
        studentName: 'Budi',
        studentIdentifier: '240601002',
        attendanceId: 'ses-open_stu-2',
        amount: 10000,
        minutesLate: 8,
        status: 'unpaid',
        issuedAt: '2026-11-28T08:28:00.000Z',
        isWaived: false,
      },
      {
        id: 'fine_ses-closed-week_stu-3',
        sessionId: 'ses-closed-week',
        sessionTitle: 'Modul 03',
        studentId: 'stu-3',
        studentName: 'Citra',
        studentIdentifier: '240601003',
        attendanceId: 'ses-closed-week_stu-3',
        amount: 10000,
        minutesLate: 12,
        status: 'waived',
        issuedAt: '2026-11-25T08:30:00.000Z',
        isWaived: true,
        waiveReason: 'Izin disetujui',
      },
      {
        id: 'fine_ses-closed-old_stu-4',
        sessionId: 'ses-closed-old',
        sessionTitle: 'Modul 01',
        studentId: 'stu-4',
        studentName: 'Dedi',
        studentIdentifier: '240601004',
        attendanceId: 'ses-closed-old_stu-4',
        amount: 15000,
        minutesLate: 10,
        status: 'paid',
        issuedAt: '2026-11-01T08:25:00.000Z',
        paidAt: '2026-11-01T09:00:00.000Z',
        isWaived: false,
      },
    ],
    transactions: [],
  });

  assert.equal(metrics.totalLabs, 3);
  assert.equal(metrics.activeLabs, 2);
  assert.equal(metrics.totalStudents, 5);
  assert.equal(metrics.ongoingCount, 1);
  assert.equal(metrics.upcomingCount, 1);
  assert.equal(metrics.historyCount, 1);

  assert.equal(metrics.labStatuses[0]?.operationalStatus, 'ongoing');
  assert.equal(metrics.labStatuses[1]?.operationalStatus, 'scheduled');
  assert.equal(metrics.labStatuses[2]?.operationalStatus, 'inactive');

  assert.equal(metrics.financialSummary.totalCollected, 10000);
  assert.equal(metrics.financialSummary.totalUnpaid, 10000);
  assert.equal(metrics.financialSummary.totalWaived, 10000);
  assert.equal(metrics.financialSummary.paidCount, 1);
  assert.equal(metrics.financialSummary.unpaidCount, 1);
  assert.equal(metrics.financialSummary.waivedCount, 1);
});
