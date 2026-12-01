import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';

import { syncLabMembersToClass } from '@/features/aslab/lab-class-sync';
import { newLabDocument } from '@/features/labs/firestore-labs';
import { db } from '@/lib/firebase';

import type { BulkRecord } from './bulk-data';

// A membership write can check the profile twice and the target lab once.
export const BULK_SAVE_LIMIT = 6;

export async function saveBulkRecords(
  records: BulkRecord[],
  userId: string,
  preferredClassId?: string,
) {
  if (!records.length || records.length > BULK_SAVE_LIMIT
    || new Set(records.map((record) => record.id)).size !== records.length) {
    throw new Error('Jumlah atau kode data yang dipilih tidak valid.');
  }

  // Check absence and write together, so concurrent imports cannot overwrite data.
  await runTransaction(db, async (transaction) => {
    const references = records.map((record) =>
      doc(db, record.kind === 'lab' ? 'labs' : 'labMembers', record.id));
    const snapshots = await Promise.all(references.map((reference) => transaction.get(reference)));
    const duplicate = snapshots.findIndex((snapshot) => snapshot.exists());
    if (duplicate >= 0) {
      const record = records[duplicate];
      const label = record.kind === 'lab' ? record.data.roomCode : record.identifier;
      throw new Error(`Kode ${label} sudah terdaftar. Tolak atau ubah baris tersebut.`);
    }

    records.forEach((record, index) => {
      if (record.kind === 'lab') {
        transaction.set(references[index], newLabDocument(record.id, record.data, userId));
      } else {
        const { id, kind, identifier, displayName, labId } = record;
        transaction.set(references[index], {
          id, role: kind, identifier, displayName, labId,
          createdBy: userId, createdAt: serverTimestamp(),
        });
      }
    });
  });

  const memberRecords = records.filter(
    (record): record is Extract<BulkRecord, { kind: 'student' | 'asprak' }> =>
      record.kind === 'student' || record.kind === 'asprak',
  );
  if (memberRecords.length > 0) {
    await syncLabMembersToClass(
      memberRecords.map((record) => ({
        role: record.kind,
        identifier: record.identifier,
        displayName: record.displayName,
        labId: record.labId,
      })),
      userId,
      preferredClassId,
    );
  }
}
