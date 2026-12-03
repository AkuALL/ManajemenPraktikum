import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from 'lucide-react-native';

import { Colors, FontFamily, Radius, type ThemeColors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import {
  registerAlertDialogHandler,
  registerConfirmDialogHandler,
  type AlertDialogOptions,
  type AlertTone,
  type ConfirmActionOptions,
} from '@/lib/cross-platform-alert';

type DialogQueueItem =
  | { kind: 'confirm'; options: ConfirmActionOptions }
  | { kind: 'alert'; options: AlertDialogOptions };

type ToneVisual = {
  eyebrow: string;
  eyebrowColor: string;
  iconColor: string;
  badgeBg: string;
  badgeBorder: string;
  buttonBg: string;
  Icon: typeof Info;
};

function getAlertToneVisual(tone: AlertTone, colors: ThemeColors, isDark: boolean): ToneVisual {
  switch (tone) {
    case 'error':
      return {
        eyebrow: 'Peringatan',
        eyebrowColor: colors.rosyDark,
        iconColor: colors.rosy,
        badgeBg: colors.rosySoft,
        badgeBorder: colors.rosyBorder,
        buttonBg: colors.rosy,
        Icon: ShieldAlert,
      };
    case 'warning':
      return {
        eyebrow: 'Perhatian',
        eyebrowColor: isDark ? '#FBBF24' : '#B45309',
        iconColor: isDark ? '#F59E0B' : '#D97706',
        badgeBg: isDark ? '#3B2A12' : '#FEF3C7',
        badgeBorder: isDark ? '#6B4C1E' : '#FDE68A',
        buttonBg: colors.baltic,
        Icon: AlertTriangle,
      };
    case 'success':
      return {
        eyebrow: 'Berhasil',
        eyebrowColor: colors.pacificDark,
        iconColor: colors.pacific,
        badgeBg: colors.pacificSoft,
        badgeBorder: colors.border,
        buttonBg: colors.baltic,
        Icon: CheckCircle2,
      };
    case 'info':
    default:
      return {
        eyebrow: 'Informasi',
        eyebrowColor: colors.textSubtle,
        iconColor: colors.baltic,
        badgeBg: colors.balticSoft,
        badgeBorder: colors.border,
        buttonBg: colors.baltic,
        Icon: Info,
      };
  }
}

/**
 * Host dialog global bergaya aplikasi untuk seluruh pemanggilan showAlert dan confirmAction.
 */
export function ConfirmDialogHost() {
  const isDark = useColorScheme() === 'dark';
  const colors = isDark ? Colors.dark : Colors.light;
  const [queue, setQueue] = useState<DialogQueueItem[]>([]);
  const active = queue[0] ?? null;

  useEffect(() => {
    const unregisterConfirm = registerConfirmDialogHandler((options) => {
      setQueue((prev) => [...prev, { kind: 'confirm', options }]);
    });
    const unregisterAlert = registerAlertDialogHandler((options) => {
      setQueue((prev) => [...prev, { kind: 'alert', options }]);
    });
    return () => {
      unregisterConfirm();
      unregisterAlert();
    };
  }, []);

  if (!active) {
    return null;
  }

  const handleDismiss = () => {
    const current = active;
    setQueue((prev) => prev.slice(1));
    if (current.kind === 'confirm') {
      current.options.onCancel?.();
    } else {
      current.options.onDismiss?.();
    }
  };

  const handlePrimary = () => {
    const current = active;
    setQueue((prev) => prev.slice(1));
    if (current.kind === 'confirm') {
      current.options.onConfirm();
    } else {
      current.options.onDismiss?.();
    }
  };

  const isConfirm = active.kind === 'confirm';
  const isDestructive = isConfirm && Boolean(active.options.destructive);

  const visual: ToneVisual = isConfirm
    ? isDestructive
      ? {
          eyebrow: 'Tindakan tidak dapat dibatalkan',
          eyebrowColor: colors.rosyDark,
          iconColor: colors.rosy,
          badgeBg: colors.rosySoft,
          badgeBorder: colors.rosyBorder,
          buttonBg: colors.rosy,
          Icon: ShieldAlert,
        }
      : {
          eyebrow: 'Konfirmasi tindakan',
          eyebrowColor: colors.textSubtle,
          iconColor: colors.baltic,
          badgeBg: colors.balticSoft,
          badgeBorder: colors.border,
          buttonBg: colors.baltic,
          Icon: Info,
        }
    : getAlertToneVisual(active.options.tone ?? 'info', colors, isDark);

  const BadgeIcon = visual.Icon;
  const primaryLabel = isConfirm
    ? active.options.confirmText
    : (active.options.confirmText ?? 'Mengerti');

  return (
    <Modal
      transparent
      visible
      animationType="fade"
      statusBarTranslucent
      onRequestClose={handleDismiss}
    >
      <View style={styles.overlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isConfirm ? 'Tutup dialog konfirmasi' : 'Tutup dialog informasi'}
          onPress={handleDismiss}
          style={StyleSheet.absoluteFill}
        >
          <View style={[styles.backdrop, { backgroundColor: colors.scrim }]} />
        </Pressable>

        <View
          accessibilityViewIsModal
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
          onStartShouldSetResponder={() => true}
        >
          <View style={styles.headerRow}>
            <View
              style={[
                styles.iconBadge,
                {
                  backgroundColor: visual.badgeBg,
                  borderColor: visual.badgeBorder,
                },
              ]}
            >
              <BadgeIcon size={20} color={visual.iconColor} strokeWidth={2.2} />
            </View>

            <View style={styles.titleBlock}>
              <Text style={[styles.eyebrow, { color: visual.eyebrowColor }]}>
                {visual.eyebrow}
              </Text>
              <Text style={[styles.title, { color: colors.textPrimary }]}>
                {active.options.title}
              </Text>
            </View>
          </View>

          <Text style={[styles.message, { color: colors.textSecondary }]}>
            {active.options.message}
          </Text>

          {isConfirm ? (
            <View style={styles.actionRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={active.options.cancelText ?? 'Batal'}
                onPress={handleDismiss}
                style={({ pressed }) => [
                  styles.cancelBtn,
                  { backgroundColor: colors.background, borderColor: colors.border },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.cancelText, { color: colors.textSecondary }]}>
                  {active.options.cancelText ?? 'Batal'}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={primaryLabel}
                onPress={handlePrimary}
                style={({ pressed }) => [
                  styles.confirmBtn,
                  { backgroundColor: visual.buttonBg },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.confirmText}>{primaryLabel}</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={primaryLabel}
              onPress={handlePrimary}
              style={({ pressed }) => [
                styles.singleBtn,
                { backgroundColor: visual.buttonBg },
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.confirmText}>{primaryLabel}</Text>
            </Pressable>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: 20,
    gap: 14,
    shadowColor: '#0D2336',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 22,
    elevation: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: Radius.lg,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBlock: {
    flex: 1,
    gap: 2,
  },
  eyebrow: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 11,
  },
  title: {
    fontFamily: FontFamily.displayBold,
    fontSize: 17,
    lineHeight: 22,
  },
  message: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 13.5,
    lineHeight: 20,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
  cancelBtn: {
    flex: 1,
    height: 46,
    borderRadius: Radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  cancelText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 13.5,
  },
  confirmBtn: {
    flex: 1.25,
    height: 46,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  singleBtn: {
    width: '100%',
    height: 46,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    marginTop: 2,
  },
  confirmText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 13.5,
    color: '#FCFCFA',
  },
  pressed: {
    opacity: 0.8,
  },
});
