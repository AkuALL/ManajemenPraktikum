import { getDocumentAsync } from 'expo-document-picker';

import { MAX_BULK_FILE_BYTES, bulkFileFormat } from './bulk-data';

export async function pickBulkFile() {
  const result = await getDocumentAsync({ multiple: false, base64: false, type: ['.csv', '.json'] });
  if (result.canceled) return null;
  const asset = result.assets[0];
  try {
    const format = bulkFileFormat(asset.name);
    const file = asset.file;
    if (!file) throw new Error('Berkas belum bisa dibaca. Coba pilih ulang.');
    if (file.size > MAX_BULK_FILE_BYTES) throw new Error('Berkas maksimal 256 KB.');
    return { format, text: await file.text() };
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
