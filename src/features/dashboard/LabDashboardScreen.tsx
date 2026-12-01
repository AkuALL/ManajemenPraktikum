import { useRouter } from 'expo-router';
import {
  Activity,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  Receipt,
  RefreshCw,
  Users,
  Wallet,
} from 'lucide-react-native';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AppHeader, getFirstName } from '@/components/ui/app-header';
import { CardListSkeleton } from '@/components/ui/skeleton';
import { Colors, FontFamily, MaxContentWidth } from '@/constants/theme';
import { useAuth } from '@/features/auth';
import { APP_ROUTES } from '@/features/navigation';
import {
  formatSessionDate,
  formatSessionTime,
} from '@/features/practicum';
import { useColorScheme } from '@/hooks/use-color-scheme';
import type { FineStatus } from '@/types';

import type { DashboardPeriod, LabOperationalStatus } from './period-filter';
import { useLabDashboard } from './use-lab-dashboard';

const PERIOD_OPTIONS: { value: DashboardPeriod; label: string }[] = [
  { value: 'day', label: 'Hari' },
  { value: 'week', label: 'Minggu' },
  { value: 'month', label: 'Bulan' },
];

function formatRupiah(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `Rp ${safe.toLocaleString('id-ID')}`;
}

function getLabStatusBadge(
  status: LabOperationalStatus,
  colors: (typeof Colors)['light'] | (typeof Colors)['dark'],
): { label: string; bg: string; fg: string } {
  switch (status) {
    case 'ongoing':
      return { label: 'Berlangsung', bg: colors.rosySoft, fg: colors.rosy };
    case 'scheduled':
      return { label: 'Terjadwal', bg: colors.pacificSoft, fg: colors.pacificDark };
    case 'inactive':
      return { label: 'Nonaktif', bg: colors.surfaceMuted, fg: colors.textSubtle };
    default:
      return { label: 'Siaga', bg: colors.balticSoft, fg: colors.baltic };
  }
}

function getFineStatusBadge(
  status: FineStatus,
  colors: (typeof Colors)['light'] | (typeof Colors)['dark'],
): { label: string; bg: string; fg: string } {
  switch (status) {
    case 'paid':
      return { label: 'Lunas', bg: colors.pacificSoft, fg: colors.pacificDark };
    case 'waived':
      return { label: 'Dibebaskan', bg: colors.balticSoft, fg: colors.baltic };
    case 'pending':
      return { label: 'Menunggu', bg: colors.surfaceMuted, fg: colors.textSecondary };
    case 'failed':
      return { label: 'Gagal', bg: colors.rosySoft, fg: colors.rosy };
    default:
      return { label: 'Belum Bayar', bg: colors.rosySoft, fg: colors.rosy };
  }
}

export function LabDashboardScreen() {
  const router = useRouter();
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const { user } = useAuth();
  const { period, setPeriod, metrics, loading, error, retry } = useLabDashboard();

  const { financialSummary } = metrics;

  if (user?.role !== 'aslab') {
    return (
      <View style={[styles.guard, { backgroundColor: colors.background }]}>
        <Text style={[styles.guardTitle, { color: colors.textPrimary }]}>
          Halaman tidak tersedia
        </Text>
        <Text style={[styles.guardBody, { color: colors.textSecondary }]}>
          Dashboard Laboratorium hanya tersedia secara eksklusif untuk Asisten Lab (Aslab).
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <AppHeader
          eyebrow="Dashboard Keberlangsungan Lab"
          title={`Hai, ${getFirstName(user.displayName)}`}
          monoBadge={user.identifier}
          statusBadge={`${metrics.ongoingCount} Berlangsung`}
        />

        <View style={styles.bodyContainer}>
          {/* Filter Rentang Waktu */}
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
                    styles.periodChip,
                    {
                      backgroundColor: active ? colors.baltic : 'transparent',
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text
                    style={[
                      styles.periodChipText,
                      { color: active ? '#FCFCFA' : colors.textSecondary },
                    ]}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {loading && metrics.totalLabs === 0 ? (
            <CardListSkeleton count={3} showActions={false} label="Memuat dashboard lab" />
          ) : error ? (
            <View
              style={[
                styles.stateCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.stateTitle, { color: colors.textPrimary }]}>
                Dashboard belum dapat dimuat
              </Text>
              <Text style={[styles.stateBody, { color: colors.textSecondary }]}>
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
                <RefreshCw size={14} color={colors.baltic} />
                <Text style={[styles.retryText, { color: colors.baltic }]}>Muat Ulang</Text>
              </Pressable>
            </View>
          ) : (
            <>
              {/* Kartu Metrik Utama */}
              <View style={styles.metricsGrid}>
                <MetricCard
                  icon={<Building2 size={17} color={colors.pacificDark} />}
                  iconBg={colors.pacificSoft}
                  label="Lab Aktif"
                  value={`${metrics.activeLabs}/${metrics.totalLabs}`}
                  hint="Total master lab"
                  colors={colors}
                />
                <MetricCard
                  icon={<Users size={17} color={colors.baltic} />}
                  iconBg={colors.balticSoft}
                  label="Praktikan"
                  value={String(metrics.totalStudents)}
                  hint="Terdaftar di kelas"
                  colors={colors}
                />
                <MetricCard
                  icon={<Activity size={17} color={colors.rosy} />}
                  iconBg={colors.rosySoft}
                  label="Sesi Aktif"
                  value={String(metrics.ongoingCount)}
                  hint={`${metrics.upcomingCount} mendatang`}
                  colors={colors}
                />
                <MetricCard
                  icon={<Wallet size={17} color={colors.pacificDark} />}
                  iconBg={colors.pacificSoft}
                  label={`Kas Denda (${metrics.periodLabel})`}
                  value={formatRupiah(financialSummary.totalCollected)}
                  hint={`${financialSummary.paidCount} lunas · ${financialSummary.unpaidCount} belum`}
                  colors={colors}
                />
              </View>

              {/* Status Setiap Laboratorium */}
              <SectionHeader
                title="Status Laboratorium"
                count={metrics.labStatuses.length}
                colors={colors}
              />
              {metrics.labStatuses.length === 0 ? (
                <EmptySectionCard
                  title="Belum ada master laboratorium"
                  body="Tambahkan laboratorium di menu Master Lab untuk mulai memantau status."
                  colors={colors}
                />
              ) : (
                <View style={styles.stack}>
                  {metrics.labStatuses.map((lab) => {
                    const badge = getLabStatusBadge(lab.operationalStatus, colors);
                    return (
                      <View
                        key={lab.labId}
                        style={[
                          styles.card,
                          { backgroundColor: colors.surface, borderColor: colors.border },
                        ]}
                      >
                        <View style={styles.cardHeaderRow}>
                          <View style={styles.cardTitleWrap}>
                            <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                              {lab.labName}
                            </Text>
                            <Text style={[styles.cardSub, { color: colors.textSubtle }]}>
                              {lab.building}
                            </Text>
                          </View>
                          <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                            <Text style={[styles.badgeText, { color: badge.fg }]}>
                              {badge.label}
                            </Text>
                          </View>
                        </View>
                        <View style={[styles.metaStrip, { backgroundColor: colors.background }]}>
                          <Clock size={13} color={colors.textSecondary} />
                          <Text
                            style={[styles.metaText, { color: colors.textSecondary }]}
                            numberOfLines={1}
                          >
                            {lab.activeSessionTitle
                              ? `${lab.activeSessionTitle} (${lab.activeSessionTime ?? '-'})`
                              : 'Tidak ada sesi aktif saat ini'}
                          </Text>
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}

              {/* Jadwal Berlangsung & Mendatang */}
              <SectionHeader
                title="Jadwal Berlangsung & Mendatang"
                count={metrics.ongoingSessions.length + metrics.upcomingSessions.length}
                colors={colors}
              />
              <Pressable accessibilityRole="button" onPress={() => router.push(APP_ROUTES.SCHEDULE)}
                style={({ pressed }) => [
                  styles.scheduleLink, { backgroundColor: colors.pacificSoft, borderColor: colors.pacificLight },
                  pressed && styles.pressed,
                ]}>
                <CalendarClock size={16} color={colors.pacificDark} />
                <Text style={[styles.scheduleLinkLabel, { color: colors.pacificDark }]}>Lihat Semua Sesi</Text>
              </Pressable>
              {metrics.ongoingSessions.length === 0 && metrics.upcomingSessions.length === 0 ? (
                <EmptySectionCard
                  title="Tidak ada sesi berlangsung atau terjadwal"
                  body="Jadwal praktikum yang dibuka atau dijadwalkan akan muncul di sini secara real-time."
                  colors={colors}
                />
              ) : (
                <View style={styles.stack}>
                  {[...metrics.ongoingSessions, ...metrics.upcomingSessions]
                    .slice(0, 6)
                    .map((session) => {
                      const isOpen = session.status === 'open';
                      return (
                        <Pressable
                          key={session.id}
                          accessibilityRole="button"
                          onPress={() =>
                            router.push({
                              pathname: '/schedule/[sessionId]',
                              params: { sessionId: session.id },
                            })
                          }
                          style={({ pressed }) => [
                            styles.card,
                            { backgroundColor: colors.surface, borderColor: colors.border },
                            pressed && styles.pressed,
                          ]}
                        >
                          <View style={styles.cardHeaderRow}>
                            <View style={styles.cardTitleWrap}>
                              <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                                {session.title}
                              </Text>
                              <Text style={[styles.cardSub, { color: colors.textSecondary }]}>
                                {session.locationName ?? session.location} ·{' '}
                                {formatSessionDate(session.startsAt)}
                              </Text>
                            </View>
                            <View
                              style={[
                                styles.badge,
                                {
                                  backgroundColor: isOpen ? colors.rosySoft : colors.pacificSoft,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.badgeText,
                                  { color: isOpen ? colors.rosy : colors.pacificDark },
                                ]}
                              >
                                {isOpen ? 'Berlangsung' : 'Mendatang'}
                              </Text>
                            </View>
                          </View>
                          <View style={[styles.metaStrip, { backgroundColor: colors.background }]}>
                            <CalendarClock size={13} color={colors.textSecondary} />
                            <Text style={[styles.metaText, { color: colors.textSecondary }]}>
                              {formatSessionTime(session.startsAt)} –{' '}
                              {formatSessionTime(session.endsAt)}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    })}
                </View>
              )}

              {/* Riwayat Kegiatan Lab (Tersaring Periode) */}
              <SectionHeader
                title={`Riwayat Kegiatan (${metrics.periodLabel})`}
                count={metrics.historySessions.length}
                colors={colors}
              />
              {metrics.historySessions.length === 0 ? (
                <EmptySectionCard
                  title={`Belum ada riwayat sesi pada ${metrics.periodLabel.toLowerCase()}`}
                  body="Ubah filter rentang waktu (Hari / Minggu / Bulan) untuk melihat riwayat sebelumnya."
                  colors={colors}
                />
              ) : (
                <View style={styles.stack}>
                  {metrics.historySessions.slice(0, 6).map((session) => (
                    <View
                      key={session.id}
                      style={[
                        styles.card,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <View style={styles.cardHeaderRow}>
                        <View style={styles.cardTitleWrap}>
                          <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                            {session.title}
                          </Text>
                          <Text style={[styles.cardSub, { color: colors.textSubtle }]}>
                            {session.locationName ?? session.location} ·{' '}
                            {formatSessionDate(session.startsAt)}
                          </Text>
                        </View>
                        <View style={[styles.badge, { backgroundColor: colors.surfaceMuted }]}>
                          <CheckCircle2 size={12} color={colors.textSecondary} />
                          <Text style={[styles.badgeText, { color: colors.textSecondary }]}>
                            Selesai
                          </Text>
                        </View>
                      </View>
                    </View>
                  ))}
                </View>
              )}

              {/* Rekap Keuangan Hasil Denda */}
              <SectionHeader
                title={`Rekap Keuangan Denda (${metrics.periodLabel})`}
                count={financialSummary.filteredFines.length}
                colors={colors}
              />
              <View
                style={[
                  styles.card,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <View style={styles.financeRow}>
                  <FinanceStat
                    label="Terkumpul"
                    value={formatRupiah(financialSummary.totalCollected)}
                    color={colors.pacificDark}
                    colors={colors}
                  />
                  <FinanceStat
                    label="Belum Bayar"
                    value={formatRupiah(financialSummary.totalUnpaid + financialSummary.totalPending)}
                    color={colors.rosy}
                    colors={colors}
                  />
                  <FinanceStat
                    label="Dibebaskan"
                    value={formatRupiah(financialSummary.totalWaived)}
                    color={colors.baltic}
                    colors={colors}
                  />
                </View>
              </View>

              {financialSummary.filteredFines.length === 0 ? (
                <EmptySectionCard
                  title={`Belum ada catatan denda pada ${metrics.periodLabel.toLowerCase()}`}
                  body="Tagihan denda keterlambatan dan status pelunasan akan tampil di sini."
                  colors={colors}
                />
              ) : (
                <View style={styles.stack}>
                  {financialSummary.filteredFines.slice(0, 8).map((fine) => {
                    const badge = getFineStatusBadge(fine.status, colors);
                    return (
                      <View
                        key={fine.id}
                        style={[
                          styles.card,
                          { backgroundColor: colors.surface, borderColor: colors.border },
                        ]}
                      >
                        <View style={styles.cardHeaderRow}>
                          <View style={styles.cardTitleWrap}>
                            <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                              {fine.studentName} ({fine.studentIdentifier})
                            </Text>
                            <Text style={[styles.cardSub, { color: colors.textSubtle }]}>
                              {fine.sessionTitle} · Terlambat {fine.minutesLate} menit
                            </Text>
                          </View>
                          <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                            <Text style={[styles.badgeText, { color: badge.fg }]}>
                              {badge.label}
                            </Text>
                          </View>
                        </View>
                        <View style={styles.fineFooterRow}>
                          <View style={styles.fineAmountWrap}>
                            <Receipt size={13} color={colors.textSecondary} />
                            <Text style={[styles.fineAmount, { color: colors.textPrimary }]}>
                              {formatRupiah(fine.amount)}
                            </Text>
                          </View>
                          <Text style={[styles.fineDate, { color: colors.textSubtle }]}>
                            {formatSessionDate(fine.issuedAt)}
                          </Text>
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function MetricCard({
  icon,
  iconBg,
  label,
  value,
  hint,
  colors,
}: {
  icon: React.ReactNode;
  iconBg: string;
  label: string;
  value: string;
  hint: string;
  colors: (typeof Colors)['light'] | (typeof Colors)['dark'];
}) {
  return (
    <View
      style={[
        styles.metricCard,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <View style={[styles.metricIconWrap, { backgroundColor: iconBg }]}>{icon}</View>
      <Text style={[styles.metricLabel, { color: colors.textSubtle }]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[styles.metricValue, { color: colors.textPrimary }]} numberOfLines={1}>
        {value}
      </Text>
      <Text style={[styles.metricHint, { color: colors.textSecondary }]} numberOfLines={1}>
        {hint}
      </Text>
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
  colors: (typeof Colors)['light'] | (typeof Colors)['dark'];
}) {
  return (
    <View style={styles.sectionHeader}>
      <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{title}</Text>
      <View style={[styles.countPill, { backgroundColor: colors.surfaceMuted }]}>
        <Text style={[styles.countText, { color: colors.textSecondary }]}>{count}</Text>
      </View>
    </View>
  );
}

function EmptySectionCard({
  title,
  body,
  colors,
}: {
  title: string;
  body: string;
  colors: (typeof Colors)['light'] | (typeof Colors)['dark'];
}) {
  return (
    <View
      style={[
        styles.stateCard,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <Text style={[styles.stateTitle, { color: colors.textPrimary }]}>{title}</Text>
      <Text style={[styles.stateBody, { color: colors.textSecondary }]}>{body}</Text>
    </View>
  );
}

function FinanceStat({
  label,
  value,
  color,
  colors,
}: {
  label: string;
  value: string;
  color: string;
  colors: (typeof Colors)['light'] | (typeof Colors)['dark'];
}) {
  return (
    <View style={styles.financeStatItem}>
      <Text style={[styles.financeStatLabel, { color: colors.textSubtle }]}>{label}</Text>
      <Text style={[styles.financeStatValue, { color }]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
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
  scrollContent: { paddingBottom: 112, gap: 14 },
  bodyContainer: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: 14,
    gap: 12,
  },
  periodBar: {
    flexDirection: 'row',
    borderRadius: 16,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  periodChip: {
    flex: 1,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  periodChipText: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 13,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  metricCard: {
    flexBasis: '48%',
    flexGrow: 1,
    borderRadius: 18,
    borderWidth: 1,
    padding: 13,
    gap: 4,
  },
  metricIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  metricLabel: {
    fontFamily: FontFamily.sansMedium,
    fontSize: 11.5,
  },
  metricValue: {
    fontFamily: FontFamily.displayBold,
    fontSize: 19,
    lineHeight: 24,
    fontVariant: ['tabular-nums'],
  },
  metricHint: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 11,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  sectionTitle: {
    fontFamily: FontFamily.sansBold,
    fontSize: 14.5,
  },
  scheduleLink: {
    minHeight: 44, alignSelf: 'flex-start', alignItems: 'center', flexDirection: 'row', gap: 8,
    borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 7,
  },
  scheduleLinkLabel: { fontFamily: FontFamily.sansSemiBold, fontSize: 13, flexShrink: 1 },
  countPill: {
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  countText: {
    fontFamily: FontFamily.monoMedium,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  stack: {
    gap: 9,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 9,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardTitleWrap: {
    flex: 1,
    gap: 2,
  },
  cardTitle: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 14,
  },
  cardSub: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 12,
  },
  badge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  badgeText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 11,
  },
  metaStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  metaText: {
    flex: 1,
    fontFamily: FontFamily.sansRegular,
    fontSize: 12,
  },
  financeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
  },
  financeStatItem: {
    flex: 1,
    gap: 3,
  },
  financeStatLabel: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 11,
  },
  financeStatValue: {
    fontFamily: FontFamily.sansBold,
    fontSize: 13.5,
    fontVariant: ['tabular-nums'],
  },
  fineFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fineAmountWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  fineAmount: {
    fontFamily: FontFamily.monoMedium,
    fontSize: 12.5,
    fontVariant: ['tabular-nums'],
  },
  fineDate: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 11.5,
  },
  stateCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 6,
    alignItems: 'flex-start',
  },
  stateTitle: {
    fontFamily: FontFamily.sansBold,
    fontSize: 14,
  },
  stateBody: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 12.5,
    lineHeight: 18,
  },
  retryBtn: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  retryText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 12.5,
  },
  pressed: {
    opacity: 0.78,
  },
});
