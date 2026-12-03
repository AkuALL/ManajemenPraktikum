import { useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  Receipt,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { SubScreenHeader } from '@/components/ui/app-header';
import { CardListSkeleton } from '@/components/ui/skeleton';
import { Colors, FontFamily, MaxContentWidth, Radius } from '@/constants/theme';
import { useAuth } from '@/features/auth';
import { normalizeFineDoc } from '@/features/fines';
import { APP_ROUTES } from '@/features/navigation';
import { formatSessionDate, formatSessionTime } from '@/features/practicum';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { db } from '@/lib/firebase';
import {
  createSnapTransaction,
  syncMidtransTransactionStatus,
} from '@/services/midtrans';
import type { FineRecord, FineStatus, PaymentTransaction } from '@/types';

import { formatRupiah, normalizeTransactionDoc } from './payment-history-service';

function getFineStatusInfo(
  status: FineStatus,
  colors: (typeof Colors)['light'] | (typeof Colors)['dark'],
): { label: string; bg: string; fg: string } {
  switch (status) {
    case 'paid':
      return { label: 'Lunas', bg: colors.pacificSoft, fg: colors.pacificDark };
    case 'waived':
      return { label: 'Dibebaskan', bg: colors.balticSoft, fg: colors.baltic };
    case 'pending':
      return { label: 'Menunggu Verifikasi', bg: colors.surfaceMuted, fg: colors.textSecondary };
    case 'failed':
      return { label: 'Gagal', bg: colors.rosySoft, fg: colors.rosy };
    default:
      return { label: 'Belum Bayar', bg: colors.rosySoft, fg: colors.rosy };
  }
}

export function MidtransCheckoutScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ fineId?: string }>();
  const fineId = typeof params.fineId === 'string' ? params.fineId.trim() : '';
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const { user } = useAuth();

  const [fine, setFine] = useState<FineRecord | null>(null);
  const [transactionState, setTransactionState] = useState<PaymentTransaction | null>(null);
  const [loadingFine, setLoadingFine] = useState(Boolean(fineId));
  const [loadError, setLoadError] = useState<string | null>(
    fineId ? null : 'ID tagihan denda tidak ditemukan.',
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [creatingSnap, setCreatingSnap] = useState(false);
  const [syncingStatus, setSyncingStatus] = useState(false);

  const txIdToWatch = fine?.transactionId?.trim() || '';
  const transaction =
    txIdToWatch && transactionState?.orderId === txIdToWatch ? transactionState : null;
  const activeOrderId = transaction?.orderId ?? (txIdToWatch || null);
  const awaitingReturnSyncRef = useRef(false);

  useEffect(() => {
    if (!fineId) return undefined;

    const unsubFine = onSnapshot(
      doc(db, 'fines', fineId),
      (snapshot) => {
        if (!snapshot.exists()) {
          setFine(null);
          setLoadError('Tagihan denda tidak ditemukan.');
        } else {
          const parsed = normalizeFineDoc(snapshot.id, snapshot.data());
          setFine(parsed);
          setLoadError(parsed ? null : 'Format data tagihan tidak valid.');
        }
        setLoadingFine(false);
      },
      () => {
        setLoadError('Tagihan denda tidak dapat dimuat.');
        setLoadingFine(false);
      },
    );

    return unsubFine;
  }, [fineId]);

  useEffect(() => {
    if (!txIdToWatch) {
      return undefined;
    }

    const unsubTx = onSnapshot(
      doc(db, 'paymentTransactions', txIdToWatch),
      (snapshot) => {
        if (!snapshot.exists()) {
          setTransactionState(null);
          return;
        }
        setTransactionState(normalizeTransactionDoc(snapshot.id, snapshot.data()));
      },
      () => {
        // Abaikan bila transaksi belum tersedia; snapshot fine tetap menjadi acuan utama.
      },
    );

    return unsubTx;
  }, [txIdToWatch]);

  const handleSyncStatus = useCallback(
    async (orderId: string, silent = false) => {
      if (!orderId || syncingStatus) return;
      setSyncingStatus(true);
      if (!silent) setActionError(null);
      try {
        await syncMidtransTransactionStatus(orderId);
      } catch (error) {
        if (!silent) {
          setActionError(
            error instanceof Error
              ? error.message
              : 'Gagal memeriksa status transaksi terbaru.',
          );
        }
      } finally {
        setSyncingStatus(false);
      }
    },
    [syncingStatus],
  );

  useEffect(() => {
    const triggerReturnSync = () => {
      if (awaitingReturnSyncRef.current && activeOrderId && fine?.status !== 'paid') {
        awaitingReturnSyncRef.current = false;
        void handleSyncStatus(activeOrderId, true);
      }
    };

    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        triggerReturnSync();
      }
    });

    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof document !== 'undefined') {
      const handleVisibility = () => {
        if (document.visibilityState === 'visible') {
          triggerReturnSync();
        }
      };
      window.addEventListener('focus', triggerReturnSync);
      document.addEventListener('visibilitychange', handleVisibility);
      return () => {
        sub.remove();
        window.removeEventListener('focus', triggerReturnSync);
        document.removeEventListener('visibilitychange', handleVisibility);
      };
    }

    return () => sub.remove();
  }, [activeOrderId, fine?.status, handleSyncStatus]);

  const openSnapBrowser = useCallback(
    async (redirectUrl: string, orderId: string) => {
      awaitingReturnSyncRef.current = true;
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        const popup = window.open(redirectUrl, '_blank', 'noopener,noreferrer');
        if (popup) {
          return;
        }
        await WebBrowser.openBrowserAsync(redirectUrl);
        return;
      }
      await WebBrowser.openBrowserAsync(redirectUrl, {
        presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
      });
      awaitingReturnSyncRef.current = false;
      await handleSyncStatus(orderId, true);
    },
    [handleSyncStatus],
  );

  const handlePayNow = useCallback(async () => {
    if (!fine || creatingSnap) return;
    setActionError(null);

    if (
      fine.status === 'pending' &&
      transaction?.transactionStatus === 'pending' &&
      transaction.redirectUrl
    ) {
      try {
        await openSnapBrowser(transaction.redirectUrl, transaction.orderId);
      } catch {
        setActionError('Halaman pembayaran Midtrans tidak dapat dibuka.');
      }
      return;
    }

    setCreatingSnap(true);
    try {
      const snap = await createSnapTransaction(fine.id);
      await openSnapBrowser(snap.redirectUrl, snap.orderId);
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : 'Gagal memulai pembayaran Midtrans Sandbox.',
      );
    } finally {
      setCreatingSnap(false);
    }
  }, [creatingSnap, fine, openSnapBrowser, transaction]);

  const isOwner = Boolean(user?.uid && fine && fine.studentId === user.uid);
  const badge = fine ? getFineStatusInfo(fine.status, colors) : null;

  if (user?.role !== 'student') {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <SubScreenHeader
          backLabel="Kembali"
          onBack={() =>
            router.canGoBack()
              ? router.back()
              : router.replace(
                  (user?.role === 'aslab' ? APP_ROUTES.DASHBOARD : APP_ROUTES.HOME) as never,
                )
          }
          title="Pembayaran Denda"
          subtitle="Halaman tidak tersedia untuk peran ini."
        />
        <View style={styles.bodyContainer}>
          <View
            style={[
              styles.stateCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <XCircle size={20} color={colors.rosy} />
            <Text style={[styles.stateTitle, { color: colors.textPrimary }]}>
              Akses ditolak
            </Text>
            <Text style={[styles.stateBody, { color: colors.textSecondary }]}>
              Pembayaran denda hanya dapat dilakukan oleh Praktikan.
            </Text>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <SubScreenHeader
          backLabel="Riwayat"
          onBack={() =>
            router.canGoBack()
              ? router.back()
              : router.replace(APP_ROUTES.PAYMENT_HISTORY as never)
          }
          title="Pembayaran Denda"
          subtitle="Checkout aman melalui Midtrans Sandbox dengan verifikasi server."
          rightBadgeLabel={badge?.label}
          rightBadgeTone={
            fine?.status === 'paid'
              ? 'pacific'
              : fine?.status === 'waived' || fine?.status === 'pending'
                ? 'mono'
                : 'rosy'
          }
        />

        <View style={styles.bodyContainer}>
          {loadingFine ? (
            <CardListSkeleton count={2} showActions={false} label="Memuat detail tagihan" />
          ) : loadError || !fine ? (
            <View
              style={[
                styles.stateCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <XCircle size={20} color={colors.rosy} />
              <Text style={[styles.stateTitle, { color: colors.textPrimary }]}>
                Tagihan tidak tersedia
              </Text>
              <Text style={[styles.stateBody, { color: colors.textSecondary }]}>
                {loadError ?? 'Data tagihan tidak ditemukan.'}
              </Text>
            </View>
          ) : (
            <>
              <View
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
                      {fine.studentName} · {fine.studentIdentifier}
                    </Text>
                  </View>
                  {badge ? (
                    <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                      <Text style={[styles.badgeText, { color: badge.fg }]}>{badge.label}</Text>
                    </View>
                  ) : null}
                </View>

                <View style={[styles.amountBox, { backgroundColor: colors.background }]}>
                  <View style={styles.amountRow}>
                    <Receipt size={16} color={colors.textSecondary} />
                    <Text style={[styles.amountLabel, { color: colors.textSecondary }]}>
                      Nominal Denda
                    </Text>
                  </View>
                  <Text style={[styles.amountValue, { color: colors.textPrimary }]}>
                    {formatRupiah(fine.amount)}
                  </Text>
                </View>

                <View style={[styles.detailGrid, { backgroundColor: colors.background }]}>
                  <InfoRow label="ID Tagihan" value={fine.id} colors={colors} mono />
                  <InfoRow
                    label="Keterlambatan"
                    value={`${fine.minutesLate} menit`}
                    colors={colors}
                  />
                  <InfoRow
                    label="Tanggal Terbit"
                    value={`${formatSessionDate(fine.issuedAt)} · ${formatSessionTime(fine.issuedAt)}`}
                    colors={colors}
                  />
                  {activeOrderId ? (
                    <InfoRow label="Order ID" value={activeOrderId} colors={colors} mono />
                  ) : null}
                  {transaction?.paymentType ? (
                    <InfoRow
                      label="Metode Bayar"
                      value={transaction.paymentType.toUpperCase()}
                      colors={colors}
                    />
                  ) : null}
                </View>
              </View>

              {fine.status === 'paid' ? (
                <View
                  style={[
                    styles.statusBanner,
                    { backgroundColor: colors.pacificSoft, borderColor: colors.pacificLight },
                  ]}
                >
                  <CheckCircle2 size={20} color={colors.pacificDark} />
                  <View style={styles.bannerCopy}>
                    <Text style={[styles.bannerTitle, { color: colors.pacificDark }]}>
                      Pembayaran Denda Lunas
                    </Text>
                    <Text style={[styles.bannerBody, { color: colors.textSecondary }]}>
                      {fine.paidAt
                        ? `Diverifikasi pada ${formatSessionDate(fine.paidAt)} pukul ${formatSessionTime(fine.paidAt)}.`
                        : 'Pembayaran telah diverifikasi oleh Midtrans dan dicatat ke riwayat.'}
                    </Text>
                  </View>
                </View>
              ) : fine.status === 'waived' || fine.isWaived ? (
                <View
                  style={[
                    styles.statusBanner,
                    { backgroundColor: colors.balticSoft, borderColor: colors.border },
                  ]}
                >
                  <ShieldCheck size={20} color={colors.baltic} />
                  <View style={styles.bannerCopy}>
                    <Text style={[styles.bannerTitle, { color: colors.baltic }]}>
                      Tagihan Denda Dibebaskan
                    </Text>
                    <Text style={[styles.bannerBody, { color: colors.textSecondary }]}>
                      {fine.waiveReason ?? 'Izin praktikum disetujui (excused absence).'}
                    </Text>
                  </View>
                </View>
              ) : (
                <>
                  {fine.status === 'pending' ? (
                    <View
                      style={[
                        styles.statusBanner,
                        { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
                      ]}
                    >
                      <Clock size={18} color={colors.textSecondary} />
                      <View style={styles.bannerCopy}>
                        <Text style={[styles.bannerTitle, { color: colors.textPrimary }]}>
                          Menunggu Konfirmasi Midtrans
                        </Text>
                        <Text style={[styles.bannerBody, { color: colors.textSecondary }]}>
                          Selesaikan transaksi pada halaman Midtrans Snap lalu periksa status bila belum berubah otomatis.
                        </Text>
                      </View>
                    </View>
                  ) : fine.status === 'failed' ? (
                    <View
                      style={[
                        styles.statusBanner,
                        { backgroundColor: colors.rosySoft, borderColor: colors.border },
                      ]}
                    >
                      <XCircle size={18} color={colors.rosy} />
                      <View style={styles.bannerCopy}>
                        <Text style={[styles.bannerTitle, { color: colors.rosy }]}>
                          Transaksi Sebelumnya Gagal / Kedaluwarsa
                        </Text>
                        <Text style={[styles.bannerBody, { color: colors.textSecondary }]}>
                          Anda dapat membuat transaksi pembayaran baru melalui tombol di bawah ini.
                        </Text>
                      </View>
                    </View>
                  ) : null}

                  {actionError ? (
                    <View
                      accessibilityRole="alert"
                      style={[
                        styles.errorCard,
                        { backgroundColor: colors.rosySoft, borderColor: colors.rosy },
                      ]}
                    >
                      <Text style={[styles.errorText, { color: colors.rosy }]}>{actionError}</Text>
                    </View>
                  ) : null}

                  {isOwner ? (
                    <View style={styles.actionsStack}>
                      <Pressable
                        accessibilityRole="button"
                        disabled={creatingSnap}
                        onPress={() => void handlePayNow()}
                        style={({ pressed }) => [
                          styles.primaryBtn,
                          { backgroundColor: colors.baltic },
                          (pressed || creatingSnap) && styles.pressed,
                        ]}
                      >
                        {creatingSnap ? (
                          <ActivityIndicator size="small" color="#FCFCFA" />
                        ) : (
                          <>
                            <CreditCard size={17} color="#FCFCFA" />
                            <Text style={styles.primaryBtnText}>
                              {fine.status === 'pending' && transaction?.redirectUrl
                                ? 'Lanjutkan Pembayaran Midtrans'
                                : 'Bayar via Midtrans Snap'}
                            </Text>
                            <ExternalLink size={14} color="#FCFCFA" />
                          </>
                        )}
                      </Pressable>

                      {activeOrderId ? (
                        <Pressable
                          accessibilityRole="button"
                          disabled={syncingStatus}
                          onPress={() => void handleSyncStatus(activeOrderId, false)}
                          style={({ pressed }) => [
                            styles.secondaryBtn,
                            { backgroundColor: colors.surface, borderColor: colors.border },
                            (pressed || syncingStatus) && styles.pressed,
                          ]}
                        >
                          {syncingStatus ? (
                            <ActivityIndicator size="small" color={colors.baltic} />
                          ) : (
                            <>
                              <RefreshCw size={15} color={colors.baltic} />
                              <Text style={[styles.secondaryBtnText, { color: colors.baltic }]}>
                                Periksa Status Pembayaran
                              </Text>
                            </>
                          )}
                        </Pressable>
                      ) : null}
                    </View>
                  ) : (
                    <View
                      style={[
                        styles.stateCard,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <Text style={[styles.stateBody, { color: colors.textSecondary }]}>
                        Pembayaran hanya dapat dilakukan oleh akun praktikan pemilik tagihan.
                      </Text>
                    </View>
                  )}
                </>
              )}

              <Pressable
                accessibilityRole="button"
                onPress={() => router.replace('/payments/history' as never)}
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.secondaryBtnText, { color: colors.textPrimary }]}>
                  Lihat Semua Riwayat Pembayaran
                </Text>
              </Pressable>
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function InfoRow({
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
        numberOfLines={2}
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
  card: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: 15,
    gap: 12,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardTitleWrap: { flex: 1, gap: 3 },
  cardTitle: {
    fontFamily: FontFamily.sansBold,
    fontSize: 15.5,
  },
  cardSub: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 12.5,
  },
  badge: {
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 11,
  },
  amountBox: {
    borderRadius: Radius.lg,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  amountLabel: {
    fontFamily: FontFamily.sansMedium,
    fontSize: 13,
  },
  amountValue: {
    fontFamily: FontFamily.displayBold,
    fontSize: 19,
    fontVariant: ['tabular-nums'],
  },
  detailGrid: {
    borderRadius: Radius.lg,
    padding: 10,
    gap: 6,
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
  statusBanner: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  bannerCopy: {
    flex: 1,
    gap: 3,
  },
  bannerTitle: {
    fontFamily: FontFamily.sansBold,
    fontSize: 13.5,
  },
  bannerBody: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 12.5,
    lineHeight: 18,
  },
  errorCard: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: 12,
  },
  errorText: {
    fontFamily: FontFamily.sansMedium,
    fontSize: 12.5,
    lineHeight: 18,
  },
  actionsStack: {
    gap: 10,
  },
  primaryBtn: {
    minHeight: 48,
    borderRadius: Radius.md,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 14,
    color: '#FCFCFA',
  },
  secondaryBtn: {
    minHeight: 44,
    borderRadius: Radius.md,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secondaryBtnText: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 13,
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
  pressed: { opacity: 0.78 },
});
