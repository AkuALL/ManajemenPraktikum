import { HttpsError, onCall } from 'firebase-functions/v2/https';

import { db, region } from './firebase-admin.js';

export const deleteUnusedLab = onCall<{ labId: string }>({ region }, async ({ auth, data }) => {
  if (!auth) {
    throw new HttpsError('unauthenticated', 'Masuk kembali untuk menghapus laboratorium.');
  }

  const labId = data?.labId;
  if (typeof labId !== 'string' || !/^[^/]{1,160}$/.test(labId) || labId === '.' || labId === '..') {
    throw new HttpsError('invalid-argument', 'ID laboratorium tidak valid.');
  }

  const labRef = db.collection('labs').doc(labId);
  const profileRef = db.collection('users').doc(auth.uid);
  const classes = db.collection('classes').select('labId', 'lab', 'defaultLabId', 'defaultLabName');

  await db.runTransaction(async (transaction) => {
    const profile = await transaction.get(profileRef);
    if (profile.get('role') !== 'aslab') {
      throw new HttpsError('permission-denied', 'Hanya Aslab yang dapat menghapus laboratorium.');
    }

    const lab = await transaction.get(labRef);
    if (!lab.exists) return;

    const labName = String(lab.get('name') ?? '').trim().toLowerCase();
    const snapshot = await transaction.get(classes);
    const stillAssigned = snapshot.docs.some((classDoc) => {
      const { labId: currentId, lab: currentName, defaultLabId, defaultLabName } = classDoc.data();
      if (typeof currentId === 'string' && currentId) return currentId === labId;
      if (typeof currentName === 'string' && currentName.trim()) {
        return currentName.trim().toLowerCase() === labName;
      }
      if (typeof defaultLabId === 'string' && defaultLabId) return defaultLabId === labId;
      return Boolean(labName) && typeof defaultLabName === 'string'
        && defaultLabName.trim().toLowerCase() === labName;
    });

    if (stillAssigned) {
      throw new HttpsError(
        'failed-precondition',
        'Lab ini tidak dapat dihapus karena masih terhubung dengan kelas praktikum. Pindahkan kelas ke lab lain terlebih dahulu.',
      );
    }

    transaction.delete(labRef);
  });

  return { deleted: true };
});
