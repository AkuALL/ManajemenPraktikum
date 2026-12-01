import { getDocumentAsync } from 'expo-document-picker';

import { MAX_BULK_FILE_BYTES, assertCsvFileName } from './bulk-data';

export async function readBulkFile(file: File) {
  assertCsvFileName(file.name);
  if (file.size > MAX_BULK_FILE_BYTES) throw new Error('Berkas maksimal 256 KB.');
  return { name: file.name, text: await file.text() };
}

export async function pickBulkFile() {
  const result = await getDocumentAsync({ multiple: false, base64: false, type: '.csv' });
  if (result.canceled) return null;
  const asset = result.assets[0];
  try {
    const file = asset.file;
    if (!file) throw new Error('Berkas belum bisa dibaca. Coba pilih ulang.');
    return await readBulkFile(file);
  } finally {
    URL.revokeObjectURL(asset.uri);
  }
}

export async function downloadTemplate(name: string, content: string, mimeType: string): Promise<boolean> {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
