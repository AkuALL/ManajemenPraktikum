import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';

import { AccordionGroup } from '@/components/ui/accordion-group';
import { AppHeader, getFirstName } from '@/components/ui/app-header';
import { PickerBottomSheet, type PickerOption } from '@/components/ui/picker-bottom-sheet';
import { SearchFilterBar } from '@/components/ui/search-filter-bar';
import { CardListSkeleton } from '@/components/ui/skeleton';
import { Colors, FontFamily, MaxContentWidth, Radius, type ThemeColors } from '@/constants/theme';
import { sortAttendanceEntries, useAttendance } from '@/features/attendance';
import { useAuth } from '@/features/auth';
import { evaluateAttendanceLateness, subscribeStudentFines } from '@/features/fines';
import { useLabs } from '@/features/labs/firestore-labs';
import {
  LeaveAttachmentPreview,
  resolveLeaveAttachment,
  useLeave,
  type LeaveAttachmentMeta,
} from '@/features/leave';
import { formatLeaveSentiment } from '@/features/leave/sentiment';
import { APP_ROUTES, useRoleTabBarBottomPadding } from '@/features/navigation';
import { formatRupiah } from '@/features/payments/payment-history-service';
import { formatSessionDate, formatSessionTime, usePracticum } from '@/features/practicum';
import { useColorScheme } from '@/hooks/use-color-scheme';
import type {
  AIAnalysisResult,
  FineRecord,
  FineStatus,
  LeaveSentimentAnalysis,
} from '@/types';

type HistoryTab = 'absensi' | 'denda';
type FilterMode = 'all' | 'hadir' | 'izin';

type UnifiedHistoryItem = {
  id: string;
  sessionId: string;
  courseName: string;
  title: string;
  subtitle: string;
  kind: 'hadir' | 'izin';
  statusLabel: string;
  statusTone: 'hadir' | 'late' | 'pending' | 'approved' | 'rejected';
  hasUnreadDot?: boolean;
  sortOrder: number;
  fine?: FineRecord;
  aiAnalysis?: AIAnalysisResult;
  sentimentAnalysis?: LeaveSentimentAnalysis;
  attachment?: LeaveAttachmentMeta | null;
  reviewNote?: string;
};

const FILTER_OPTIONS: PickerOption[] = [
  { value: 'hadir', label: 'Hadir', subtitle: 'Hanya presensi yang tercatat hadir' },
  { value: 'izin', label: 'Izin', subtitle: 'Hanya status pengajuan izin (Pending / Disetujui / Ditolak)' },
];

function getFineStatusBadge(
  status: FineStatus,
  colors: ThemeColors,
): { label: string; bg: string; fg: string } {
  switch (status) {
    case 'paid':
      return { label: 'Lunas', bg: colors.pacificSoft, fg: colors.pacificDark };
    case 'waived':
      return { label: 'Dibebaskan', bg: colors.balticSoft, fg: colors.baltic };
    case 'pending':
      return { label: 'Menunggu', bg: colors.surfaceMuted, fg: colors.textSecondary };
    case 'failed':
      return { label: 'Gagal', bg: colors.rosySoft, fg: colors.rosyDark };
    default:
      return { label: 'Belum bayar', bg: colors.rosySoft, fg: colors.rosyDark };
  }
}

function formatLeaveDate(value: number | null, fallbackTime?: string): string {
  if (value === null) {
    return fallbackTime ? `${fallbackTime} · Menunggu sinkron` : 'Menunggu waktu server';
  }
  return new Date(value).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export default function AttendanceHistoryScreen() {
  const router = useRouter();
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const dockBottomPadding = useRoleTabBarBottomPadding();
  const { user } = useAuth();
  const { records, loading: loadingAttendance, error: attendanceError, retry: retryAttendance } =
    useAttendance();
  const { requests: leaveRequests, loading: loadingLeave } = useLeave();
  const { sessions, classes } = usePracticum();
  const { labs } = useLabs();

  const [activeTab, setActiveTab] = useState<HistoryTab>('absensi');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const [collapsedCourses, setCollapsedCourses] = useState<Record<string, boolean>>({});
  const [studentFinesState, setStudentFinesState] = useState<{
    uid: string;
    items: FineRecord[];
  }>({ uid: '', items: [] });

  useEffect(() => {
    if (user?.role !== 'student' || !user.uid) {
      return undefined;
    }
    const uid = user.uid;
    return subscribeStudentFines(uid, (items) => {
      setStudentFinesState({ uid, items });
    });
  }, [user?.role, user?.uid]);

  const studentFines = useMemo(
    () =>
      user?.role === 'student' && user.uid && studentFinesState.uid === user.uid
        ? studentFinesState.items
        : [],
    [studentFinesState, user],
  );

  const fineBySessionId = useMemo(() => {
    const map = new Map<string, FineRecord>();
    studentFines.forEach((fine) => map.set(fine.sessionId, fine));
    return map;
  }, [studentFines]);

  const activeFines = useMemo(
    () =>
      studentFines.filter(
        (fine) =>
          !fine.isWaived &&
          (fine.status === 'unpaid' || fine.status === 'pending' || fine.status === 'failed'),
      ),
    [studentFines],
  );

  const sortedFines = useMemo(
    () =>
      [...studentFines].sort((a, b) => {
        const aMs = Date.parse(a.issuedAt);
        const bMs = Date.parse(b.issuedAt);
        return (Number.isFinite(bMs) ? bMs : 0) - (Number.isFinite(aMs) ? aMs : 0);
      }),
    [studentFines],
  );

  const activeFinesTotal = useMemo(
    () => activeFines.reduce((sum, fine) => sum + fine.amount, 0),
    [activeFines],
  );

  const sessionById = useMemo(
    () => new Map(sessions.map((item) => [item.id, item])),
    [sessions],
  );
  const classById = useMemo(
    () => new Map(classes.map((item) => [item.id, item])),
    [classes],
  );
  const labById = useMemo(
    () => new Map(labs.map((item) => [item.id, item])),
    [labs],
  );

  const groupedCourses = useMemo(() => {
    const items: UnifiedHistoryItem[] = [];

    sortAttendanceEntries(records, false).forEach((entry) => {
      const session = sessionById.get(entry.sessionId);
      const cls = classById.get(entry.classId);
      const lab = session?.labId ? labById.get(session.labId) : undefined;
      const courseName =
        session?.courseName ?? cls?.courseName ?? session?.className ?? 'Praktikum Lab';
      const title = session
        ? `${session.title} · ${session.location}`
        : `Sesi ${entry.sessionId}`;

      const lateness =
        entry.attendedAtMs !== null
          ? evaluateAttendanceLateness({
              attendedAt: entry.attendedAtMs,
              openedAt: session?.openedAt,
              startsAt: session?.startsAt,
              gracePeriodMinutes: session?.gracePeriodMinutes ?? lab?.defaultGracePeriodMinutes,
            })
          : null;
      const isLate = Boolean(lateness?.isLate);

      items.push({
        id: `att-${entry.id}`,
        sessionId: entry.sessionId,
        courseName,
        title,
        subtitle: entry.hasPendingWrites ? 'Menunggu sinkronisasi server' : entry.attendedAt,
        kind: 'hadir',
        statusLabel:
          entry.attendedAtMs === null
            ? 'Hadir'
            : isLate
              ? `Terlambat ${lateness?.minutesLate ?? 1} mnt`
              : 'Tepat Waktu',
        statusTone: isLate ? 'late' : 'hadir',
        sortOrder: entry.attendedAtMs ?? 0,
        fine: fineBySessionId.get(entry.sessionId),
      });
    });

    leaveRequests.forEach((req) => {
      const session = sessionById.get(req.sessionId);
      const cls = classById.get(req.classId);
      const courseName =
        session?.courseName ?? cls?.courseName ?? session?.className ?? 'Praktikum Lab';
      const title = `${session?.title ?? 'Sesi Praktikum'} · Pengajuan Izin`;
      const statusLabel =
        req.status === 'approved'
          ? 'Izin disetujui'
          : req.status === 'rejected'
            ? 'Ditolak'
            : 'Pending';
      const statusTone =
        req.status === 'approved'
          ? 'approved'
          : req.status === 'rejected'
            ? 'rejected'
            : 'pending';
      items.push({
        id: `leave-${req.id}`,
        sessionId: req.sessionId,
        courseName,
        title,
        subtitle: formatLeaveDate(
          req.createdAtMs,
          session ? formatSessionTime(session.startsAt) : undefined,
        ),
        kind: 'izin',
        statusLabel,
        statusTone,
        hasUnreadDot: req.status === 'pending',
        sortOrder: req.createdAtMs ?? 0,
        aiAnalysis: req.aiAnalysis,
        sentimentAnalysis: req.sentimentAnalysis,
        attachment: resolveLeaveAttachment(req),
        reviewNote: req.reviewNote,
      });
    });

    const trimmedQuery = searchQuery.trim().toLowerCase();
    const filtered = items.filter((item) => {
      if (filterMode === 'hadir' && item.kind !== 'hadir') return false;
      if (filterMode === 'izin' && item.kind !== 'izin') return false;
      if (!trimmedQuery) return true;
      return (
        item.courseName.toLowerCase().includes(trimmedQuery) ||
        item.title.toLowerCase().includes(trimmedQuery) ||
        item.statusLabel.toLowerCase().includes(trimmedQuery)
      );
    });

    filtered.sort((a, b) => b.sortOrder - a.sortOrder);

    const groups = new Map<string, UnifiedHistoryItem[]>();
    filtered.forEach((item) => {
      const existing = groups.get(item.courseName) ?? [];
      existing.push(item);
      groups.set(item.courseName, existing);
    });

    return Array.from(groups.entries()).map(([courseName, entries]) => ({
      courseName,
      entries,
    }));
  }, [classById, filterMode, fineBySessionId, labById, leaveRequests, records, searchQuery, sessionById]);

  if (user?.role !== 'student') {
    return (
      <View style={[styles.guard, { backgroundColor: colors.background }]}>
        <Text style={[styles.guardTitle, { color: colors.textPrimary }]}>
          Halaman tidak tersedia
        </Text>
        <Text style={[styles.guardBody, { color: colors.textSecondary }]}>
          Riwayat presensi & izin hanya tersedia untuk Praktikan.
        </Text>
      </View>
    );
  }

  const filterLabel =
    FILTER_OPTIONS.find((opt) => opt.value === filterMode)?.label ?? 'Semua';

  const loading = loadingAttendance || loadingLeave;

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: dockBottomPadding }]}
        showsVerticalScrollIndicator={false}
      >
        <AppHeader
          eyebrow={activeTab === 'denda' ? 'Riwayat Denda' : 'Riwayat Absensi & Izin'}
          title={`Hai, ${getFirstName(user.displayName)}`}
          monoBadge={`NIM ${user.identifier}`}
          statusBadge="Semester Genap"
        />

        <View style={styles.bodyContainer}>
          <View
            style={[
              styles.tabSwitcher,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            {(
              [
                { value: 'absensi', label: 'Absensi' },
                {
                  value: 'denda',
                  label:
                    activeFines.length > 0 ? `Denda (${activeFines.length})` : 'Denda',
                },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.value;
              return (
                <Pressable
                  key={tab.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setActiveTab(tab.value)}
                  style={({ pressed }) => [
                    styles.tabSegment,
                    active && { backgroundColor: colors.pacific },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text
                    style={[
                      styles.tabSegmentText,
                      {
                        color: active ? '#FCFCFA' : colors.textSecondary,
                        fontFamily: active ? FontFamily.sansBold : FontFamily.sansMedium,
                      },
                    ]}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {activeTab === 'denda' ? (
            <>
              <View
                style={[
                  styles.fineSummaryPanel,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <View style={styles.fineSummaryRow}>
                  <View style={styles.fineSummaryCol}>
                    <Text style={[styles.fineSummaryLabel, { color: colors.textSecondary }]}>
                      Tagihan aktif
                    </Text>
                    <Text
                      style={[
                        styles.fineSummaryValue,
                        { color: activeFines.length > 0 ? colors.rosyDark : colors.textPrimary },
                      ]}
                    >
                      {activeFines.length > 0
                        ? formatRupiah(activeFinesTotal)
                        : 'Rp 0'}
                    </Text>
                    <Text style={[styles.fineSummaryHint, { color: colors.textSubtle }]}>
                      {activeFines.length} belum lunas
                    </Text>
                  </View>

                  <View style={[styles.fineSummaryDivider, { backgroundColor: colors.border }]} />

                  <View style={styles.fineSummaryCol}>
                    <Text style={[styles.fineSummaryLabel, { color: colors.textSecondary }]}>
                      Total denda
                    </Text>
                    <Text style={[styles.fineSummaryValue, { color: colors.textPrimary }]}>
                      {studentFines.length}
                    </Text>
                    <Text style={[styles.fineSummaryHint, { color: colors.textSubtle }]}>
                      Catatan semester ini
                    </Text>
                  </View>
                </View>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push(APP_ROUTES.PAYMENT_HISTORY as never)}
                  style={({ pressed }) => [
                    styles.fineHistoryLinkRow,
                    { borderTopColor: colors.border },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.fineHistoryLinkText, { color: colors.baltic }]}>
                    Lihat riwayat transaksi lengkap
                  </Text>
                  <ChevronRight size={16} color={colors.baltic} strokeWidth={1.75} />
                </Pressable>
              </View>

              {sortedFines.length === 0 ? (
                <View
                  style={[
                    styles.emptyCard,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
                    Tidak ada tagihan denda
                  </Text>
                  <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
                    Presensi tepat waktu selama grace period tidak menimbulkan tagihan denda.
                  </Text>
                </View>
              ) : (
                <View style={styles.finesStack}>
                  {sortedFines.map((fine) => {
                    const badge = getFineStatusBadge(fine.status, colors);
                    const payable =
                      !fine.isWaived &&
                      (fine.status === 'unpaid' ||
                        fine.status === 'failed' ||
                        fine.status === 'pending');

                    return (
                      <View
                        key={fine.id}
                        style={[
                          styles.fineCard,
                          { backgroundColor: colors.surface, borderColor: colors.border },
                        ]}
                      >
                        <View style={styles.entryMainRow}>
                          <View style={styles.entryInfo}>
                            <Text
                              style={[styles.entryTitle, { color: colors.textPrimary }]}
                              numberOfLines={1}
                            >
                              {fine.sessionTitle}
                            </Text>
                            <Text
                              style={[styles.entryMeta, { color: colors.textSubtle }]}
                              numberOfLines={1}
                            >
                              Terlambat {fine.minutesLate} menit · {formatSessionDate(fine.issuedAt)}
                            </Text>
                          </View>
                          <View style={[styles.statusBadge, { backgroundColor: badge.bg }]}>
                            <Text style={[styles.statusText, { color: badge.fg }]}>
                              {badge.label}
                            </Text>
                          </View>
                        </View>

                        <View style={styles.fineFooterRow}>
                          <Text style={[styles.fineAmountText, { color: colors.textPrimary }]}>
                            {formatRupiah(fine.amount)}
                          </Text>
                          {payable ? (
                            <Pressable
                              accessibilityRole="button"
                              onPress={() =>
                                router.push({
                                  pathname: APP_ROUTES.PAYMENT_CHECKOUT as never,
                                  params: { fineId: fine.id },
                                } as never)
                              }
                              style={({ pressed }) => [
                                styles.payNowBtn,
                                { backgroundColor: colors.baltic },
                                pressed && styles.pressed,
                              ]}
                            >
                              <Text style={styles.payNowText}>Bayar</Text>
                            </Pressable>
                          ) : fine.isWaived && fine.waiveReason ? (
                            <Text
                              style={[styles.waiveReasonText, { color: colors.textSecondary }]}
                              numberOfLines={1}
                            >
                              {fine.waiveReason}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </>
          ) : (
            <>
              {activeFines.length > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setActiveTab('denda')}
                  style={({ pressed }) => [
                    styles.aiPillRow,
                    {
                      backgroundColor: colors.rosySoft,
                      borderColor: colors.rosyBorder,
                      borderWidth: 1,
                      justifyContent: 'space-between',
                      paddingVertical: 10,
                      paddingHorizontal: 14,
                      borderRadius: Radius.lg,
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.aiPillText, { color: colors.rosyDark }]}>
                    {activeFines.length} tagihan denda belum lunas ({formatRupiah(activeFinesTotal)})
                  </Text>
                  <Text style={[styles.statusText, { color: colors.rosy }]}>Lihat →</Text>
                </Pressable>
              ) : null}

              <SearchFilterBar
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                searchPlaceholder="Cari matkul atau modul..."
                filterLabel={filterLabel}
                onPressFilter={() => setFilterSheetVisible(true)}
                isFilterActive={filterMode !== 'all'}
                onResetFilter={() => setFilterMode('all')}
              />

              {loading && groupedCourses.length === 0 ? (
                <CardListSkeleton count={3} label="Memuat riwayat presensi dan izin" />
              ) : attendanceError ? (
                <View
                  accessibilityRole="alert"
                  style={[
                    styles.emptyCard,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
                    Gagal memuat riwayat
                  </Text>
                  <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
                    {attendanceError}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={retryAttendance}
                    style={({ pressed }) => [
                      styles.retryBtn,
                      { backgroundColor: colors.balticSoft },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.retryText, { color: colors.baltic }]}>Coba lagi</Text>
                  </Pressable>
                </View>
              ) : groupedCourses.length === 0 ? (
                <View
                  style={[
                    styles.emptyCard,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
                    Belum ada riwayat sesi
                  </Text>
                  <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
                    {searchQuery.trim()
                      ? 'Tidak ada mata kuliah atau modul yang cocok dengan pencarian Anda.'
                      : 'Catatan hadir dan pengajuan izin Anda akan muncul di sini.'}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push('/schedule')}
                    style={({ pressed }) => [
                      styles.retryBtn,
                      { backgroundColor: colors.pacificSoft },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.retryText, { color: colors.pacificDark }]}>
                      Lihat Beranda
                    </Text>
                  </Pressable>
                </View>
              ) : (
                groupedCourses.map((group, index) => {
                  const isExpanded =
                    collapsedCourses[group.courseName] !== undefined
                      ? !collapsedCourses[group.courseName]
                      : index === 0;

                  const hadirCount = group.entries.filter((e) => e.kind === 'hadir').length;
                  const badgeText =
                    isExpanded
                      ? `${group.entries.length} entri`
                      : hadirCount === group.entries.length
                        ? `${hadirCount} Hadir`
                        : `${group.entries.length} entri`;

                  return (
                    <AccordionGroup
                      key={group.courseName}
                      title={group.courseName}
                      badgeText={badgeText}
                      badgeTone="pacific"
                      expanded={isExpanded}
                      onToggle={() =>
                        setCollapsedCourses((prev) => ({
                          ...prev,
                          [group.courseName]: isExpanded,
                        }))
                      }
                    >
                      {group.entries.map((entry) => {
                        const isRosy =
                          entry.statusTone === 'pending' ||
                          entry.statusTone === 'rejected' ||
                          entry.statusTone === 'late';

                        return (
                          <View
                            key={entry.id}
                            style={[styles.entryRow, { backgroundColor: colors.background }]}
                          >
                            <View style={styles.entryMainRow}>
                              <View style={styles.entryInfo}>
                                <Text
                                  style={[styles.entryTitle, { color: colors.textPrimary }]}
                                  numberOfLines={1}
                                >
                                  {entry.title}
                                </Text>
                                <Text
                                  style={[styles.entryMeta, { color: colors.textSubtle }]}
                                  numberOfLines={1}
                                >
                                  {entry.subtitle}
                                </Text>
                              </View>

                              <View
                                style={[
                                  styles.statusBadge,
                                  {
                                    backgroundColor: isRosy ? colors.rosySoft : colors.pacificSoft,
                                  },
                                ]}
                              >
                                {entry.hasUnreadDot ? (
                                  <View style={[styles.dot, { backgroundColor: colors.rosy }]} />
                                ) : null}
                                <Text
                                  style={[
                                    styles.statusText,
                                    { color: isRosy ? colors.rosyDark : colors.pacificDark },
                                  ]}
                                >
                                  {entry.statusLabel}
                                </Text>
                              </View>
                            </View>

                            {entry.kind === 'hadir' &&
                            entry.fine &&
                            !entry.fine.isWaived &&
                            (entry.fine.status === 'unpaid' ||
                              entry.fine.status === 'pending' ||
                              entry.fine.status === 'failed') ? (
                              <Pressable
                                accessibilityRole="button"
                                onPress={() =>
                                  router.push({
                                    pathname: APP_ROUTES.PAYMENT_CHECKOUT as never,
                                    params: { fineId: entry.fine!.id },
                                  } as never)
                                }
                                style={({ pressed }) => [
                                  styles.aiPillRow,
                                  { backgroundColor: colors.rosySoft },
                                  pressed && styles.pressed,
                                ]}
                              >
                                <Text style={[styles.aiPillText, { color: colors.rosyDark }]}>
                                  Denda {formatRupiah(entry.fine.amount)} · Bayar sekarang →
                                </Text>
                              </Pressable>
                            ) : null}

                            {entry.kind === 'izin' ? (
                              <View style={styles.izinMetaGroup}>
                                <View style={[styles.aiPillRow, { backgroundColor: colors.pacificSoft }]}>
                                  <Text style={[styles.aiPillText, { color: colors.pacificDark }]}>
                                    {entry.aiAnalysis?.status === 'completed'
                                      ? `Analisis AI: ${entry.aiAnalysis.summary}`
                                      : `Sentimen AI: ${formatLeaveSentiment(entry.sentimentAnalysis)}`}
                                  </Text>
                                </View>

                                {entry.attachment ? (
                                  <LeaveAttachmentPreview attachment={entry.attachment} compact />
                                ) : null}

                                {entry.reviewNote ? (
                                  <View
                                    style={[
                                      styles.reviewNoteBox,
                                      {
                                        backgroundColor: colors.surface,
                                        borderColor: colors.border,
                                      },
                                    ]}
                                  >
                                    <Text
                                      style={[styles.reviewNoteText, { color: colors.textSecondary }]}
                                    >
                                      Catatan Asisten: {entry.reviewNote}
                                    </Text>
                                  </View>
                                ) : null}
                              </View>
                            ) : null}
                          </View>
                        );
                      })}
                    </AccordionGroup>
                  );
                })
              )}
            </>
          )}
        </View>
      </ScrollView>

      <PickerBottomSheet
        visible={filterSheetVisible}
        onClose={() => setFilterSheetVisible(false)}
        title="Filter Riwayat"
        subtitle="Pilih jenis catatan yang ingin ditampilkan"
        searchable={false}
        options={FILTER_OPTIONS}
        selectedValue={filterMode}
        onSelect={(val) => setFilterMode(val as FilterMode)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 112,
    gap: 14,
  },
  bodyContainer: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: 14,
    gap: 12,
  },
  tabSwitcher: {
    flexDirection: 'row',
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  tabSegment: {
    flex: 1,
    height: 36,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabSegmentText: {
    fontSize: 13,
  },
  fineSummaryPanel: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    overflow: 'hidden',
  },
  fineSummaryRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: 12,
  },
  fineSummaryCol: {
    flex: 1,
    paddingHorizontal: 14,
    gap: 3,
  },
  fineSummaryDivider: {
    width: 1,
  },
  fineSummaryLabel: {
    fontFamily: FontFamily.sansMedium,
    fontSize: 12,
  },
  fineSummaryValue: {
    fontFamily: FontFamily.displayBold,
    fontSize: 19,
    lineHeight: 24,
    fontVariant: ['tabular-nums'],
  },
  fineSummaryHint: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 11,
  },
  fineHistoryLinkRow: {
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fineHistoryLinkText: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 13,
  },
  finesStack: {
    gap: 10,
  },
  fineCard: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  fineFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  fineAmountText: {
    fontFamily: FontFamily.monoMedium,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
  },
  payNowBtn: {
    borderRadius: Radius.sm,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  payNowText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 12.5,
    color: '#FCFCFA',
  },
  waiveReasonText: {
    flex: 1,
    textAlign: 'right',
    fontFamily: FontFamily.sansRegular,
    fontSize: 12,
  },
  guard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 8,
  },
  guardTitle: {
    fontFamily: FontFamily.displayBold,
    fontSize: 18,
    textAlign: 'center',
  },
  guardBody: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 19,
  },
  entryRow: {
    borderRadius: Radius.lg,
    paddingHorizontal: 13,
    paddingVertical: 11,
    gap: 8,
  },
  entryMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  izinMetaGroup: {
    gap: 6,
  },
  aiPillRow: {
    borderRadius: Radius.md,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  aiPillText: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 11.5,
  },
  reviewNoteBox: {
    borderRadius: Radius.md,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  reviewNoteText: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 12,
    lineHeight: 17,
  },
  entryInfo: {
    flex: 1,
    gap: 2,
  },
  entryTitle: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 13,
  },
  entryMeta: {
    fontFamily: FontFamily.monoMedium,
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
  },
  statusBadge: {
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 11.5,
  },
  emptyCard: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontFamily: FontFamily.displayBold,
    fontSize: 16,
    textAlign: 'center',
  },
  emptyBody: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  retryBtn: {
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 9,
    marginTop: 4,
  },
  retryText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 12.5,
  },
  pressed: {
    opacity: 0.78,
  },
});
