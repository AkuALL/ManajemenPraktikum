import { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, type DocumentData } from 'firebase/firestore';

import { parseTimestampToMs, subscribeAllFines } from '@/features/fines';
import { useLabs } from '@/features/labs/firestore-labs';
import { usePracticum } from '@/features/practicum';
import { db } from '@/lib/firebase';
import type { FineRecord, PaymentTransaction, PaymentTransactionStatus } from '@/types';

import {
  computeDashboardMetrics,
  type DashboardMetrics,
  type DashboardPeriod,
} from './period-filter';

export function normalizePaymentTransactionDoc(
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

export function useLabDashboard() {
  const { labs, loading: loadingLabs, error: labsError, retry: retryLabs } = useLabs();
  const {
    classes,
    sessions,
    loadingClasses,
    loadingSessions,
    classesError,
    sessionsError,
    retryData,
  } = usePracticum();

  const [period, setPeriod] = useState<DashboardPeriod>('week');
  const [fines, setFines] = useState<FineRecord[]>([]);
  const [transactions, setTransactions] = useState<PaymentTransaction[]>([]);
  const [labMembers, setLabMembers] = useState<{ role?: unknown; identifier?: unknown }[]>([]);
  const [loadingFinance, setLoadingFinance] = useState(true);
  const [finesError, setFinesError] = useState<string | null>(null);
  const [txError, setTxError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let finesLoaded = false;
    let txLoaded = false;
    const markReady = () => {
      if (finesLoaded && txLoaded) {
        setLoadingFinance(false);
      }
    };

    const unsubFines = subscribeAllFines(
      (records) => {
        setFines(records);
        setFinesError(null);
        finesLoaded = true;
        markReady();
      },
      (message) => {
        setFinesError(message);
        finesLoaded = true;
        markReady();
      },
    );

    const unsubTransactions = onSnapshot(
      collection(db, 'paymentTransactions'),
      (snapshot) => {
        const parsed = snapshot.docs
          .map((snap) => normalizePaymentTransactionDoc(snap.id, snap.data()))
          .filter((item): item is PaymentTransaction => item !== null)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        setTransactions(parsed);
        setTxError(null);
        txLoaded = true;
        markReady();
      },
      () => {
        setTxError('Riwayat transaksi pembayaran tidak dapat dimuat.');
        txLoaded = true;
        markReady();
      },
    );

    const unsubMembers = onSnapshot(
      collection(db, 'labMembers'),
      (snapshot) => {
        setLabMembers(
          snapshot.docs.map((snap) => {
            const data = snap.data();
            return { role: data.role, identifier: data.identifier };
          }),
        );
      },
      () => undefined,
    );

    return () => {
      unsubFines();
      unsubTransactions();
      unsubMembers();
    };
  }, [refreshTick]);

  const retry = useCallback(() => {
    setLoadingFinance(true);
    setFinesError(null);
    setTxError(null);
    retryLabs();
    retryData();
    setRefreshTick((prev) => prev + 1);
  }, [retryData, retryLabs]);

  const metrics: DashboardMetrics = useMemo(
    () =>
      computeDashboardMetrics({
        labs,
        sessions,
        classes,
        labMembers,
        fines,
        transactions,
        period,
      }),
    [classes, fines, labMembers, labs, period, sessions, transactions],
  );

  const loading = loadingLabs || loadingClasses || loadingSessions || loadingFinance;
  const financeError = finesError ?? txError;
  const error = labsError ?? classesError ?? sessionsError ?? financeError ?? null;

  return {
    period,
    setPeriod,
    metrics,
    loading,
    error,
    retry,
  };
}
