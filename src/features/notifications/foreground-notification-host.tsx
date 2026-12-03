import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { Bell, X } from 'lucide-react-native';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors, FontFamily, MaxContentWidth, Radius } from '@/constants/theme';
import { useAuth } from '@/features/auth';
import { subscribeAllFines, subscribeStudentFines } from '@/features/fines';
import { useAssistantLeaveRequests, useLeave } from '@/features/leave';
import { shouldShowRoleTabBar } from '@/features/navigation';
import { normalizeTransactionDoc } from '@/features/payments/payment-history-service';
import { usePracticum } from '@/features/practicum';
import type { PracticumSession } from '@/features/practicum/types';
import { db } from '@/lib/firebase';
import type { FineRecord, LeaveRequest, PaymentTransaction, UserRole } from '@/types';

import {
  dismissForegroundEvent,
  FOREGROUND_NOTIFICATION_DURATION_MS,
  getAslabFineEvents,
  getLeaveEvents,
  getSessionEvents,
  getStudentFineEvents,
  getStudentPaymentEvents,
  type ForegroundEvent,
} from './foreground-events';

export function ForegroundNotificationHost({ role }: { role: UserRole }) {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { classes, sessions, loadingClasses, loadingSessions, classesError, sessionsError } = usePracticum({
    classes: role !== 'aslab',
    sessions: role === 'student',
  });
  const { requests, loading: loadingLeaves, error: leaveError } = useLeave();
  const classIds = useMemo(() => classes.map((item) => item.id), [classes]);
  const classKey = [...classIds].sort().join(',');
  const assistantLeaves = useAssistantLeaveRequests(classIds, undefined, role === 'assistant');
  const previousSessions = useRef<{ key: string; items: PracticumSession[] } | null>(null);
  const previousLeaves = useRef<{ key: string; items: LeaveRequest[] } | null>(null);
  const previousFines = useRef<FineRecord[] | null>(null);
  const previousStudentFines = useRef<FineRecord[] | null>(null);
  const previousStudentPayments = useRef<PaymentTransaction[] | null>(null);
  const [queue, setQueue] = useState<ForegroundEvent[]>([]);

  useEffect(() => {
    if (role !== 'student' || loadingSessions || sessionsError) return;
    const previous = previousSessions.current;
    previousSessions.current = { key: classKey, items: sessions };
    if (previous?.key === classKey && AppState.currentState === 'active') {
      const events = getSessionEvents(previous.items, sessions);
      if (events.length) setQueue((current) => [...current, ...events]);
    }
  }, [classKey, loadingSessions, role, sessions, sessionsError]);

  useEffect(() => {
    if (role === 'aslab') return;
    const ready = role === 'assistant'
      ? !loadingClasses && !classesError && !assistantLeaves.loading && !assistantLeaves.error
      : !loadingLeaves && !leaveError;
    if (!ready) return;
    const items = role === 'assistant' ? assistantLeaves.requests : requests;
    const key = role === 'assistant' ? classKey : 'student';
    const previous = previousLeaves.current;
    previousLeaves.current = { key, items };
    if (previous?.key === key && AppState.currentState === 'active') {
      const events = getLeaveEvents(previous.items, items, role);
      if (events.length) setQueue((current) => [...current, ...events]);
    }
  }, [assistantLeaves.error, assistantLeaves.loading, assistantLeaves.requests, classKey, classesError, leaveError, loadingClasses, loadingLeaves, requests, role]);

  useEffect(() => {
    if (role !== 'aslab') {
      previousFines.current = null;
      return undefined;
    }
    return subscribeAllFines((next) => {
      const previous = previousFines.current;
      previousFines.current = next;
      if (previous !== null && AppState.currentState === 'active') {
        const events = getAslabFineEvents(previous, next);
        if (events.length) setQueue((current) => [...current, ...events]);
      }
    });
  }, [role]);

  useEffect(() => {
    if (role !== 'student' || !user?.uid) {
      previousStudentFines.current = null;
      previousStudentPayments.current = null;
      return undefined;
    }
    const unsubFines = subscribeStudentFines(user.uid, (next) => {
      const previous = previousStudentFines.current;
      previousStudentFines.current = next;
      if (previous !== null && AppState.currentState === 'active') {
        const events = getStudentFineEvents(previous, next);
        if (events.length) setQueue((current) => [...current, ...events]);
      }
    });
    const unsubTx = onSnapshot(
      query(collection(db, 'paymentTransactions'), where('studentId', '==', user.uid)),
      (snapshot) => {
        const next = snapshot.docs
          .map((snap) => normalizeTransactionDoc(snap.id, snap.data()))
          .filter((item): item is PaymentTransaction => item !== null);
        const previous = previousStudentPayments.current;
        previousStudentPayments.current = next;
        if (previous !== null && AppState.currentState === 'active') {
          const events = getStudentPaymentEvents(previous, next);
          if (events.length) setQueue((current) => [...current, ...events]);
        }
      },
      () => undefined,
    );
    return () => {
      unsubFines();
      unsubTx();
    };
  }, [role, user?.uid]);

  const event = queue[0];

  useEffect(() => {
    if (!event) return;
    const timer = setTimeout(() => {
      setQueue((current) => dismissForegroundEvent(current, event));
    }, FOREGROUND_NOTIFICATION_DURATION_MS);
    return () => clearTimeout(timer);
  }, [event]);

  if (!event) return null;
  const dismiss = () => setQueue((current) => dismissForegroundEvent(current, event));
  const dockVisible = shouldShowRoleTabBar(role, pathname);
  const bottomOffset = dockVisible ? Math.max(insets.bottom, 10) + 86 : Math.max(insets.bottom, 16);
  return (
    <View pointerEvents="box-none" style={[styles.container, { bottom: bottomOffset }]}>
      <View style={styles.card} accessibilityRole="alert">
        <Bell size={20} color={Colors.light.baltic} />
        <Pressable accessibilityRole="button" onPress={() => { dismiss(); if (event.sessionId) router.push({ pathname: event.route, params: { sessionId: event.sessionId } } as never); else router.push(event.route as never); }} style={styles.content}>
          <Text style={styles.title}>{event.title}</Text>
          <Text style={styles.message}>{event.body}</Text>
          <Text style={styles.link}>Ketuk untuk melihat</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Tutup notifikasi" onPress={dismiss} hitSlop={10}>
          <X size={20} color={Colors.light.textSecondary} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { position: 'absolute', left: 12, right: 12, zIndex: 100, alignItems: 'center' },
  card: { width: '100%', maxWidth: MaxContentWidth, flexDirection: 'row', gap: 10, padding: 14, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.light.border, backgroundColor: Colors.light.surface, elevation: 8, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  content: { flex: 1, gap: 3 },
  title: { fontFamily: FontFamily.sansBold, color: Colors.light.textPrimary, fontSize: 14 },
  message: { fontFamily: FontFamily.sansRegular, color: Colors.light.textSecondary, fontSize: 12.5, lineHeight: 18 },
  link: { fontFamily: FontFamily.sansSemiBold, color: Colors.light.baltic, fontSize: 11.5 },
});
