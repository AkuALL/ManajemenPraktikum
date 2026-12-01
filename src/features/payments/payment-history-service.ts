import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  collection,
  onSnapshot,
  query,
  where,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';

import { normalizeFineDoc, parseTimestampToMs } from '@/features/fines';
import { db } from '@/lib/firebase';
import type {
  FineRecord,
  PaymentTransaction,
  PaymentTransactionStatus,
} from '@/types';

const CACHE_PREFIX = 'mp_payment_history_v1_';

export type CachedPaymentHistorySnapshot = {
  fines: FineRecord[];
  transactions: PaymentTransaction[];
  cachedAt: string;
};

export function formatRupiah(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `Rp ${safe.toLocaleString('id-ID')}`;
}

function getCacheKey(scopeKey: string): string {
  return `${CACHE_PREFIX}${scopeKey}`;
}

export function normalizeTransactionDoc(
  id: string,
  data: DocumentData,
): PaymentTransaction | null {
  if (typeof data.fineId !== 'string' || typeof data.studentId !== 'string') {
    return null;
  }

  const validStatuses: PaymentTransactionStatus[] = ['pending', 'success', 'failed'];
  const transactionStatus = validStatuses.includes(data.transactionStatus as PaymentTransactionStatus)
    ? (data.transactionStatus as PaymentTransactionStatus)
    : 'pending';

  const createdMs = parseTimestampToMs(data.createdAt);
  const updatedMs = parseTimestampToMs(data.updatedAt) ?? createdMs;

  return {
    orderId: typeof data.orderId === 'string' ? data.orderId : id,
    fineId: data.fineId,
    studentId: data.studentId,
    sessionTitle: typeof data.sessionTitle === 'string' ? data.sessionTitle : 'Sesi Praktikum',
    grossAmount:
      typeof data.grossAmount === 'number' && Number.isFinite(data.grossAmount)
        ? data.grossAmount
        : 0,
    paymentType: typeof data.paymentType === 'string' ? data.paymentType : null,
    transactionStatus,
    snapToken: typeof data.snapToken === 'string' ? data.snapToken : '',
    redirectUrl: typeof data.redirectUrl === 'string' ? data.redirectUrl : '',
    createdAt: createdMs !== null ? new Date(createdMs).toISOString() : new Date().toISOString(),
    updatedAt: updatedMs !== null ? new Date(updatedMs).toISOString() : new Date().toISOString(),
  };
}

export async function loadCachedPaymentHistory(
  scopeKey: string,
): Promise<CachedPaymentHistorySnapshot | null> {
  try {
    const raw = await AsyncStorage.getItem(getCacheKey(scopeKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedPaymentHistorySnapshot>;
    return {
      fines: Array.isArray(parsed.fines) ? parsed.fines : [],
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
      cachedAt: typeof parsed.cachedAt === 'string' ? parsed.cachedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function saveCachedPaymentHistory(
  scopeKey: string,
  snapshot: Omit<CachedPaymentHistorySnapshot, 'cachedAt'>,
): Promise<void> {
  try {
    const payload: CachedPaymentHistorySnapshot = {
      ...snapshot,
      cachedAt: new Date().toISOString(),
    };
    await AsyncStorage.setItem(getCacheKey(scopeKey), JSON.stringify(payload));
  } catch {
    // Abaikan kegagalan cache lokal agar alur utama tidak terganggu.
  }
}

/**
 * Berlangganan riwayat transaksi & tagihan denda secara real-time dengan cache persisten lokal.
 */
export function subscribePersistentPaymentHistory(input: {
  userId: string;
  isAssistant: boolean;
  onUpdate: (data: {
    fines: FineRecord[];
    transactions: PaymentTransaction[];
    fromCache: boolean;
    cachedAt: string | null;
  }) => void;
  onError: (message: string) => void;
}): Unsubscribe {
  const scopeKey = input.isAssistant ? 'all' : input.userId;
  let active = true;
  let latestFines: FineRecord[] = [];
  let latestTransactions: PaymentTransaction[] = [];
  let hasServerFines = false;
  let hasServerTx = false;

  void loadCachedPaymentHistory(scopeKey).then((cached) => {
    if (!active || !cached || (hasServerFines && hasServerTx)) return;
    latestFines = cached.fines;
    latestTransactions = cached.transactions;
    input.onUpdate({
      fines: cached.fines,
      transactions: cached.transactions,
      fromCache: true,
      cachedAt: cached.cachedAt,
    });
  });

  const finesQuery = input.isAssistant
    ? collection(db, 'fines')
    : query(collection(db, 'fines'), where('studentId', '==', input.userId));

  const txQuery = input.isAssistant
    ? collection(db, 'paymentTransactions')
    : query(collection(db, 'paymentTransactions'), where('studentId', '==', input.userId));

  const emitSynced = (fromCache: boolean) => {
    if (!active) return;
    input.onUpdate({
      fines: latestFines,
      transactions: latestTransactions,
      fromCache,
      cachedAt: new Date().toISOString(),
    });
    if (hasServerFines || hasServerTx) {
      void saveCachedPaymentHistory(scopeKey, {
        fines: latestFines,
        transactions: latestTransactions,
      });
    }
  };

  const unsubFines = onSnapshot(
    finesQuery,
    { includeMetadataChanges: true },
    (snapshot) => {
      const fromCache = snapshot.metadata.fromCache;
      if (fromCache && snapshot.empty && latestFines.length > 0) {
        return;
      }
      if (!fromCache) {
        hasServerFines = true;
      }
      latestFines = snapshot.docs
        .map((snap) => normalizeFineDoc(snap.id, snap.data()))
        .filter((item): item is FineRecord => item !== null)
        .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
      emitSynced(fromCache);
    },
    () => {
      input.onError('Riwayat denda tidak dapat disinkronkan dari server.');
    },
  );

  const unsubTx = onSnapshot(
    txQuery,
    { includeMetadataChanges: true },
    (snapshot) => {
      const fromCache = snapshot.metadata.fromCache;
      if (fromCache && snapshot.empty && latestTransactions.length > 0) {
        return;
      }
      if (!fromCache) {
        hasServerTx = true;
      }
      latestTransactions = snapshot.docs
        .map((snap) => normalizeTransactionDoc(snap.id, snap.data()))
        .filter((item): item is PaymentTransaction => item !== null)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      emitSynced(fromCache);
    },
    () => {
      input.onError('Riwayat pembayaran tidak dapat disinkronkan dari server.');
    },
  );

  return () => {
    active = false;
    unsubFines();
    unsubTx();
  };
}
