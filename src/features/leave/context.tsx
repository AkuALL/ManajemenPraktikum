import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { useAuth } from '@/features/auth';
import { buildLeaveRequestDocId, type AIAnalysisResult, type LeaveAttachment, type LeaveRequest, type SessionSummary } from '@/types';

import { saveLeaveAttachment, type LeaveAttachmentMeta } from './attachment-store';
import { uploadLeaveAttachment } from './attachment-upload';
import { requestLeaveAnalysis, requestLeaveSentiment } from './classify-leave-reason';
import { firestoreLeaveAdapter } from './firestore-adapter';
import {
  isLeaveEligibleStatus,
  LeavePortError,
  validateLeaveReason,
  type LeavePort,
} from './port';
import { needsLeaveSentimentAnalysis, tryAnalyzeLeaveWithEdom } from './sentiment';

type LeaveSnapshot = {
  studentId: string;
  requests: LeaveRequest[];
  error: string | null;
  fromCache: boolean;
  resolved: boolean;
};

type SubmitLeaveResult =
  | { ok: true; request: LeaveRequest }
  | { ok: false; message: string };

export type LeaveReviewNotificationMeta = {
  studentId?: string;
  sessionId?: string;
  classId?: string;
  sessionTitle?: string;
};

type LeaveContextValue = {
  requests: LeaveRequest[];
  loading: boolean;
  error: string | null;
  fromCache: boolean;
  newRequestBlockedMessage: string | null;
  submitLeave: (
    session: SessionSummary,
    reason: string,
    attachment?: LeaveAttachmentMeta | null,
  ) => Promise<SubmitLeaveResult>;
  analyzeLeave: (leaveRequestId: string) => Promise<AIAnalysisResult>;
  reviewLeave: (
    leaveRequestId: string,
    decision: 'approved' | 'rejected',
    reviewNote?: string,
    notificationMeta?: LeaveReviewNotificationMeta,
  ) => Promise<void>;
  retry: () => void;
};

type LeaveContextInternal = LeaveContextValue & {
  registerConsumer: () => () => void;
};

const LeaveContext = createContext<LeaveContextInternal | undefined>(undefined);

export function LeaveProvider({
  children,
  port = firestoreLeaveAdapter,
}: {
  children: ReactNode;
  port?: LeavePort;
}) {
  const { status, user } = useAuth();
  const [snapshot, setSnapshot] = useState<LeaveSnapshot | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [consumerCount, setConsumerCount] = useState(0);

  const registerConsumer = useCallback(() => {
    setConsumerCount((count) => count + 1);
    return () => {
      setConsumerCount((count) => Math.max(0, count - 1));
    };
  }, []);

  const studentId = status === 'authenticated' && user?.role === 'student' ? user.uid : null;
  const hasConsumers = consumerCount > 0;
  const active = snapshot?.studentId === studentId ? snapshot : null;
  const loading = Boolean(studentId) && !active?.resolved;
  const newRequestBlockedMessage = loading
    ? 'Memeriksa status izin…'
    : active?.error
      ? 'Status izin gagal dimuat. Coba lagi.'
      : active?.fromCache
        ? 'Sambungkan ke internet untuk memeriksa status izin.'
        : null;

  useEffect(() => {
    if (!studentId || !hasConsumers) return;

    return port.subscribeStudentLeaveRequests(
      studentId,
      (requests, meta) => {
        setSnapshot({
          studentId,
          requests,
          fromCache: meta.fromCache,
          error: null,
          resolved: true,
        });
      },
      (error) => {
        setSnapshot((current) => ({
          studentId,
          requests: current?.studentId === studentId ? current.requests : [],
          fromCache: false,
          error: error.message,
          resolved: true,
        }));
      },
    );
  }, [hasConsumers, port, retryTick, studentId]);

  const submitLeave = useCallback(
    async (
      session: SessionSummary,
      reason: string,
      attachment?: LeaveAttachmentMeta | null,
    ): Promise<SubmitLeaveResult> => {
      if (!user || user.role !== 'student') {
        return { ok: false, message: 'Hanya Praktikan yang dapat mengajukan izin.' };
      }
      if (!isLeaveEligibleStatus(session.status)) {
        return { ok: false, message: 'Izin hanya dapat diajukan sebelum sesi selesai.' };
      }
      const validationError = validateLeaveReason(reason);
      if (validationError) return { ok: false, message: validationError };

      if (
        active?.requests.some((item) => item.sessionId === session.id)
      ) {
        return { ok: false, message: 'Izin untuk sesi ini sudah pernah diajukan.' };
      }
      if (newRequestBlockedMessage) return { ok: false, message: newRequestBlockedMessage };

      let uploadedAttachment: LeaveAttachment | undefined;
      if (attachment) {
        try {
          const leaveId = buildLeaveRequestDocId(session.id, user.uid);
          uploadedAttachment = await uploadLeaveAttachment({
            leaveId,
            studentId: user.uid,
            attachment,
          });
        } catch (error) {
          return {
            ok: false,
            message:
              error instanceof Error && error.message
                ? error.message
                : 'Lampiran izin gagal diunggah. Silakan coba lagi.',
          };
        }
      }

      const sentimentAnalysis = tryAnalyzeLeaveWithEdom(reason);
      try {
        const request = await port.createLeaveRequest({
          session,
          user,
          reason,
          sentimentAnalysis,
          attachment: uploadedAttachment,
        });
        setSnapshot((current) => {
          if (current?.studentId !== user.uid ||
              current.requests.some((item) => item.sessionId === request.sessionId)) return current;
          return { ...current, requests: [request, ...current.requests] };
        });
        if (uploadedAttachment && attachment) {
          saveLeaveAttachment(
            { sessionId: session.id, userId: user.uid, leaveId: request.id },
            {
              ...attachment,
              ...uploadedAttachment,
              uri: uploadedAttachment.url,
            },
          );
        }
        if (needsLeaveSentimentAnalysis(sentimentAnalysis)) {
          void requestLeaveSentiment(request.id).catch(() => undefined);
        }
        void requestLeaveAnalysis(request.id).catch(() => undefined);
        return { ok: true, request };
      } catch (error) {
        return {
          ok: false,
          message:
            error instanceof LeavePortError || error instanceof Error
              ? error.message
              : 'Pengajuan izin tidak dapat disimpan.',
        };
      }
    },
    [active, newRequestBlockedMessage, port, user],
  );

  const analyzeLeave = useCallback(
    async (leaveRequestId: string) => {
      if (user?.role !== 'assistant') {
        throw new LeavePortError('forbidden', 'Hanya Asisten yang dapat mengulang analisis izin.');
      }
      return requestLeaveAnalysis(leaveRequestId);
    },
    [user?.role],
  );

  const reviewLeave = useCallback(
    async (
      leaveRequestId: string,
      decision: 'approved' | 'rejected',
      reviewNote?: string,
      _notificationMeta?: LeaveReviewNotificationMeta,
    ) => {
      if (!user || user.role !== 'assistant') {
        throw new LeavePortError('forbidden', 'Hanya Asisten yang dapat memutuskan izin.');
      }
      await port.reviewLeaveRequest(leaveRequestId, user.uid, decision, reviewNote);


    },
    [port, user],
  );

  const retry = useCallback(() => {
    setSnapshot((current) => current ? { ...current, error: null, resolved: false } : current);
    setRetryTick((tick) => tick + 1);
  }, []);

  const value = useMemo<LeaveContextInternal>(
    () => ({
      requests: active?.requests ?? [],
      loading,
      error: active?.error ?? null,
      fromCache: active?.fromCache ?? false,
      newRequestBlockedMessage,
      submitLeave,
      analyzeLeave,
      reviewLeave,
      retry,
      registerConsumer,
    }),
    [
      active,
      analyzeLeave,
      loading,
      newRequestBlockedMessage,
      registerConsumer,
      retry,
      reviewLeave,
      submitLeave,
    ],
  );

  return <LeaveContext.Provider value={value}>{children}</LeaveContext.Provider>;
}

export function useLeave(): LeaveContextValue {
  const context = useContext(LeaveContext);
  if (!context) throw new Error('useLeave must be used within a LeaveProvider.');
  const { registerConsumer } = context;
  useEffect(() => registerConsumer(), [registerConsumer]);
  return context;
}

export function useAssistantLeaveRequests(
  classIds: string[],
  port: LeavePort = firestoreLeaveAdapter,
  enabled = true,
) {
  const { status, user } = useAuth();
  const [snapshot, setSnapshot] = useState<{
    key: string;
    requests: LeaveRequest[];
    error: string | null;
    fromCache: boolean;
    resolved: boolean;
  } | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const classKey = [...new Set(classIds)].sort().join(',');
  const isAssistant = status === 'authenticated' && user?.role === 'assistant';
  const shouldSubscribe = isAssistant && enabled;
  const requestKey = `${classKey}:${retryTick}`;

  useEffect(() => {
    if (!shouldSubscribe) return;

    const ids = classKey ? classKey.split(',') : [];
    return port.subscribeAssistantLeaveRequests(
      ids,
      (nextRequests, meta) => {
        setSnapshot({
          key: requestKey,
          requests: nextRequests,
          error: null,
          fromCache: meta.fromCache,
          resolved: true,
        });
      },
      (listenerError) => {
        setSnapshot({
          key: requestKey,
          requests: [],
          error: listenerError.message,
          fromCache: false,
          resolved: true,
        });
      },
    );
  }, [classKey, port, requestKey, shouldSubscribe]);

  const active = shouldSubscribe && snapshot?.key === requestKey ? snapshot : null;

  return {
    requests: active?.requests ?? [],
    loading: isAssistant && (!enabled || !active || !active.resolved),
    error: active?.error ?? null,
    fromCache: active?.fromCache ?? false,
    retry: () => setRetryTick((tick) => tick + 1),
  };
}
