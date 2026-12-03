import { Alert, Platform } from 'react-native';

export type AlertTone = 'info' | 'success' | 'warning' | 'error';

export type AlertDialogOptions = {
  title: string;
  message: string;
  confirmText?: string;
  tone?: AlertTone;
  onDismiss?: () => void;
};

export type ConfirmActionOptions = {
  title: string;
  message: string;
  confirmText: string;
  cancelText?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel?: () => void;
};

type AlertDialogHandler = (options: AlertDialogOptions) => void;
type ConfirmDialogHandler = (options: ConfirmActionOptions) => void;

let activeAlertHandler: AlertDialogHandler | null = null;
let activeConfirmHandler: ConfirmDialogHandler | null = null;

/** Menyimpulkan tone dialog pemberitahuan dari judul dan isi pesan. */
export function inferAlertTone(title: string, message: string): AlertTone {
  const text = `${title} ${message}`.toLowerCase();

  if (/gagal|tidak dapat|tidak tersedia|ditolak|kesalahan|error|belum dapat/.test(text)) {
    return 'error';
  }
  if (/belum ada|belum aktif|belum diberikan|belum mendukung|peringatan|perhatian|izin notifikasi/.test(text)) {
    return 'warning';
  }
  if (/berhasil|tersimpan|disimpan|dihapus|disetujui|tercatat|notifikasi aktif/.test(text)) {
    return 'success';
  }
  return 'info';
}

/** Mendaftarkan host modal alert global agar showAlert memakai dialog aplikasi. */
export function registerAlertDialogHandler(handler: AlertDialogHandler): () => void {
  activeAlertHandler = handler;
  return () => {
    if (activeAlertHandler === handler) {
      activeAlertHandler = null;
    }
  };
}

/** Mendaftarkan host modal konfirmasi global agar confirmAction memakai dialog aplikasi. */
export function registerConfirmDialogHandler(handler: ConfirmDialogHandler): () => void {
  activeConfirmHandler = handler;
  return () => {
    if (activeConfirmHandler === handler) {
      activeConfirmHandler = null;
    }
  };
}

export function showAlert(
  title: string,
  message: string,
  options?: Omit<AlertDialogOptions, 'title' | 'message'>,
): void {
  if (activeAlertHandler) {
    activeAlertHandler({
      title,
      message,
      confirmText: options?.confirmText,
      tone: options?.tone ?? inferAlertTone(title, message),
      onDismiss: options?.onDismiss,
    });
    return;
  }

  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && typeof window.alert === 'function') {
      window.alert(`${title}\n\n${message}`);
    }
    options?.onDismiss?.();
    return;
  }

  Alert.alert(title, message, [
    {
      text: options?.confirmText ?? 'Mengerti',
      onPress: options?.onDismiss,
    },
  ]);
}

export function confirmAction(options: ConfirmActionOptions): void {
  if (activeConfirmHandler) {
    activeConfirmHandler(options);
    return;
  }

  const { title, message, confirmText, cancelText = 'Batal', destructive = false, onConfirm, onCancel } =
    options;

  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
      if (window.confirm(`${title}\n\n${message}`)) {
        onConfirm();
      } else {
        onCancel?.();
      }
      return;
    }
    onConfirm();
    return;
  }

  Alert.alert(title, message, [
    { text: cancelText, style: 'cancel', onPress: onCancel },
    {
      text: confirmText,
      style: destructive ? 'destructive' : 'default',
      onPress: onConfirm,
    },
  ]);
}
