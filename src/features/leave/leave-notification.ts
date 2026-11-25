import type { PushNotificationPayload } from '@/types';
import {
  dispatchPracticumNotification,
  sendPushNotification,
} from '@/services/notification/push-sender';

import {
  buildLeaveDecisionNotificationPayload,
  buildLeaveSubmittedNotificationPayload,
  executeLeaveNotificationDispatch,
  type LeaveDecisionNotificationInput,
  type LeaveNotificationDispatchResult,
  type LeaveSubmittedNotificationInput,
  type PushNotificationSender,
} from './leave-notification-payload';

export {
  buildLeaveDecisionNotificationPayload,
  buildLeaveSubmittedNotificationPayload,
  type LeaveDecisionNotificationInput,
  type LeaveNotificationDispatchResult,
  type LeaveSubmittedNotificationInput,
  type PushNotificationSender,
};

export function dispatchLeaveSubmittedNotification(context: Pick<LeaveSubmittedNotificationInput, 'leaveRequestId'>) {
  return dispatchPracticumNotification('LEAVE_SUBMITTED', context.leaveRequestId);
}

async function defaultPushSender(
  payload: PushNotificationPayload,
): Promise<LeaveNotificationDispatchResult> {
  return sendPushNotification(payload);
}

/**
 * Mengirim push notification keputusan izin secara fault-tolerant (NFR-05):
 * kegagalan pengiriman atau ketiadaan token tidak melempar error ke alur keputusan izin.
 */
export async function dispatchLeaveDecisionNotification(
  input: LeaveDecisionNotificationInput,
  sender: PushNotificationSender = defaultPushSender,
): Promise<LeaveNotificationDispatchResult> {
  return executeLeaveNotificationDispatch(input, sender);
}
