/**
 * Identity Fixtures (GA-01)
 * Data dummy stabil untuk Asisten dan Praktikan
 * Sesuai SRS & Design Baseline Bagian 5
 */

import { IdentityFixtureItem } from './types';

export const ASSISTANT_FIXTURES: IdentityFixtureItem[] = [
  {
    id: 'AS-202401',
    name: 'Budi Pratama',
    identifier: 'AS-202401',
    role: 'assistant',
    description: 'Koordinator Praktikum',
  },
  {
    id: 'AS-202402',
    name: 'Siti Rahmawati',
    identifier: 'AS-202402',
    role: 'assistant',
    description: 'Asisten Lab',
  },
];

export const STUDENT_FIXTURES: IdentityFixtureItem[] = [
  {
    id: '2402030201',
    name: 'Anintya Putri',
    identifier: '2402030201',
    role: 'student',
    description: 'Praktikan',
  },
  {
    id: '2402030202',
    name: 'Dimas Saputra',
    identifier: '2402030202',
    role: 'student',
    description: 'Praktikan',
  },
];

export const ADMIN_FIXTURES: IdentityFixtureItem[] = [
  {
    id: 'ADM-001',
    name: 'Admin Laboratorium',
    identifier: 'ADM-001',
    role: 'admin',
    description: 'Admin Lab',
  },
];

export function getIdentitiesByRole(role: 'admin' | 'assistant' | 'student'): IdentityFixtureItem[] {
  if (role === 'admin') return ADMIN_FIXTURES;
  return role === 'assistant' ? ASSISTANT_FIXTURES : STUDENT_FIXTURES;
}
