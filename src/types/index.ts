/**
 * Kontrak Data Minimum Sistem Manajemen Praktikum - Sprint 1
 * Dikelola oleh: Galang (Owner kontrak data lintas-domain)
 * Referensi: Jobdesc Programmer Sprint 1 Bagian 3
 */

export * from './session';
export * from './contracts';
export * from './sprint3-contracts';
export * from './sprint4-contracts';

export interface UserIdentity {
  role: import('./session').UserRole;
  userId: string;
  displayName: string;
  identifier?: string; // misal NIM / NIP / Kode Asisten
};
