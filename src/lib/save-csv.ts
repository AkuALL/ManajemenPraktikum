import { requireOptionalNativeModule } from 'expo';
import { Directory, File } from 'expo-file-system';
import { Platform } from 'react-native';

export async function saveCsv(name: string, content: string): Promise<'downloads' | 'selected-folder' | null> {
  const downloads = Platform.OS === 'android' && Number(Platform.Version) >= 29
    ? requireOptionalNativeModule<{ saveAsync(name: string, content: string): Promise<void> }>('CsvDownloads')
    : null;

  if (downloads) {
    try {
      await downloads.saveAsync(name, content);
    } catch (error) {
      throw new Error('CSV gagal disimpan ke folder Downloads. Coba lagi.', { cause: error });
    }
    return 'downloads';
  }

  let folder: Directory;
  try {
    folder = await Directory.pickDirectoryAsync();
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
    if (code === 'ERR_PICKER_CANCELLED' || code === 'ERR_FILE_PICKING_CANCELLED') {
      return null;
    }
    throw new Error('Folder penyimpanan CSV gagal dibuka. Coba lagi.', { cause: error });
  }
  try {
    const existing = folder.list().find((entry) => entry.name === name && entry instanceof File);
    const file = existing instanceof File ? existing : folder.createFile(name, 'text/csv');
    file.write(content);
  } catch (error) {
    throw new Error('CSV gagal disimpan. Pilih folder yang bisa ditulis atau coba lagi.', { cause: error });
  }
  return 'selected-folder';
}
