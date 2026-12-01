import { useRouter } from 'expo-router';
import { Bell, LogOut, Receipt } from 'lucide-react-native';
import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AppHeader, getFirstName, SubScreenHeader } from '@/components/ui/app-header';
import { Colors, FontFamily, MaxContentWidth } from '@/constants/theme';
import { useAuth } from '@/features/auth';
import { APP_ROUTES } from '@/features/navigation';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { confirmAction, showAlert } from '@/lib/cross-platform-alert';
import { subscribeWebPush } from '@/features/notifications/web-push';

export default function ProfilScreen() {
  const router = useRouter();
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const { user, logout } = useAuth();
  const [isEnablingPush, setIsEnablingPush] = useState(false);

  if (!user) return null;

  const isAslab = user.role === 'aslab';
  const isAssistant = user.role === 'assistant';
  const canViewPayments = isAslab;
  const roleLabel = isAslab ? 'Asisten Laboratorium' : isAssistant ? 'Asisten Praktikum' : 'Praktikan';
  const enableNotifications = async () => {
    setIsEnablingPush(true);
    try {
      const result = await subscribeWebPush(user.uid, true);
      if (result === 'enabled') {
        showAlert('Notifikasi aktif', 'Browser ini dapat menerima notifikasi praktikum.');
      } else if (result === 'blocked') {
        showAlert('Izin notifikasi belum diberikan', 'Izinkan notifikasi situs ini melalui pengaturan browser, lalu coba lagi.');
      } else if (result === 'unsupported') {
        showAlert('Browser belum mendukung push', 'Buka aplikasi ini di browser yang mendukung notifikasi web.');
      } else if (result === 'failed') {
        showAlert('Notifikasi belum aktif', 'Pendaftaran ke layanan notifikasi gagal. Coba lagi.');
      }
    } finally {
      setIsEnablingPush(false);
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {isAssistant ? (
          <SubScreenHeader
            backLabel="Kembali"
            onBack={() =>
              router.canGoBack()
                ? router.back()
                : router.replace(APP_ROUTES.HOME as never)
            }
            title={`Hai, ${getFirstName(user.displayName)}`}
            subtitle="Profil Asisten Praktikum"
            rightBadgeLabel={user.identifier}
            rightBadgeTone="mono"
          />
        ) : (
          <AppHeader
            eyebrow={isAslab ? 'Profil Asisten Laboratorium' : 'Profil Praktikan'}
            title={`Hai, ${getFirstName(user.displayName)}`}
            monoBadge={isAslab ? user.identifier : `NIM ${user.identifier}`}
            statusBadge="Aktif"
          />
        )}

        <View style={styles.bodyContainer}>
          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <ProfileRow label="Nama lengkap" value={user.displayName} colors={colors} />
            <ProfileRow
              label={
                isAslab
                  ? 'Kode Asisten Laboratorium'
                  : isAssistant
                    ? 'Kode Asisten Praktikum'
                    : 'NIM'
              }
              value={user.identifier}
              colors={colors}
              mono
            />
            <ProfileRow
              label="Peran"
              value={roleLabel}
              colors={colors}
            />
            <ProfileRow label="Semester" value="Semester Genap 2026/2027" colors={colors} isLast />
          </View>

          {canViewPayments ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push(APP_ROUTES.PAYMENT_HISTORY as never)}
              style={({ pressed }) => [
                styles.logoutBtn,
                { backgroundColor: colors.pacificSoft, borderColor: colors.pacificLight },
                pressed && styles.pressed,
              ]}
            >
              <Receipt size={16} color={colors.pacificDark} strokeWidth={2} />
              <Text style={[styles.logoutText, { color: colors.pacificDark }]}>
                Riwayat Pembayaran & Denda
              </Text>
            </Pressable>
          ) : null}

          {Platform.OS === 'web' && (
            <Pressable
              accessibilityRole="button"
              disabled={isEnablingPush}
              onPress={() => void enableNotifications()}
              style={({ pressed }) => [
                styles.logoutBtn,
                { backgroundColor: colors.balticSoft, borderColor: colors.border },
                pressed && styles.pressed,
              ]}
            >
              <Bell size={16} color={colors.baltic} />
              <Text style={[styles.logoutText, { color: colors.baltic }]}>
                {isEnablingPush ? 'Mengaktifkan...' : 'Aktifkan Notifikasi Browser'}
              </Text>
            </Pressable>
          )}

          <Pressable
            accessibilityRole="button"
            onPress={() =>
              confirmAction({
                title: 'Keluar dari Akun?',
                message:
                  'Anda akan keluar dari sesi saat ini dan perlu masuk kembali untuk mengakses aplikasi.',
                confirmText: 'Keluar Akun',
                destructive: true,
                onConfirm: () => void logout(),
              })
            }
            style={({ pressed }) => [
              styles.logoutBtn,
              { backgroundColor: colors.rosySoft, borderColor: colors.rosyBorder },
              pressed && styles.pressed,
            ]}
          >
            <LogOut size={16} color={colors.rosy} strokeWidth={2.1} />
            <Text style={[styles.logoutText, { color: colors.rosy }]}>Keluar Akun</Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

function ProfileRow({
  label,
  value,
  colors,
  mono = false,
  isLast = false,
}: {
  label: string;
  value: string;
  colors: (typeof Colors)[keyof typeof Colors];
  mono?: boolean;
  isLast?: boolean;
}) {
  return (
    <View
      style={[
        styles.row,
        !isLast && { borderBottomWidth: 1, borderBottomColor: colors.border },
      ]}
    >
      <Text style={[styles.rowLabel, { color: colors.textSubtle }]}>{label}</Text>
      <Text
        style={[
          styles.rowValue,
          { color: colors.textPrimary },
          mono && styles.monoValue,
        ]}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 112,
    gap: 14,
  },
  bodyContainer: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: 14,
    gap: 12,
  },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 14,
  },
  rowLabel: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 13,
  },
  rowValue: {
    flex: 1,
    textAlign: 'right',
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 13.5,
  },
  monoValue: {
    fontFamily: FontFamily.monoMedium,
    fontVariant: ['tabular-nums'],
  },
  logoutBtn: {
    height: 48,
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  logoutText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 14,
  },
  pressed: {
    opacity: 0.78,
  },
});
