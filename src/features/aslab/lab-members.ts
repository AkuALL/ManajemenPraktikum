export type LabMember =
  | { id: string; labId: string | null; role: 'student' | 'asprak'; identifier: string; displayName: string }
  | { id: string; labId: string; role: 'aslab'; userId: string; initialLabId: string };

function aslabAssignmentId(initialLabId: string): string {
  return `aslab_${initialLabId}`;
}

export function readLabMember(id: string, data: Record<string, unknown>): LabMember | null {
  const { labId, role } = data;
  if (role === 'aslab' && typeof labId === 'string' && labId
    && typeof data.userId === 'string' && data.userId
    && typeof data.initialLabId === 'string' && data.initialLabId
    && id === aslabAssignmentId(data.initialLabId)) {
    return { id, labId, role, userId: data.userId, initialLabId: data.initialLabId };
  }
  if ((role === 'student' || role === 'asprak')
    && (labId === null || (typeof labId === 'string' && labId))
    && typeof data.identifier === 'string'
    && typeof data.displayName === 'string') {
    return { id, labId, role, identifier: data.identifier, displayName: data.displayName };
  }
  return null;
}

export function legacyAslabMember(lab: { id: string; managedBy?: string } | undefined): LabMember | null {
  const uid = lab?.managedBy;
  if (!lab || !uid || uid.length > 128 || /[\/]/.test(uid) || uid === '.' || uid === '..') return null;
  return { id: aslabAssignmentId(lab.id), labId: lab.id, role: 'aslab', userId: uid, initialLabId: lab.id };
}

export function transferError(
  member: LabMember,
  target: { id: string; isActive: boolean } | undefined,
): string | null {
  if (!target) return 'Laboratorium tujuan tidak ditemukan.';
  if (target.id === member.labId) return 'Pilih lab tujuan yang berbeda.';
  if (!target.isActive) return 'Laboratorium tujuan harus aktif.';
  return null;
}

export function checkCurrentAssignment(member: LabMember, current: LabMember | null) {
  if (current?.labId !== member.labId || current.role !== member.role) {
    throw new Error('Penempatan anggota sudah berubah. Muat ulang daftar dan pilih lagi.');
  }
}
