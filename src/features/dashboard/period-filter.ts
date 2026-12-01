/**
 * Utilitas agregasi metrik Dashboard Keberlangsungan Laboratorium & Filter Periode (FR-10, FR-11).
 */
import type { FineRecord, PaymentTransaction } from '@/types';

function parseTimestampToMs(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'object' && value !== null) {
    const candidate = value as { toMillis?: unknown };
    if (typeof candidate.toMillis === 'function') {
      const ms = (candidate.toMillis as () => number)();
      return Number.isFinite(ms) ? ms : null;
    }
  }
  return null;
}

export type DashboardPeriod = 'day' | 'week' | 'month';

export type DashboardLabInput = {
  id: string;
  name: string;
  building: string;
  floor?: number | null;
  capacity?: number;
  radiusMeters: number;
  isActive: boolean;
  defaultGracePeriodMinutes?: number;
  defaultFineAmount?: number;
};

export type DashboardSessionInput = {
  id: string;
  classId: string;
  className?: string;
  courseName?: string;
  title: string;
  location: string;
  labId?: string;
  locationName?: string;
  startsAt: string;
  endsAt: string;
  openedAt?: string;
  closedAt?: string;
  status: 'scheduled' | 'open' | 'closed';
  assistantName?: string;
};

export type DashboardClassInput = {
  id: string;
  courseName: string;
  className: string;
  lab?: string;
  memberUids?: string[];
  memberCount?: number;
};

export type LabOperationalStatus = 'ongoing' | 'scheduled' | 'idle' | 'inactive';

export type LabStatusSummary = {
  labId: string;
  labName: string;
  building: string;
  isActive: boolean;
  operationalStatus: LabOperationalStatus;
  activeSessionTitle: string | null;
  activeSessionTime: string | null;
  upcomingCount: number;
};

export type DashboardFinancialSummary = {
  totalCollected: number;
  totalPending: number;
  totalUnpaid: number;
  totalWaived: number;
  paidCount: number;
  pendingCount: number;
  unpaidCount: number;
  waivedCount: number;
  filteredFines: FineRecord[];
  filteredTransactions: PaymentTransaction[];
};

export type DashboardMetrics = {
  period: DashboardPeriod;
  periodLabel: string;
  totalLabs: number;
  activeLabs: number;
  totalStudents: number;
  ongoingCount: number;
  upcomingCount: number;
  historyCount: number;
  labStatuses: LabStatusSummary[];
  ongoingSessions: DashboardSessionInput[];
  upcomingSessions: DashboardSessionInput[];
  historySessions: DashboardSessionInput[];
  financialSummary: DashboardFinancialSummary;
};

export type PeriodBounds = {
  startMs: number;
  endMs: number;
  label: string;
};

/**
 * Menghitung batas waktu awal dan akhir periode ('day' | 'week' | 'month') secara lokal.
 */
export function getPeriodBounds(period: DashboardPeriod, now: Date = new Date()): PeriodBounds {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);

  const end = new Date(now);
  end.setHours(23, 59, 59, 999);

  if (period === 'day') {
    return {
      startMs: start.getTime(),
      endMs: end.getTime(),
      label: 'Hari Ini',
    };
  }

  if (period === 'week') {
    const dayOfWeek = start.getDay();
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    start.setDate(start.getDate() + diffToMonday);
    const weekEnd = new Date(start);
    weekEnd.setDate(start.getDate() + 6);
    weekEnd.setHours(23, 59, 59, 999);
    return {
      startMs: start.getTime(),
      endMs: weekEnd.getTime(),
      label: 'Minggu Ini',
    };
  }

  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
  return {
    startMs: monthStart.getTime(),
    endMs: monthEnd.getTime(),
    label: 'Bulan Ini',
  };
}

/**
 * Menyaring item berdasarkan rentang periode yang dipilih.
 */
export function filterByPeriod<T>(
  items: readonly T[],
  getTimeMs: (item: T) => number | null,
  period: DashboardPeriod,
  now: Date = new Date(),
): T[] {
  const bounds = getPeriodBounds(period, now);
  return items.filter((item) => {
    const ms = getTimeMs(item);
    if (ms === null) return false;
    return ms >= bounds.startMs && ms <= bounds.endMs;
  });
}

function formatTimeRangeShort(startsAt: string, endsAt: string): string {
  const startMs = parseTimestampToMs(startsAt);
  const endMs = parseTimestampToMs(endsAt);
  if (startMs === null || endMs === null) {
    return `${startsAt} - ${endsAt}`;
  }
  const formatHm = (ms: number) =>
    new Date(ms).toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  return `${formatHm(startMs)} - ${formatHm(endMs)}`;
}

function matchesLab(lab: DashboardLabInput, session: DashboardSessionInput): boolean {
  if (session.labId && session.labId === lab.id) return true;
  const loc = (session.locationName ?? session.location).trim().toLowerCase();
  const labName = lab.name.trim().toLowerCase();
  return Boolean(loc && labName && (loc === labName || loc.includes(labName) || labName.includes(loc)));
}

/**
 * Menghitung ringkasan operasional lab, jadwal berlangsung/mendatang, riwayat kegiatan,
 * serta rekap keuangan denda yang terfilter oleh periode (FR-10 & FR-11).
 */
export function computeDashboardMetrics(input: {
  labs: readonly DashboardLabInput[];
  sessions: readonly DashboardSessionInput[];
  classes: readonly DashboardClassInput[];
  labMembers?: readonly { role?: unknown; identifier?: unknown }[];
  fines: readonly FineRecord[];
  transactions: readonly PaymentTransaction[];
  period: DashboardPeriod;
  now?: Date;
}): DashboardMetrics {
  const now = input.now ?? new Date();
  const bounds = getPeriodBounds(input.period, now);

  const uniqueStudents = new Set<string>();
  let fallbackMemberTotal = 0;
  for (const cls of input.classes) {
    if (Array.isArray(cls.memberUids) && cls.memberUids.length > 0) {
      cls.memberUids.forEach((uid) => {
        if (typeof uid === 'string' && uid.trim()) {
          uniqueStudents.add(uid.trim().toLowerCase());
        }
      });
    } else if (typeof cls.memberCount === 'number' && cls.memberCount > 0) {
      fallbackMemberTotal += cls.memberCount;
    }
  }
  for (const member of input.labMembers ?? []) {
    if (member.role === 'student' && typeof member.identifier === 'string' && member.identifier.trim()) {
      uniqueStudents.add(member.identifier.trim().toLowerCase());
    }
  }
  const totalStudents = uniqueStudents.size > 0 ? uniqueStudents.size : fallbackMemberTotal;

  const ongoingSessions = input.sessions
    .filter((s) => s.status === 'open')
    .sort((a, b) => (parseTimestampToMs(a.startsAt) ?? 0) - (parseTimestampToMs(b.startsAt) ?? 0));

  const upcomingSessions = filterByPeriod(
    input.sessions.filter((s) => s.status === 'scheduled'),
    (s) => parseTimestampToMs(s.startsAt),
    input.period,
    now,
  ).sort((a, b) => (parseTimestampToMs(a.startsAt) ?? 0) - (parseTimestampToMs(b.startsAt) ?? 0));

  const historySessions = filterByPeriod(
    input.sessions.filter((s) => s.status === 'closed'),
    (s) => parseTimestampToMs(s.closedAt) ?? parseTimestampToMs(s.endsAt) ?? parseTimestampToMs(s.startsAt),
    input.period,
    now,
  ).sort((a, b) => {
    const aMs = parseTimestampToMs(a.closedAt) ?? parseTimestampToMs(a.endsAt) ?? 0;
    const bMs = parseTimestampToMs(b.closedAt) ?? parseTimestampToMs(b.endsAt) ?? 0;
    return bMs - aMs;
  });

  const labStatuses: LabStatusSummary[] = input.labs.map((lab) => {
    const active = ongoingSessions.find((s) => matchesLab(lab, s));
    const upcoming = upcomingSessions.filter((s) => matchesLab(lab, s));
    let operationalStatus: LabOperationalStatus = 'idle';
    if (!lab.isActive) {
      operationalStatus = 'inactive';
    } else if (active) {
      operationalStatus = 'ongoing';
    } else if (upcoming.length > 0) {
      operationalStatus = 'scheduled';
    }

    const focusSession = !lab.isActive ? null : (active ?? upcoming[0] ?? null);

    return {
      labId: lab.id,
      labName: lab.name,
      building: lab.building,
      isActive: lab.isActive,
      operationalStatus,
      activeSessionTitle: focusSession ? focusSession.title : null,
      activeSessionTime: focusSession
        ? formatTimeRangeShort(focusSession.startsAt, focusSession.endsAt)
        : null,
      upcomingCount: upcoming.length,
    };
  });

  const filteredFines = filterByPeriod(
    input.fines,
    (fine) => parseTimestampToMs(fine.paidAt) ?? parseTimestampToMs(fine.issuedAt),
    input.period,
    now,
  ).sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));

  const filteredTransactions = filterByPeriod(
    input.transactions,
    (tx) => parseTimestampToMs(tx.updatedAt) ?? parseTimestampToMs(tx.createdAt),
    input.period,
    now,
  ).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  let totalCollected = 0;
  let totalPending = 0;
  let totalUnpaid = 0;
  let totalWaived = 0;
  let paidCount = 0;
  let pendingCount = 0;
  let unpaidCount = 0;
  let waivedCount = 0;

  for (const fine of filteredFines) {
    if (fine.status === 'paid') {
      totalCollected += fine.amount;
      paidCount += 1;
    } else if (fine.status === 'pending') {
      totalPending += fine.amount;
      pendingCount += 1;
    } else if (fine.status === 'waived' || fine.isWaived) {
      totalWaived += fine.amount;
      waivedCount += 1;
    } else {
      totalUnpaid += fine.amount;
      unpaidCount += 1;
    }
  }

  // Jika ada transaksi success yang belum terhubung pada fine terfilter, pastikan tetap terhitung
  const countedFineIds = new Set(
    filteredFines.filter((f) => f.status === 'paid').map((f) => f.id),
  );
  for (const tx of filteredTransactions) {
    if (tx.transactionStatus === 'success' && !countedFineIds.has(tx.fineId)) {
      countedFineIds.add(tx.fineId);
      totalCollected += tx.grossAmount;
      paidCount += 1;
    }
  }

  return {
    period: input.period,
    periodLabel: bounds.label,
    totalLabs: input.labs.length,
    activeLabs: input.labs.filter((lab) => lab.isActive).length,
    totalStudents,
    ongoingCount: ongoingSessions.length,
    upcomingCount: upcomingSessions.length,
    historyCount: historySessions.length,
    labStatuses,
    ongoingSessions,
    upcomingSessions,
    historySessions,
    financialSummary: {
      totalCollected,
      totalPending,
      totalUnpaid,
      totalWaived,
      paidCount,
      pendingCount,
      unpaidCount,
      waivedCount,
      filteredFines,
      filteredTransactions,
    },
  };
}
