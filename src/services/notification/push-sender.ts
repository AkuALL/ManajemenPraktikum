import { Platform } from 'react-native';

import { auth } from '@/lib/firebase';
import type { NotificationType, PushNotificationPayload } from '@/types';

type PushNotificationDispatchResult = {
  ok: boolean;
  sentCount: number;
  skippedReason?: string;
};

export async function dispatchPracticumNotification(
  type: NotificationType,
  id: string,
): Promise<PushNotificationDispatchResult> {
  const origin = Platform.OS === 'web' ? '' : (process.env.EXPO_PUBLIC_NOTIFICATION_API_ORIGIN?.trim() ?? '');
  if (Platform.OS !== 'web' && !origin.startsWith('https://')) {
    return { ok: false, sentCount: 0, skippedReason: 'notification-api-not-configured' };
  }

  try {
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) return { ok: false, sentCount: 0, skippedReason: 'unauthenticated' };

    const response = await fetch(`${origin.replace(/\/$/, '')}/api/notifications/dispatch`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, id }),
    });
    if (!response.ok) return { ok: false, sentCount: 0, skippedReason: 'notification-dispatch-error' };

    const result = await response.json();
    return {
      ok: result.ok === true,
      sentCount: typeof result.acceptedCount === 'number' ? result.acceptedCount : 0,
    };
  } catch {
    return { ok: false, sentCount: 0, skippedReason: 'notification-dispatch-error' };
  }
}

export function sendPushNotification(payload: PushNotificationPayload): Promise<PushNotificationDispatchResult> {
  const id = payload.data.leaveRequestId ?? payload.data.sessionId;
  return typeof id === 'string'
    ? dispatchPracticumNotification(payload.type, id)
    : Promise.resolve({ ok: false, sentCount: 0, skippedReason: 'invalid-event' });
}
