import assert from 'node:assert/strict';
import test from 'node:test';

import { resolveNotificationTargetRoute } from '../../notifications/deep-linking-resolver.ts';
import {
  canAccessRoute,
  getDefaultHomeRoute,
  normalizePathname,
  shouldShowRoleTabBar,
} from '../rbac.ts';

test('normalizePathname strips query strings, hashes, and trailing slashes', () => {
  assert.equal(normalizePathname('/'), '/');
  assert.equal(normalizePathname('/dashboard/'), '/dashboard');
  assert.equal(normalizePathname('/schedule/?tab=1#top'), '/schedule');
  assert.equal(normalizePathname(null), '');
});

test('shouldShowRoleTabBar shows footer only on relevant top-level tab routes per role', () => {
  // Praktikan (student)
  assert.equal(shouldShowRoleTabBar('student', '/'), true);
  assert.equal(shouldShowRoleTabBar('student', '/schedule'), true);
  assert.equal(shouldShowRoleTabBar('student', '/maps'), true);
  assert.equal(shouldShowRoleTabBar('student', '/kehadiran'), true);
  assert.equal(shouldShowRoleTabBar('student', '/profil'), true);

  // Student sub-screens & non-student screens hide footer
  assert.equal(shouldShowRoleTabBar('student', '/schedule/session-1'), false);
  assert.equal(shouldShowRoleTabBar('student', '/scan'), false);
  assert.equal(shouldShowRoleTabBar('student', '/presensi'), false);
  assert.equal(shouldShowRoleTabBar('student', '/izin'), false);
  assert.equal(shouldShowRoleTabBar('student', '/payments/history'), false);
  assert.equal(shouldShowRoleTabBar('student', '/payments/checkout'), false);
  assert.equal(shouldShowRoleTabBar('student', '/dashboard'), false);

  // Asprak (assistant)
  assert.equal(shouldShowRoleTabBar('assistant', '/'), true);
  assert.equal(shouldShowRoleTabBar('assistant', '/schedule'), true);
  assert.equal(shouldShowRoleTabBar('assistant', '/asprak/sessions'), false);
  assert.equal(shouldShowRoleTabBar('assistant', '/maps'), true);
  assert.equal(shouldShowRoleTabBar('assistant', '/classes'), true);
  assert.equal(shouldShowRoleTabBar('assistant', '/rekap'), true);
  assert.equal(shouldShowRoleTabBar('assistant', '/review-izin'), true);

  // Assistant sub-screens & profil (not in assistant tab bar) hide footer
  assert.equal(shouldShowRoleTabBar('assistant', '/profil'), false);
  assert.equal(shouldShowRoleTabBar('assistant', '/schedule/session-1'), false);
  assert.equal(shouldShowRoleTabBar('assistant', '/payments/history'), false);
  assert.equal(shouldShowRoleTabBar('assistant', '/aslab/master-lab'), false);
  assert.equal(shouldShowRoleTabBar('assistant', '/assistant-actions-demo'), false);

  // Aslab
  assert.equal(shouldShowRoleTabBar('aslab', '/dashboard'), true);
  assert.equal(shouldShowRoleTabBar('aslab', '/aslab/master-lab'), true);
  assert.equal(shouldShowRoleTabBar('aslab', '/aslab/bulk-insert'), true);
  assert.equal(shouldShowRoleTabBar('aslab', '/maps'), true);
  assert.equal(shouldShowRoleTabBar('aslab', '/profil'), true);

  // Aslab sub-screens hide footer
  assert.equal(shouldShowRoleTabBar('aslab', '/aslab/lab-editor'), false);
  assert.equal(shouldShowRoleTabBar('aslab', '/aslab/lab-member-transfer'), false);
  assert.equal(shouldShowRoleTabBar('aslab', '/classes'), false);
  assert.equal(shouldShowRoleTabBar('aslab', '/payments/history'), false);
  assert.equal(shouldShowRoleTabBar('aslab', '/schedule/session-1'), false);

  // Unauthenticated / auth screens
  assert.equal(shouldShowRoleTabBar(null, '/'), false);
  assert.equal(shouldShowRoleTabBar('student', '/login'), false);
  assert.equal(shouldShowRoleTabBar('student', '/register'), false);
});

test('canAccessRoute enforces RBAC boundaries across all roles', () => {
  // Student RBAC
  assert.equal(canAccessRoute('student', '/kehadiran'), true);
  assert.equal(canAccessRoute('student', '/scan'), true);
  assert.equal(canAccessRoute('student', '/izin'), true);
  assert.equal(canAccessRoute('student', '/payments/history'), true);
  assert.equal(canAccessRoute('student', '/payments/checkout'), true);
  assert.equal(canAccessRoute('student', '/schedule/s1'), true);
  assert.equal(canAccessRoute('student', '/classes'), false);
  assert.equal(canAccessRoute('student', '/rekap'), false);
  assert.equal(canAccessRoute('student', '/review-izin'), false);
  assert.equal(canAccessRoute('student', '/dashboard'), false);
  assert.equal(canAccessRoute('student', '/aslab/master-lab'), false);

  // Assistant RBAC
  assert.equal(canAccessRoute('assistant', '/'), true);
  assert.equal(canAccessRoute('assistant', '/schedule'), true);
  assert.equal(canAccessRoute('assistant', '/asprak/sessions'), false);
  assert.equal(canAccessRoute('assistant', '/classes'), true);
  assert.equal(canAccessRoute('assistant', '/rekap'), true);
  assert.equal(canAccessRoute('assistant', '/review-izin'), true);
  assert.equal(canAccessRoute('assistant', '/profil'), true);
  assert.equal(canAccessRoute('assistant', '/schedule/s1'), true);
  assert.equal(canAccessRoute('assistant', '/aslab/master-lab'), false);
  assert.equal(canAccessRoute('assistant', '/assistant-actions-demo'), false);
  assert.equal(canAccessRoute('assistant', '/payments/history'), false);
  assert.equal(canAccessRoute('assistant', '/payments/checkout'), false);
  assert.equal(canAccessRoute('assistant', '/dashboard'), false);
  assert.equal(canAccessRoute('assistant', '/kehadiran'), false);
  assert.equal(canAccessRoute('assistant', '/scan'), false);

  // Aslab RBAC
  assert.equal(canAccessRoute('aslab', '/dashboard'), true);
  assert.equal(canAccessRoute('aslab', '/aslab/master-lab'), true);
  assert.equal(canAccessRoute('aslab', '/aslab/lab-editor'), true);
  assert.equal(canAccessRoute('aslab', '/master-lab'), false);
  assert.equal(canAccessRoute('aslab', '/aslab/bulk-insert'), true);
  assert.equal(canAccessRoute('aslab', '/aslab/lab-member-transfer'), true);
  assert.equal(canAccessRoute('aslab', '/payments/history'), true);
  assert.equal(canAccessRoute('aslab', '/schedule/s1'), true);
  assert.equal(canAccessRoute('aslab', '/payments/checkout'), false);
  assert.equal(canAccessRoute('aslab', '/scan'), false);
  assert.equal(canAccessRoute('aslab', '/izin'), false);
  assert.equal(canAccessRoute('aslab', '/classes'), true);
  assert.equal(canAccessRoute('aslab', '/rekap'), false);
});

test('getDefaultHomeRoute resolves role home screen', () => {
  assert.equal(getDefaultHomeRoute('aslab'), '/dashboard');
  assert.equal(getDefaultHomeRoute('assistant'), '/');
  assert.equal(getDefaultHomeRoute('student'), '/');
  assert.equal(getDefaultHomeRoute(null), '/');
});

test('deep-linking-resolver enforces RBAC for notification targets', () => {
  assert.equal(
    resolveNotificationTargetRoute({ type: 'FINE_ISSUED' }, 'assistant'),
    null,
  );
  assert.deepEqual(
    resolveNotificationTargetRoute({ type: 'FINE_ISSUED' }, 'student'),
    { pathname: '/payments/history' },
  );
  assert.deepEqual(
    resolveNotificationTargetRoute({ type: 'FINE_ISSUED' }, 'aslab'),
    { pathname: '/payments/history' },
  );
  assert.equal(
    resolveNotificationTargetRoute({ route: '/payments/checkout' }, 'assistant'),
    null,
  );
  assert.equal(
    resolveNotificationTargetRoute({ route: '/classes' }, 'student'),
    null,
  );
});
