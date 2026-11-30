/**
 * Route & Navigation Contract
 * Diperbarui sesuai desain final Header B3 + Footer B2 (Praktikan & Asisten Opsi B).
 */

import type { UserRole } from '@/types';

export interface RouteDefinition {
  path: string;
  title: string;
  owner: 'Galang' | 'Abhi' | 'Jesica' | 'Kaka';
  description: string;
}

export const APP_ROUTES = {
  HOME: '/',
  DASHBOARD: '/dashboard',
  SCHEDULE: '/schedule',
  MAPS: '/maps',
  PRESENSI: '/presensi',
  SCAN: '/scan',
  PROFIL: '/profil',
  CLASSES: '/classes',
  ASPRAK_SESSIONS: '/asprak/sessions',
  MASTER_LAB: '/aslab/master-lab',
  BULK_INSERT: '/aslab/bulk-insert',
  LAB_MEMBER_TRANSFER: '/aslab/lab-member-transfer',
  PAYMENT_HISTORY: '/payments/history',
  PAYMENT_CHECKOUT: '/payments/checkout',
  SESSION_DETAIL: '/detail',
  ASSISTANT_REKAP: '/rekap',
  ASSISTANT_LEAVE_REVIEW: '/review-izin',
  STUDENT_ATTENDANCE: '/kehadiran',
  STUDENT_LEAVE_REQUESTS: '/izin',
} as const;

export interface RoleTabItem {
  key: string;
  label: string;
  route: string;
  role: UserRole;
}
