import { useRouter } from 'expo-router';
import { Bell, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { CardListSkeleton } from '@/components/ui/skeleton';
import { Colors, FontFamily, MaxContentWidth, type ThemeColors } from '@/constants/theme';
import { useAuth } from '@/features/auth';
import { APP_ROUTES } from '@/features/navigation';
import {
  NotificationsBottomSheet,
  useUnreadNotificationsCount,
} from '@/features/notifications/notifications-bottom-sheet';
import { formatSessionDate, formatSessionTime } from '@/features/practicum';
import { useColorScheme } from '@/hooks/use-color-scheme';
import type { FineStatus } from '@/types';

import type {
  DashboardPeriod,
  DashboardSessionInput,
  LabOperationalStatus,
} from './period-filter';
import { useLabDashboard } from './use-lab-dashboard';

type DashboardView = 'status' | 'schedule' | 'report' | 'manage';

const VIEW_OPTIONS: { value: DashboardView; label: string }[] = [
  { value: 'status', label: 'Status Lab' },
  { value: 'schedule', label: 'Jadwal' },
  { value: 'report', label: 'Laporan' },
  { value: 'manage', label: 'Kelola' },
];

const PERIOD_OPTIONS: { value: DashboardPeriod; label: string }[] = [
  { value: 'day', label: 'Hari' },
  { value: 'week', label: 'Minggu' },
  { value: 'month', label: 'Bulan' },
];

const MANAGEMENT_ACTIONS = [
  {
    key: 'master-lab',
    title: 'Master Laboratorium',
    subtitle: 'Kelola ruang lab, cakupan lokasi presensi, & batas keterlambatan',
    route: APP_ROUTES.MASTER_LAB,
  },
  {
    key: 'classes',
    title: 'Kelola Kelas Praktikum',
    subtitle: 'Tambah, ubah, dan atur anggota kelas praktikum',
    route: APP_ROUTES.CLASSES,
  },
  {
    key: 'bulk-insert',
    title: 'Impor Data Massal',
    subtitle: 'Unggah CSV/JSON lab, praktikan, & asisten praktikum',
    route: APP_ROUTES.BULK_INSERT,
  },
  {
    key: 'transfer',
    title: 'Pindahkan Anggota Lab',
    subtitle: 'Transfer anggota antar ruang laboratorium',
    route: APP_ROUTES.LAB_MEMBER_TRANSFER,
  },
] as const;

function formatRupiah(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `Rp ${safe.toLocaleString('id-ID')}`;
}

function getInitials(name?: string | null): string {
  if (!name) return 'AL';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'AL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function getLabStatusMeta(
  status: LabOperationalStatus,
  colors: ThemeColors,
): { label: string; dotColor: string; textColor: string } {
  switch (status) {
    case 'ongoing':
      return { label: 'Berlangsung', dotColor: colors.rosy, textColor: colors.rosyDark };
    case 'scheduled':
      return { label: 'Terjadwal', dotColor: colors.pacific, textColor: colors.pacificDark };
    case 'inactive':
      return { label: 'Nonaktif', dotColor: colors.textSubtle, textColor: colors.textSubtle };
    default:
      return { label: 'Siaga', dotColor: colors.borderStrong, textColor: colors.textSecondary };
  }
}

function getFineStatusMeta(
  status: FineStatus,
  colors: ThemeColors,
): { label: string; textColor: string } {
  switch (status) {
    case 'paid':
      return { label: 'Lunas', textColor: colors.pacificDark };
    case 'waived':
      return { label: 'Dibebaskan', textColor: colors.textSecondary };
    case 'pending':
      return { label: 'Menunggu', textColor: colors.textSecondary };
    case 'failed':
      return { label: 'Gagal', textColor: colors.rosyDark };
    default:
      return { label: 'Belum bayar', textColor: colors.rosyDark };
  }
}

export function LabDashboardScreen() {
  const router = useRouter();
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const { user } = useAuth();
  const { period, setPeriod, metrics, loading, error, retry } = useLabDashboard();
  const unreadCount = useUnreadNotificationsCount();
  const [notificationsVisible, setNotificationsVisible] = useState(false);
  const [activeView, setActiveView] = useState<DashboardView>('status');

  if (user?.role !== 'aslab') {
    return (
      <View style={[styles.guard, { backgroundColor: colors.background }]}>
        <Text style={[styles.guardTitle, { color: colors.textPrimary }]}>
          Halaman tidak tersedia
        </Text>
        <Text style={[styles.guardBody, { color: colors.textSecondary }]}>
          Dashboard laboratorium hanya tersedia untuk Asisten Laboratorium
        </Text>
      </View>
    );
  }

  const { financialSummary } = metrics;
  const unpaidTotal = financialSummary.totalUnpaid + financialSummary.totalPending;
  const totalVolume =
    financialSummary.totalCollected + unpaidTotal + financialSummary.totalWaived;
  const recentHistory = metrics.historySessions.slice(0, 6);
  const recentFines = financialSummary.filteredFines.slice(0, 8);
  const initials = getInitials(user.displayName);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.bodyContainer}>
          {/* Baltic Operational Header Card */}
          <View style={[styles.headerCard, { backgroundColor: colors.baltic }]}>
            <View style={styles.headerTopRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Kembali"
                onPress={() =>
                  router.canGoBack()
                    ? router.back()
                    : router.replace(APP_ROUTES.MASTER_LAB as never)
                }
                style={({ pressed }) => [styles.backPill, pressed && styles.pressed]}
              >
                <ChevronLeft size={16} color="#FCFCFA" strokeWidth={1.75} />
                <Text style={styles.backPillText}>Kembali</Text>
              </Pressable>

              <View style={styles.topActions}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Buka notifikasi"
                  onPress={() => setNotificationsVisible(true)}
                  style={({ pressed }) => [styles.bellBtn, pressed && styles.pressed]}
                >
                  <Bell size={16} color="#FCFCFA" strokeWidth={1.75} />
                  {unreadCount > 0 ? (
                    <View style={[styles.unreadDot, { backgroundColor: colors.rosy }]} />
                  ) : null}
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Profil akun"
                  onPress={() => router.push(APP_ROUTES.PROFIL as never)}
                  style={({ pressed }) => [
                    styles.avatarCircle,
                    { backgroundColor: colors.pacific },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.avatarText}>{initials}</Text>
                </Pressable>
              </View>
            </View>

            <Text accessibilityRole="header" style={styles.pageTitle}>
              Operasional Lab
            </Text>

            <View style={styles.chipRow}>
              <View style={styles.monoChip}>
                <Text style={styles.monoChipText} numberOfLines={1}>
                  {user.identifier}
                </Text>
              </View>

              <View style={styles.statusChip}>
                <View style={[styles.statusDot, { backgroundColor: colors.pacific }]} />
                <Text style={styles.statusChipText} numberOfLines={1}>
                  {metrics.ongoingCount} Berlangsung
                </Text>
              </View>
            </View>
          </View>

          {loading && metrics.totalLabs === 0 ? (
            <CardListSkeleton count={3} showActions={false} label="Memuat dashboard lab" />
          ) : error ? (
            <View
              style={[
                styles.panel,
                styles.emptyPanel,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
                Dashboard belum dapat dimuat
              </Text>
              <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
                {error}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={retry}
                style={({ pressed }) => [
                  styles.retryBtn,
                  { backgroundColor: colors.balticSoft },
                  pressed && styles.pressed,
                ]}
              >
                <RefreshCw size={16} color={colors.baltic} strokeWidth={1.75} />
                <Text style={[styles.retryText, { color: colors.baltic }]}>
                  Muat ulang
                </Text>
              </Pressable>
            </View>
          ) : (
            <>
              {/* Ringkasan Cepat (Shortcut ke Kelompok Tampilan) */}
              <View
                style={[
                  styles.panel,
                  styles.summaryStrip,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setActiveView('status')}
                  style={({ pressed }) => [styles.summaryCol, pressed && styles.pressed]}
                >
                  <Text
                    style={[
                      styles.summaryLabel,
                      { color: activeView === 'status' ? colors.baltic : colors.textSecondary },
                    ]}
                  >
                    Lab aktif
                  </Text>
                  <Text style={[styles.summaryValue, { color: colors.textPrimary }]}>
                    {metrics.activeLabs}/{metrics.totalLabs}
                  </Text>
                </Pressable>

                <View style={[styles.verticalDivider, { backgroundColor: colors.border }]} />

                <Pressable
                  accessibilityRole="button"
                  onPress={() => setActiveView('schedule')}
                  style={({ pressed }) => [styles.summaryCol, pressed && styles.pressed]}
                >
                  <Text
                    style={[
                      styles.summaryLabel,
                      { color: activeView === 'schedule' ? colors.baltic : colors.textSecondary },
                    ]}
                  >
                    Sesi aktif
                  </Text>
                  <Text style={[styles.summaryValue, { color: colors.textPrimary }]}>
                    {metrics.ongoingCount}
                  </Text>
                  <Text style={[styles.summaryHint, { color: colors.textSubtle }]}>
                    {metrics.upcomingCount} mendatang
                  </Text>
                </Pressable>

                <View style={[styles.verticalDivider, { backgroundColor: colors.border }]} />

                <Pressable
                  accessibilityRole="button"
                  onPress={() => setActiveView('manage')}
                  style={({ pressed }) => [styles.summaryCol, pressed && styles.pressed]}
                >
                  <Text
                    style={[
                      styles.summaryLabel,
                      { color: activeView === 'manage' ? colors.baltic : colors.textSecondary },
                    ]}
                  >
                    Praktikan
                  </Text>
                  <Text style={[styles.summaryValue, { color: colors.textPrimary }]}>
                    {metrics.totalStudents}
                  </Text>
                </Pressable>
              </View>

              {/* Tab Kelompok Tampilan */}
              <View
                style={[
                  styles.viewBar,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                {VIEW_OPTIONS.map((option) => {
                  const active = activeView === option.value;
                  return (
                    <Pressable
                      key={option.value}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                      onPress={() => setActiveView(option.value)}
                      style={({ pressed }) => [
                        styles.viewSegment,
                        active && { backgroundColor: colors.baltic },
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.viewSegmentText,
                          {
                            color: active ? '#FCFCFA' : colors.textSecondary,
                            fontFamily: active ? FontFamily.sansBold : FontFamily.sansMedium,
                          },
                        ]}
                      >
                        {option.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {activeView === 'status' ? (
                <>
                  <SectionHeader
                    title="Status laboratorium"
                    count={metrics.labStatuses.length}
                    colors={colors}
                  />
                  {metrics.labStatuses.length === 0 ? (
                    <EmptyPanel
                      title="Belum ada master laboratorium"
                      body="Tambahkan laboratorium di Master Laboratorium untuk memantau status ruang"
                      colors={colors}
                    />
                  ) : (
                    <View
                      style={[
                        styles.panel,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      {metrics.labStatuses.map((lab, index) => {
                        const statusMeta = getLabStatusMeta(lab.operationalStatus, colors);
                        return (
                          <View
                            key={lab.labId}
                            style={[
                              styles.ledgerRow,
                              index > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                            ]}
                          >
                            <View style={styles.dotCol}>
                              <View
                                style={[styles.statusDot, { backgroundColor: statusMeta.dotColor }]}
                              />
                            </View>
                            <View style={styles.rowMain}>
                              <Text
                                style={[styles.rowTitle, { color: colors.textPrimary }]}
                                numberOfLines={1}
                              >
                                {lab.labName}
                              </Text>
                              <Text
                                style={[styles.rowMeta, { color: colors.textSecondary }]}
                                numberOfLines={1}
                              >
                                {lab.activeSessionTitle
                                  ? `${lab.building} · ${lab.activeSessionTitle} (${lab.activeSessionTime ?? '-'})`
                                  : `${lab.building} · Tidak ada sesi aktif`}
                              </Text>
                            </View>
                            <Text style={[styles.rowStatusText, { color: statusMeta.textColor }]}>
                              {statusMeta.label}
                            </Text>
                          </View>
                        );
                      })}
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => router.push(APP_ROUTES.MASTER_LAB as never)}
                        style={({ pressed }) => [
                          styles.panelFooterLink,
                          { borderTopColor: colors.border },
                          pressed && styles.pressed,
                        ]}
                      >
                        <Text style={[styles.panelFooterLinkText, { color: colors.baltic }]}>
                          Atur di Master Laboratorium
                        </Text>
                        <ChevronRight size={16} color={colors.baltic} strokeWidth={1.75} />
                      </Pressable>
                    </View>
                  )}
                </>
              ) : activeView === 'schedule' ? (
                metrics.ongoingSessions.length === 0 && metrics.upcomingSessions.length === 0 ? (
                  <>
                    <SectionHeader
                      title="Jadwal aktif & mendatang"
                      count={0}
                      colors={colors}
                    />
                    <EmptyPanel
                      title="Tidak ada sesi berlangsung atau terjadwal"
                      body="Sesi praktikum yang dibuka atau dijadwalkan akan muncul di sini"
                      colors={colors}
                    />
                  </>
                ) : (
                  <>
                    {metrics.ongoingSessions.length > 0 ? (
                      <>
                        <SectionHeader
                          title="Sedang berlangsung"
                          count={metrics.ongoingSessions.length}
                          colors={colors}
                        />
                        <SessionListPanel
                          sessions={metrics.ongoingSessions}
                          colors={colors}
                          onSelect={(sessionId) =>
                            router.push({
                              pathname: '/schedule/[sessionId]',
                              params: { sessionId },
                            })
                          }
                        />
                      </>
                    ) : null}

                    {metrics.upcomingSessions.length > 0 ? (
                      <>
                        <SectionHeader
                          title="Terjadwal mendatang"
                          count={metrics.upcomingSessions.length}
                          colors={colors}
                        />
                        <SessionListPanel
                          sessions={metrics.upcomingSessions}
                          colors={colors}
                          onSelect={(sessionId) =>
                            router.push({
                              pathname: '/schedule/[sessionId]',
                              params: { sessionId },
                            })
                          }
                        />
                      </>
                    ) : null}
                  </>
                )
              ) : activeView === 'report' ? (
                <>
                  <View style={styles.periodSectionHeader}>
                    <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
                      Laporan periode
                    </Text>
                    <Text style={[styles.periodSubtitle, { color: colors.textSecondary }]}>
                      Menyaring kas denda dan riwayat sesi
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.periodBar,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    {PERIOD_OPTIONS.map((option) => {
                      const active = period === option.value;
                      return (
                        <Pressable
                          key={option.value}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          onPress={() => setPeriod(option.value)}
                          style={({ pressed }) => [
                            styles.periodSegment,
                            active && { backgroundColor: colors.pacific },
                            pressed && styles.pressed,
                          ]}
                        >
                          <Text
                            style={[
                              styles.periodText,
                              {
                                color: active ? '#FCFCFA' : colors.textSecondary,
                                fontFamily: active ? FontFamily.sansBold : FontFamily.sansMedium,
                              },
                            ]}
                          >
                            {option.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {/* Signature Moment: Kas Denda + Proportion Bar + Link Riwayat */}
                  <View
                    style={[
                      styles.panel,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <View style={styles.financeBody}>
                      <View style={styles.financeHeader}>
                        <Text style={[styles.financeTitle, { color: colors.textPrimary }]}>
                          Kas denda · {metrics.periodLabel}
                        </Text>
                        <Text style={[styles.financeCounts, { color: colors.textSecondary }]}>
                          {financialSummary.paidCount} lunas · {financialSummary.unpaidCount} belum
                        </Text>
                      </View>

                      <View style={styles.financeHero}>
                        <Text style={[styles.financePrimaryValue, { color: colors.textPrimary }]}>
                          {formatRupiah(financialSummary.totalCollected)}
                        </Text>
                        <Text style={[styles.financePrimaryLabel, { color: colors.textSecondary }]}>
                          Terkumpul
                        </Text>
                      </View>

                      <View style={[styles.proportionTrack, { backgroundColor: colors.surfaceMuted }]}>
                        {totalVolume > 0 ? (
                          <>
                            {financialSummary.totalCollected > 0 ? (
                              <View
                                style={[
                                  styles.proportionSegment,
                                  {
                                    flex: financialSummary.totalCollected,
                                    backgroundColor: colors.pacific,
                                  },
                                ]}
                              />
                            ) : null}
                            {unpaidTotal > 0 ? (
                              <View
                                style={[
                                  styles.proportionSegment,
                                  {
                                    flex: unpaidTotal,
                                    backgroundColor: colors.rosy,
                                  },
                                ]}
                              />
                            ) : null}
                            {financialSummary.totalWaived > 0 ? (
                              <View
                                style={[
                                  styles.proportionSegment,
                                  {
                                    flex: financialSummary.totalWaived,
                                    backgroundColor: colors.baltic,
                                  },
                                ]}
                              />
                            ) : null}
                          </>
                        ) : null}
                      </View>

                      <View style={styles.legendRow}>
                        <View style={styles.legendItem}>
                          <View style={styles.legendLabelRow}>
                            <View style={[styles.statusDot, { backgroundColor: colors.pacific }]} />
                            <Text style={[styles.legendLabel, { color: colors.textSecondary }]}>
                              Terkumpul
                            </Text>
                          </View>
                          <Text style={[styles.legendValue, { color: colors.textPrimary }]}>
                            {formatRupiah(financialSummary.totalCollected)}
                          </Text>
                        </View>

                        <View style={styles.legendItem}>
                          <View style={styles.legendLabelRow}>
                            <View style={[styles.statusDot, { backgroundColor: colors.rosy }]} />
                            <Text style={[styles.legendLabel, { color: colors.textSecondary }]}>
                              Belum bayar
                            </Text>
                          </View>
                          <Text style={[styles.legendValue, { color: colors.textPrimary }]}>
                            {formatRupiah(unpaidTotal)}
                          </Text>
                        </View>

                        <View style={styles.legendItem}>
                          <View style={styles.legendLabelRow}>
                            <View style={[styles.statusDot, { backgroundColor: colors.baltic }]} />
                            <Text style={[styles.legendLabel, { color: colors.textSecondary }]}>
                              Dibebaskan
                            </Text>
                          </View>
                          <Text style={[styles.legendValue, { color: colors.textPrimary }]}>
                            {formatRupiah(financialSummary.totalWaived)}
                          </Text>
                        </View>
                      </View>
                    </View>

                    <Pressable
                      accessibilityRole="button"
                      onPress={() => router.push(APP_ROUTES.PAYMENT_HISTORY as never)}
                      style={({ pressed }) => [
                        styles.panelFooterLink,
                        { borderTopColor: colors.border },
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text style={[styles.panelFooterLinkText, { color: colors.baltic }]}>
                        Lihat riwayat lengkap
                      </Text>
                      <ChevronRight size={16} color={colors.baltic} strokeWidth={1.75} />
                    </Pressable>
                  </View>

                  <SectionHeader
                    title={`Catatan denda (${metrics.periodLabel})`}
                    count={financialSummary.filteredFines.length}
                    colors={colors}
                  />
                  {recentFines.length === 0 ? (
                    <EmptyPanel
                      title={`Belum ada catatan denda pada ${metrics.periodLabel.toLowerCase()}`}
                      body="Tagihan keterlambatan dan status pelunasan akan tercatat di sini"
                      colors={colors}
                    />
                  ) : (
                    <View
                      style={[
                        styles.panel,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      {recentFines.map((fine, index) => {
                        const fineMeta = getFineStatusMeta(fine.status, colors);
                        return (
                          <View
                            key={fine.id}
                            style={[
                              styles.ledgerRow,
                              index > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                            ]}
                          >
                            <View style={styles.rowMain}>
                              <Text
                                style={[styles.rowTitle, { color: colors.textPrimary }]}
                                numberOfLines={1}
                              >
                                {fine.studentName} · {fine.studentIdentifier}
                              </Text>
                              <Text
                                style={[styles.rowMeta, { color: colors.textSecondary }]}
                                numberOfLines={1}
                              >
                                {fine.sessionTitle} · {fine.minutesLate} mnt
                              </Text>
                            </View>
                            <View style={styles.rowRightStack}>
                              <Text style={[styles.rowAmount, { color: colors.textPrimary }]}>
                                {formatRupiah(fine.amount)}
                              </Text>
                              <Text style={[styles.rowStatusSub, { color: fineMeta.textColor }]}>
                                {fineMeta.label}
                              </Text>
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  )}

                  <SectionHeader
                    title={`Riwayat kegiatan (${metrics.periodLabel})`}
                    count={metrics.historySessions.length}
                    colors={colors}
                  />
                  {recentHistory.length === 0 ? (
                    <EmptyPanel
                      title={`Belum ada riwayat sesi pada ${metrics.periodLabel.toLowerCase()}`}
                      body="Ubah rentang waktu di atas untuk melihat riwayat periode lainnya"
                      colors={colors}
                    />
                  ) : (
                    <View
                      style={[
                        styles.panel,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      {recentHistory.map((session, index) => (
                        <View
                          key={session.id}
                          style={[
                            styles.ledgerRow,
                            index > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                          ]}
                        >
                          <View style={styles.rowMain}>
                            <Text
                              style={[styles.rowTitle, { color: colors.textPrimary }]}
                              numberOfLines={1}
                            >
                              {session.title}
                            </Text>
                            <Text
                              style={[styles.rowMeta, { color: colors.textSecondary }]}
                              numberOfLines={1}
                            >
                              {session.locationName ?? session.location}
                            </Text>
                          </View>
                          <Text style={[styles.rowMonoRight, { color: colors.textSubtle }]}>
                            {formatSessionDate(session.startsAt)}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}
                </>
              ) : (
                <>
                  <SectionHeader
                    title="Kelola data & anggota"
                    count={MANAGEMENT_ACTIONS.length}
                    colors={colors}
                  />
                  <View
                    style={[
                      styles.panel,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    {MANAGEMENT_ACTIONS.map((action, index) => (
                      <Pressable
                        key={action.key}
                        accessibilityRole="button"
                        onPress={() => router.push(action.route as never)}
                        style={({ pressed }) => [
                          styles.ledgerRow,
                          index > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                          pressed && styles.pressed,
                        ]}
                      >
                        <View style={styles.rowMain}>
                          <Text style={[styles.rowTitle, { color: colors.textPrimary }]}>
                            {action.title}
                          </Text>
                          <Text
                            style={[styles.rowMeta, { color: colors.textSecondary }]}
                            numberOfLines={1}
                          >
                            {action.subtitle}
                          </Text>
                        </View>
                        <ChevronRight size={16} color={colors.textSubtle} strokeWidth={1.75} />
                      </Pressable>
                    ))}
                  </View>
                </>
              )}
            </>
          )}
        </View>
      </ScrollView>

      <NotificationsBottomSheet
        visible={notificationsVisible}
        onClose={() => setNotificationsVisible(false)}
      />
    </View>
  );
}

function SessionListPanel({
  sessions,
  colors,
  onSelect,
}: {
  sessions: DashboardSessionInput[];
  colors: ThemeColors;
  onSelect: (sessionId: string) => void;
}) {
  return (
    <View
      style={[
        styles.panel,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      {sessions.map((session, index) => {
        const isOpen = session.status === 'open';
        return (
          <Pressable
            key={session.id}
            accessibilityRole="button"
            onPress={() => onSelect(session.id)}
            style={({ pressed }) => [
              styles.ledgerRow,
              index > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
              pressed && styles.pressed,
            ]}
          >
            <View style={styles.dotCol}>
              <View
                style={[
                  styles.statusDot,
                  { backgroundColor: isOpen ? colors.rosy : colors.pacific },
                ]}
              />
            </View>
            <View style={styles.rowMain}>
              <Text style={[styles.rowTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                {session.title}
              </Text>
              <Text style={[styles.rowMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                {session.locationName ?? session.location} · {formatSessionDate(session.startsAt)}
              </Text>
            </View>
            <View style={styles.rowRightCluster}>
              <Text style={[styles.rowMonoRight, { color: colors.textSecondary }]}>
                {formatSessionTime(session.startsAt)}–{formatSessionTime(session.endsAt)}
              </Text>
              <ChevronRight size={16} color={colors.textSubtle} strokeWidth={1.75} />
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function SectionHeader({
  title,
  count,
  colors,
}: {
  title: string;
  count: number;
  colors: ThemeColors;
}) {
  return (
    <View style={styles.sectionHeader}>
      <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{title}</Text>
      <Text style={[styles.sectionCount, { color: colors.textSecondary }]}>{count}</Text>
    </View>
  );
}

function EmptyPanel({
  title,
  body,
  colors,
}: {
  title: string;
  body: string;
  colors: ThemeColors;
}) {
  return (
    <View
      style={[
        styles.panel,
        styles.emptyPanel,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>{title}</Text>
      <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>{body}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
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
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 20,
  },
  scrollContent: {
    paddingBottom: 112,
  },
  bodyContainer: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 12,
  },
  headerCard: {
    borderRadius: 24,
    padding: 16,
    gap: 12,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  backPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(252, 252, 250, 0.16)',
    borderRadius: 999,
    paddingLeft: 8,
    paddingRight: 12,
    height: 32,
  },
  backPillText: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 12,
    lineHeight: 16,
    color: '#FCFCFA',
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  bellBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(252, 252, 250, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadDot: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  avatarCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 13,
    color: '#FCFCFA',
  },
  pageTitle: {
    fontFamily: FontFamily.displayBold,
    fontSize: 22,
    lineHeight: 28,
    color: '#FCFCFA',
  },
  chipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  monoChip: {
    backgroundColor: 'rgba(13, 35, 54, 0.28)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  monoChipText: {
    fontFamily: FontFamily.monoMedium,
    fontSize: 11,
    color: '#BCE8F2',
    fontVariant: ['tabular-nums'],
  },
  statusChip: {
    backgroundColor: 'rgba(252, 252, 250, 0.14)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusChipText: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 11,
    color: '#FCFCFA',
    fontVariant: ['tabular-nums'],
  },
  viewBar: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  viewSegment: {
    flex: 1,
    height: 36,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  viewSegmentText: {
    fontSize: 12,
  },
  periodSectionHeader: {
    marginTop: 4,
    gap: 2,
  },
  periodSubtitle: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 12,
  },
  periodBar: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  periodSegment: {
    flex: 1,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  periodText: {
    fontSize: 13,
  },
  panel: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  summaryStrip: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: 12,
  },
  summaryCol: {
    flex: 1,
    paddingHorizontal: 12,
    gap: 4,
  },
  verticalDivider: {
    width: 1,
  },
  summaryLabel: {
    fontFamily: FontFamily.sansMedium,
    fontSize: 12,
  },
  summaryValue: {
    fontFamily: FontFamily.displayBold,
    fontSize: 20,
    lineHeight: 24,
    fontVariant: ['tabular-nums'],
  },
  summaryHint: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 11,
  },
  financeBody: {
    padding: 16,
    gap: 12,
  },
  financeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  financeTitle: {
    fontFamily: FontFamily.sansBold,
    fontSize: 14,
  },
  financeCounts: {
    fontFamily: FontFamily.monoMedium,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  financeHero: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  },
  financePrimaryValue: {
    fontFamily: FontFamily.displayBold,
    fontSize: 24,
    lineHeight: 28,
    fontVariant: ['tabular-nums'],
  },
  financePrimaryLabel: {
    fontFamily: FontFamily.sansMedium,
    fontSize: 12,
  },
  proportionTrack: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    flexDirection: 'row',
    gap: 2,
  },
  proportionSegment: {
    height: '100%',
  },
  legendRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  legendItem: {
    flex: 1,
    gap: 4,
  },
  legendLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendLabel: {
    fontFamily: FontFamily.sansMedium,
    fontSize: 11,
  },
  legendValue: {
    fontFamily: FontFamily.monoMedium,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  panelFooterLink: {
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  panelFooterLinkText: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 13,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  sectionTitle: {
    fontFamily: FontFamily.sansBold,
    fontSize: 14,
  },
  sectionCount: {
    fontFamily: FontFamily.monoMedium,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  ledgerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  dotCol: {
    width: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowMain: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 14,
  },
  rowMeta: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 12,
  },
  rowStatusText: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 12,
  },
  rowRightCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  rowMonoRight: {
    fontFamily: FontFamily.monoMedium,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  rowRightStack: {
    alignItems: 'flex-end',
    gap: 2,
  },
  rowAmount: {
    fontFamily: FontFamily.monoMedium,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  rowStatusSub: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 11,
  },
  emptyPanel: {
    padding: 16,
    gap: 4,
    alignItems: 'flex-start',
  },
  emptyTitle: {
    fontFamily: FontFamily.sansBold,
    fontSize: 14,
  },
  emptyBody: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 13,
    lineHeight: 18,
  },
  retryBtn: {
    marginTop: 8,
    height: 36,
    borderRadius: 12,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  retryText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 13,
  },
  pressed: {
    opacity: 0.72,
  },
});
