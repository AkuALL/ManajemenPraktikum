import { useRouter } from 'expo-router';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  Receipt,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { SubScreenHeader } from '@/components/ui/app-header';
import { CardListSkeleton } from '@/components/ui/skeleton';
import { Colors, FontFamily, MaxContentWidth, Radius } from '@/constants/theme';
import { useAuth } from '@/features/auth';
import { APP_ROUTES } from '@/features/navigation';
import { formatSessionDate, formatSessionTime } from '@/features/practicum';
import { useColorScheme } from '@/hooks/use-color-scheme';
import type {
  FineRecord,
  FineStatus,
  PaymentTransaction,
  PaymentTransactionStatus,
} from '@/types';

import { formatRupiah, subscribePersistentPaymentHistory } from './payment-history-service';
import { syncLateAttendanceFines } from '@/features/fines';

type StatusFilter = 'all' | PaymentTransactionStatus;

const FILTER_TABS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'Semua' },
  { value: 'success', label: 'Berhasil' },
  { value: 'pending', label: 'Menunggu' },
  { value: 'failed', label: 'Gagal' },
];

function getTxBadge(
  status: PaymentTransactionStatus,
  colors: (typeof Colors)['light'] | (typeof Colors)['dark'],
): { label: string; bg: string; fg: string } {
  switch (status) {
    case 'success':
      return { label: 'Berhasil', bg: colors.pacificSoft, fg: colors.pacificDark };
    case 'failed':
      return { label: 'Gagal', bg: colors.rosySoft, fg: colors.rosy };
    default:
      return { label: 'Menunggu', bg: colors.surfaceMuted, fg: colors.textSecondary };
  }
}

function getFineBadge(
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

export function PaymentHistoryScreen() {
  const router = useRouter();
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const { user } = useAuth();

  const [filter, setFilter] = useState<StatusFilter>('all');
  const [fines, setFines] = useState<FineRecord[]>([]);
  const [transactions, setTransactions] = useState<PaymentTransaction[]>([]);
  const [fromCache, setFromCache] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    if (!user?.uid || (user.role !== 'student' && user.role !== 'aslab')) {
      return undefined;
    }

    const unsubscribe = subscribePersistentPaymentHistory({
      userId: user.uid,
      isAssistant: user.role === 'aslab',
      onUpdate: (data) => {
        setFines(data.fines);
        setTransactions(data.transactions);
        setFromCache(data.fromCache);
        setError(null);
        setLoading(false);
      },
      onError: (message) => {
        setError(message);
        setLoading(false);
      },
    });

    return unsubscribe;
  }, [refreshTick, user?.role, user?.uid]);

  useEffect(() => {
    if (!user?.uid || user.role !== 'student') return;
    void syncLateAttendanceFines({
      uid: user.uid,
      displayName: user.displayName,
      identifier: user.identifier,
    });
  }, [user?.displayName, user?.identifier, user?.role, user?.uid, refreshTick]);

  const isLoading = Boolean(user?.uid) && loading;

  const filteredTransactions = useMemo(() => {
    if (filter === 'all') return transactions;
    return transactions.filter((tx) => tx.transactionStatus === filter);
  }, [filter, transactions]);

  const fineById = useMemo(() => {
    const map = new Map<string, FineRecord>();
    fines.forEach((f) => map.set(f.id, f));
    return map;
  }, [fines]);

  const unpaidFinesCount = useMemo(
    () =>
      fines.filter(
        (f) => f.status === 'unpaid' || f.status === 'pending' || f.status === 'failed',
      ).length,
    [fines],
  );

  const totalPaidAmount = useMemo(
    () =>
      transactions
        .filter((tx) => tx.transactionStatus === 'success')
        .reduce((sum, tx) => sum + tx.grossAmount, 0),
    [transactions],
  );

  if (user?.role !== 'student' && user?.role !== 'aslab') {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <SubScreenHeader
          backLabel="Kembali"
          onBack={() =>
            router.canGoBack()
              ? router.back()
              : router.replace(APP_ROUTES.HOME as never)
          }
          title="Riwayat Pembayaran"
          subtitle="Halaman tidak tersedia untuk peran ini."
        />
        <View style={styles.bodyContainer}>
          <View
            style={[
              styles.stateCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.stateTitle, { color: colors.textPrimary }]}>
              Akses ditolak
            </Text>
            <Text style={[styles.stateBody, { color: colors.textSecondary }]}>
              Riwayat pembayaran & denda hanya tersedia untuk Praktikan dan Asisten Laboratorium.
            </Text>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <SubScreenHeader
          backLabel="Kembali"
          onBack={() =>
            router.canGoBack()
              ? router.back()
              : router.replace(
                  (user.role === 'aslab'
                    ? APP_ROUTES.DASHBOARD
                    : APP_ROUTES.STUDENT_ATTENDANCE) as never,
                )
          }
          title="Riwayat Pembayaran"
          subtitle="Catatan transaksi denda praktikum yang tersimpan persisten."
          rightBadgeLabel={fromCache ? 'Mode Cache' : `${transactions.length} Transaksi`}
          rightBadgeTone={fromCache ? 'mono' : 'pacific'}
        />

        <View style={styles.bodyContainer}>
          {/* Ringkasan Singkat */}
          <View style={styles.summaryRow}>
            <View
              style={[
                styles.summaryCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.summaryLabel, { color: colors.textSubtle }]}>
                Total Dibayar
              </Text>
              <Text style={[styles.summaryValue, { color: colors.pacificDark }]}>
                {formatRupiah(totalPaidAmount)}
              </Text>
            </View>
            <View
              style={[
                styles.summaryCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.summaryLabel, { color: colors.textSubtle }]}>
                Tagihan Aktif
              </Text>
              <Text
                style={[
                  styles.summaryValue,
                  { color: unpaidFinesCount > 0 ? colors.rosy : colors.textPrimary },
                ]}
              >
                {unpaidFinesCount} Denda
              </Text>
            </View>
          </View>

          {/* Filter Status Transaksi */}
          <View
            style={[
              styles.filterBar,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            {FILTER_TABS.map((tab) => {
              const active = filter === tab.value;
              return (
                <Pressable
                  key={tab.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setFilter(tab.value)}
                  style={({ pressed }) => [
                    styles.filterChip,
                    { backgroundColor: active ? colors.baltic : 'transparent' },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text
                    style={[
                      styles.filterText,
                      { color: active ? '#FCFCFA' : colors.textSecondary },
                    ]}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {isLoading && transactions.length === 0 && fines.length === 0 ? (
            <CardListSkeleton count={3} showActions={false} label="Memuat riwayat pembayaran" />
          ) : error && transactions.length === 0 && fines.length === 0 ? (
            <View
              style={[
                styles.stateCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.stateTitle, { color: colors.textPrimary }]}>
                Riwayat belum dapat dimuat
              </Text>
              <Text style={[styles.stateBody, { color: colors.textSecondary }]}>
                {error}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setLoading(true);
                  setError(null);
                  setRefreshTick((prev) => prev + 1);
                }}
                style={({ pressed }) => [
                  styles.retryBtn,
                  { backgroundColor: colors.balticSoft },
                  pressed && styles.pressed,
                ]}
              >
                <RefreshCw size={14} color={colors.baltic} />
                <Text style={[styles.retryText, { color: colors.baltic }]}>Coba Lagi</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
                Riwayat Transaksi ({filteredTransactions.length})
              </Text>

              {filteredTransactions.length === 0 ? (
                <View
                  style={[
                    styles.stateCard,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.stateTitle, { color: colors.textPrimary }]}>
                    Belum ada transaksi pembayaran
                  </Text>
                  <Text style={[styles.stateBody, { color: colors.textSecondary }]}>
                    Riwayat pembayaran denda akan tercatat di sini dan tetap tersimpan saat aplikasi ditutup.
                  </Text>
                </View>
              ) : (
                <View style={styles.stack}>
                  {filteredTransactions.map((tx) => {
                    const badge = getTxBadge(tx.transactionStatus, colors);
                    const linkedFine = fineById.get(tx.fineId);
                    return (
                      <View
                        key={tx.orderId}
                        style={[
                          styles.card,
                          { backgroundColor: colors.surface, borderColor: colors.border },
                        ]}
                      >
                        <View style={styles.cardHeader}>
                          <View style={styles.cardTitleWrap}>
                            <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                              {tx.sessionTitle}
                            </Text>
                            <Text style={[styles.monoOrder, { color: colors.textSubtle }]}>
                              {tx.orderId}
                            </Text>
                          </View>
                          <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                            {tx.transactionStatus === 'success' ? (
                              <CheckCircle2 size={12} color={badge.fg} />
                            ) : tx.transactionStatus === 'failed' ? (
                              <XCircle size={12} color={badge.fg} />
                            ) : (
                              <Clock size={12} color={badge.fg} />
                            )}
                            <Text style={[styles.badgeText, { color: badge.fg }]}>
                              {badge.label}
                            </Text>
                          </View>
                        </View>

                        <View style={[styles.detailGrid, { backgroundColor: colors.background }]}>
                          <DetailRow
                            label="Nominal"
                            value={formatRupiah(tx.grossAmount)}
                            colors={colors}
                            mono
                          />
                          <DetailRow
                            label="Waktu Transaksi"
                            value={`${formatSessionDate(tx.updatedAt)} · ${formatSessionTime(tx.updatedAt)}`}
                            colors={colors}
                          />
                          {linkedFine ? (
                            <DetailRow
                              label="Tanggal Tagihan"
                              value={formatSessionDate(linkedFine.issuedAt)}
                              colors={colors}
                            />
                          ) : null}
                          {tx.paymentType ? (
                            <DetailRow
                              label="Metode"
                              value={tx.paymentType.toUpperCase()}
                              colors={colors}
                            />
                          ) : null}
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}

              <Text style={[styles.sectionTitle, { color: colors.textPrimary, marginTop: 6 }]}>
                Daftar Tagihan Denda ({fines.length})
              </Text>

              {fines.length === 0 ? (
                <View
                  style={[
                    styles.stateCard,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <ShieldCheck size={18} color={colors.pacificDark} />
                  <Text style={[styles.stateTitle, { color: colors.textPrimary }]}>
                    Tidak ada tagihan denda
                  </Text>
                  <Text style={[styles.stateBody, { color: colors.textSecondary }]}>
                    Presensi tepat waktu selama grace period tidak menimbulkan tagihan denda.
                  </Text>
                </View>
              ) : (
                <View style={styles.stack}>
                  {fines.map((fine) => {
                    const badge = getFineBadge(fine.status, colors);
                    return (
                      <View
                        key={fine.id}
                        style={[
                          styles.card,
                          { backgroundColor: colors.surface, borderColor: colors.border },
                        ]}
                      >
                        <View style={styles.cardHeader}>
                          <View style={styles.cardTitleWrap}>
                            <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                              {fine.sessionTitle}
                            </Text>
                            <Text style={[styles.cardSub, { color: colors.textSubtle }]}>
                              Terlambat {fine.minutesLate} menit · {formatSessionDate(fine.issuedAt)}
                            </Text>
                          </View>
                          <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                            <Text style={[styles.badgeText, { color: badge.fg }]}>
                              {badge.label}
                            </Text>
                          </View>
                        </View>

                        <View style={styles.fineBottomRow}>
                          <View style={styles.amountRow}>
                            <Receipt size={13} color={colors.textSecondary} />
                            <Text style={[styles.amountText, { color: colors.textPrimary }]}>
                              {formatRupiah(fine.amount)}
                            </Text>
                          </View>
                          {fine.isWaived && fine.waiveReason ? (
                            <Text style={[styles.waiveText, { color: colors.baltic }]} numberOfLines={1}>
                              {fine.waiveReason}
                            </Text>
                          ) : (fine.status === 'unpaid' || fine.status === 'failed' || fine.status === 'pending') &&
                            user?.role === 'student' ? (
                            <Pressable
                              accessibilityRole="button"
                              onPress={() =>
                                router.push({
                                  pathname: '/payments/checkout',
                                  params: { fineId: fine.id },
                                } as never)
                              }
                              style={({ pressed }) => [
                                styles.payBtn,
                                { backgroundColor: colors.baltic },
                                pressed && styles.pressed,
                              ]}
                            >
                              <CreditCard size={13} color="#FCFCFA" />
                              <Text style={styles.payBtnText}>
                                {fine.status === 'pending' ? 'Lanjutkan Bayar' : 'Bayar Sekarang'}
                              </Text>
                            </Pressable>
                          ) : null}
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

function DetailRow({
  label,
  value,
  colors,
  mono = false,
}: {
  label: string;
  value: string;
  colors: (typeof Colors)['light'] | (typeof Colors)['dark'];
  mono?: boolean;
}) {
  return (
    <View style={styles.detailRow}>
      <Text style={[styles.detailLabel, { color: colors.textSubtle }]}>{label}</Text>
      <Text
        style={[
          styles.detailValue,
          { color: colors.textPrimary },
          mono && styles.monoText,
        ]}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scrollContent: { paddingBottom: 112, gap: 14 },
  bodyContainer: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: 14,
    gap: 12,
  },
  summaryRow: {
    flexDirection: 'row',
    gap: 10,
  },
  summaryCard: {
    flex: 1,
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: 14,
    gap: 4,
  },
  summaryLabel: {
    fontFamily: FontFamily.sansMedium,
    fontSize: 11.5,
  },
  summaryValue: {
    fontFamily: FontFamily.displayBold,
    fontSize: 18,
    fontVariant: ['tabular-nums'],
  },
  filterBar: {
    flexDirection: 'row',
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  filterChip: {
    flex: 1,
    height: 34,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterText: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 12,
  },
  sectionTitle: {
    fontFamily: FontFamily.sansBold,
    fontSize: 14.5,
  },
  stack: { gap: 9 },
  card: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardTitleWrap: { flex: 1, gap: 2 },
  cardTitle: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 14,
  },
  cardSub: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 12,
  },
  monoOrder: {
    fontFamily: FontFamily.monoMedium,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  badge: {
    borderRadius: Radius.sm,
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
  detailGrid: {
    borderRadius: Radius.lg,
    padding: 10,
    gap: 5,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  detailLabel: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 12,
  },
  detailValue: {
    flex: 1,
    textAlign: 'right',
    fontFamily: FontFamily.sansMedium,
    fontSize: 12,
  },
  monoText: {
    fontFamily: FontFamily.monoMedium,
    fontVariant: ['tabular-nums'],
  },
  fineBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  amountText: {
    fontFamily: FontFamily.monoMedium,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  payBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: Radius.sm,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  payBtnText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 12,
    color: '#FCFCFA',
  },
  waiveText: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 11.5,
  },
  stateCard: {
    borderRadius: Radius.xl,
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
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  retryText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 12.5,
  },
  pressed: { opacity: 0.78 },
});
