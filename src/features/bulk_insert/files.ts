import { getDocumentAsync } from 'expo-document-picker';
import { Directory, File } from 'expo-file-system';

import { MAX_BULK_FILE_BYTES, assertCsvFileName } from './bulk-data';

export async function pickBulkFile() {
  const result = await getDocumentAsync({
    copyToCacheDirectory: true,
    multiple: false,
    type: ['text/csv', 'text/comma-separated-values'],
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  assertCsvFileName(asset.name);
  const file = new File(asset.uri);
  if ((asset.size ?? file.size) > MAX_BULK_FILE_BYTES) throw new Error('Berkas maksimal 256 KB.');
  return { name: asset.name, text: await file.text() };
}

export async function downloadTemplate(name: string, content: string, mimeType: string): Promise<boolean> {
  let folder: Directory;
  try {
    folder = await Directory.pickDirectoryAsync();
  } catch {
    return false;
  }
  const existing = folder.list().find((entry) => entry.name === name && entry instanceof File);
  const targetFile = existing instanceof File ? existing : folder.createFile(name, mimeType);
  targetFile.write(content);
  return true;
}
