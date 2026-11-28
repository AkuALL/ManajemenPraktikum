import {
  addDoc,
  collection,
  doc,
  getDoc,
  serverTimestamp,
} from 'firebase/firestore';

import { auth, db } from '@/lib/firebase';

import {
  buildFineIssuedNotificationPayload,
  buildPaymentFailedNotificationPayload,
  buildPaymentSuccessNotificationPayload,
  type PaymentNotificationPayload,
} from './payment-notification-payload';

export {
  buildFineIssuedNotificationPayload,
  buildPaymentFailedNotificationPayload,
  buildPaymentSuccessNotificationPayload,
  type PaymentNotificationPayload,
};

const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';

export type PaymentPushResult = {
  ok: boolean;
  sentCount: number;
  skippedReason?: string;
};

function isExpoPushToken(token: unknown): token is string {
  return (
    typeof token === 'string' &&
    (token.startsWith('ExponentPushToken[') || token.startsWith('ExpoPushToken['))
  );
}

async function resolveStudentPushTokens(recipientUids: string[]): Promise<string[]> {
  const profiles = await Promise.all(
    Array.from(new Set(recipientUids.filter(Boolean))).map((uid) => getDoc(doc(db, 'users', uid))),
  );
  return Array.from(
    new Set(
      profiles.flatMap((profile) => {
        const tokens = profile.exists() ? profile.data().pushTokens : [];
        return Array.isArray(tokens) ? tokens.filter(isExpoPushToken) : [];
      }),
    ),
  );
}

async function logPaymentNotifications(
  payload: PaymentNotificationPayload,
  status: 'sent' | 'skipped' | 'failed',
): Promise<void> {
  const senderUid = auth.currentUser?.uid;
  if (!senderUid || payload.recipientUids.length === 0) return;

  await Promise.allSettled(
    payload.recipientUids.map((recipientUid) =>
      addDoc(collection(db, 'notifications'), {
        recipientUid,
        senderUid,
        title: payload.title,
        body: payload.body,
        type: payload.type,
        data: payload.data,
        status,
        sentAt: serverTimestamp(),
      }),
    ),
  );
}

/**
 * Mengirim push notification terkait denda dan status pembayaran ke perangkat praktikan (FR-18).
 */
export async function dispatchPaymentNotification(
  payload: PaymentNotificationPayload,
): Promise<PaymentPushResult> {
  let deliveryStatus: 'sent' | 'skipped' | 'failed' = 'failed';
  let result: PaymentPushResult;

  try {
    const tokens = await resolveStudentPushTokens(payload.recipientUids);
    if (tokens.length === 0) {
      deliveryStatus = 'skipped';
      result = { ok: true, sentCount: 0, skippedReason: 'no-push-tokens' };
    } else {
      const response = await fetch(EXPO_PUSH_ENDPOINT, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Accept-Encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(
          tokens.map((to) => ({
            to,
            sound: 'default',
            title: payload.title,
            body: payload.body,
            data: { ...payload.data, type: payload.type },
          })),
        ),
      });

      if (response.ok) {
        deliveryStatus = 'sent';
        result = { ok: true, sentCount: tokens.length };
      } else {
        deliveryStatus = 'failed';
        result = { ok: false, sentCount: 0, skippedReason: 'push-delivery-failed' };
      }
    }
  } catch {
    deliveryStatus = 'failed';
    result = { ok: false, sentCount: 0, skippedReason: 'notification-dispatch-error' };
  }

  await logPaymentNotifications(payload, deliveryStatus);
  return result;
}
