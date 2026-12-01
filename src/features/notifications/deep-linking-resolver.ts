import type { NotificationType, Sprint4NotificationType, UserRole } from '@/types';

export type DeepLinkTarget = {
  pathname: string;
  params?: Record<string, string>;
};

const ALLOWED_STATIC_ROUTES = new Set([
  '/',
  '/presensi',
  '/kehadiran',
  '/schedule',
  '/izin',
  '/maps',
  '/review-izin',
  '/classes',
  '/rekap',
  '/dashboard',
  '/payments/history',
  '/payments/checkout',
]);

const ROLE_ALLOWED_STATIC_ROUTES: Record<UserRole, ReadonlySet<string>> = {
  student: new Set([
    '/',
    '/presensi',
    '/kehadiran',
    '/schedule',
    '/izin',
    '/maps',
    '/payments/history',
    '/payments/checkout',
  ]),
  assistant: new Set([
    '/',
    '/schedule',
    '/maps',
    '/review-izin',
    '/classes',
    '/rekap',
  ]),
  aslab: new Set([
    '/',
    '/maps',
    '/dashboard',
    '/payments/history',
  ]),
};

function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0
    ? value.trim()
    : undefined;
}

function isNotificationType(value: unknown): value is NotificationType | Sprint4NotificationType {
  return (
    value === 'SESSION_OPENED' ||
    value === 'SCHEDULE_CHANGED' ||
    value === 'LEAVE_SUBMITTED' ||
    value === 'LEAVE_APPROVED' ||
    value === 'LEAVE_REJECTED' ||
    value === 'FINE_ISSUED' ||
    value === 'PAYMENT_PENDING' ||
    value === 'PAYMENT_SUCCESS' ||
    value === 'PAYMENT_FAILED'
  );
}

/**
 * Memetakan data payload push notification menjadi rute Expo Router tujuan (FR-15).
 */
export function resolveNotificationTargetRoute(
  data: Record<string, unknown> | null | undefined,
  role?: UserRole,
): DeepLinkTarget | null {
  if (!data || typeof data !== 'object') {
    return null;
  }

  const type = isNotificationType(data.type) ? data.type : undefined;
  const sessionId = readString(data.sessionId);
  const rawRoute = readString(data.route);

  if (role === 'aslab') {
    if (
      type === 'FINE_ISSUED' ||
      type === 'PAYMENT_SUCCESS' ||
      type === 'PAYMENT_FAILED'
    ) {
      return { pathname: '/payments/history' };
    }
    if (rawRoute === '/payments/history' || rawRoute === '/dashboard') {
      return { pathname: rawRoute };
    }
    return null;
  }

  if (type === 'SESSION_OPENED') {
    if (role === 'assistant') {
      return sessionId
        ? { pathname: '/schedule/[sessionId]', params: { sessionId } }
        : { pathname: '/schedule' };
    }
    return sessionId
      ? { pathname: '/presensi', params: { sessionId } }
      : { pathname: '/presensi' };
  }

  if (type === 'LEAVE_SUBMITTED') {
    if (role === 'student') {
      return { pathname: '/kehadiran' };
    }
    return { pathname: '/review-izin' };
  }

  if (type === 'LEAVE_APPROVED' || type === 'LEAVE_REJECTED') {
    if (role === 'assistant') {
      return { pathname: '/review-izin' };
    }
    return { pathname: '/kehadiran' };
  }

  if (
    type === 'FINE_ISSUED' ||
    type === 'PAYMENT_PENDING' ||
    type === 'PAYMENT_SUCCESS' ||
    type === 'PAYMENT_FAILED'
  ) {
    if (role === 'assistant') {
      return null;
    }
    return { pathname: '/payments/history' };
  }

  if (type === 'SCHEDULE_CHANGED') {
    return sessionId
      ? { pathname: '/schedule/[sessionId]', params: { sessionId } }
      : { pathname: '/schedule' };
  }

  if (rawRoute && ALLOWED_STATIC_ROUTES.has(rawRoute)) {
    if (role && !ROLE_ALLOWED_STATIC_ROUTES[role]?.has(rawRoute)) {
      return null;
    }
    if (rawRoute === '/presensi' && sessionId) {
      return { pathname: '/presensi', params: { sessionId } };
    }
    if (rawRoute === '/schedule' && sessionId) {
      return { pathname: '/schedule/[sessionId]', params: { sessionId } };
    }
    return { pathname: rawRoute };
  }

  return null;
}
