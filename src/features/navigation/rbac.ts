import type { UserRole } from '@/types';

const STUDENT_TAB_ROUTES = new Set<string>([
  '/',
  '/schedule',
  '/maps',
  '/kehadiran',
  '/profil',
]);

const ASSISTANT_TAB_ROUTES = new Set<string>([
  '/',
  '/schedule',
  '/maps',
  '/classes',
  '/rekap',
  '/review-izin',
]);

const ASLAB_TAB_ROUTES = new Set<string>([
  '/dashboard',
  '/aslab/master-lab',
  '/aslab/bulk-insert',
  '/maps',
  '/profil',
]);

export const ROLE_TAB_ROUTES: Record<UserRole, ReadonlySet<string>> = {
  student: STUDENT_TAB_ROUTES,
  assistant: ASSISTANT_TAB_ROUTES,
  aslab: ASLAB_TAB_ROUTES,
};

const STUDENT_ALLOWED_ROUTES = new Set<string>([
  '/',
  '/schedule',
  '/maps',
  '/profil',
  '/kehadiran',
  '/presensi',
  '/izin',
  '/scan',
  '/payments/history',
  '/payments/checkout',
]);

const ASSISTANT_ALLOWED_ROUTES = new Set<string>([
  '/',
  '/schedule',
  '/maps',
  '/profil',
  '/classes',
  '/rekap',
  '/review-izin',
]);

const ASLAB_ALLOWED_ROUTES = new Set<string>([
  '/',
  '/dashboard',
  '/maps',
  '/profil',
  '/classes',
  '/aslab/master-lab',
  '/aslab/lab-editor',
  '/aslab/bulk-insert',
  '/aslab/lab-member-transfer',
  '/payments/history',
]);

export function normalizePathname(pathname?: string | null): string {
  if (!pathname) return '';
  const withoutQuery = pathname.split('?')[0].split('#')[0].trim();
  if (!withoutQuery) return '';
  if (withoutQuery.length > 1 && withoutQuery.endsWith('/')) {
    return withoutQuery.slice(0, -1);
  }
  return withoutQuery;
}

export function shouldShowRoleTabBar(
  role: UserRole | null | undefined,
  pathname?: string | null,
): boolean {
  if (!role) return false;
  const normalized = normalizePathname(pathname);
  if (!normalized) return false;
  return ROLE_TAB_ROUTES[role]?.has(normalized) ?? false;
}

export function canAccessRoute(
  role: UserRole | null | undefined,
  pathname?: string | null,
): boolean {
  if (!role) return false;
  const normalized = normalizePathname(pathname);
  if (!normalized) return false;

  if (normalized.startsWith('/schedule/')) {
    return normalized.length > '/schedule/'.length;
  }

  switch (role) {
    case 'student':
      return STUDENT_ALLOWED_ROUTES.has(normalized);
    case 'assistant':
      return ASSISTANT_ALLOWED_ROUTES.has(normalized);
    case 'aslab':
      return ASLAB_ALLOWED_ROUTES.has(normalized);
    default:
      return false;
  }
}

export function getDefaultHomeRoute(role: UserRole | null | undefined): string {
  return role === 'aslab' ? '/dashboard' : '/';
}
