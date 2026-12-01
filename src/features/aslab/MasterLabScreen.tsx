import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { AppHeader, getFirstName } from '@/components/ui/app-header';
import { Colors, FontFamily, MaxContentWidth } from '@/constants/theme';
import { useAuth } from '@/features/auth';
import { applyGlobalAttendancePolicy, useLabs } from '@/features/labs/firestore-labs';
import { APP_ROUTES } from '@/features/navigation';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { showAlert } from '@/lib/cross-platform-alert';

import {
  makeGlobalPolicyDraft,
  resolveGlobalAttendancePolicy,
  validateGlobalPolicyDraft,
  type GlobalAttendancePolicyDraft,
} from './lab-form';

export default function MasterLabScreen() {
  const { user } = useAuth();
  if (user?.role !== 'aslab') return null;
  return <MasterLabHub key={user.uid} userId={user.uid} displayName={user.displayName} />;
}

function MasterLabHub({ userId, displayName }: { userId: string; displayName: string }) {
  const router = useRouter();
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const { labs, loading, error, retry } = useLabs();
  const globalPolicy = useMemo(() => resolveGlobalAttendancePolicy(labs), [labs]);
  const [globalDraftOverride, setGlobalDraftOverride] =
    useState<GlobalAttendancePolicyDraft | null>(null);
  const globalDraft = useMemo(
    () => globalDraftOverride ?? makeGlobalPolicyDraft(globalPolicy),
    [globalDraftOverride, globalPolicy],
  );
  const [globalBusy, setGlobalBusy] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const writing = useRef(false);

  async function saveGlobalPolicy() {
    if (writing.current || labs.length === 0) return;
    const result = validateGlobalPolicyDraft(globalDraft);
    if ('error' in result) {
      setGlobalError(result.error);
      return;
    }

    writing.current = true;
    setGlobalBusy(true);
    setGlobalError(null);
    try {
      const summary = await applyGlobalAttendancePolicy(result.data, labs, userId);
      setGlobalDraftOverride(null);
      const sessionNote = summary.sessionsSyncSkipped
        ? ' Sinkronisasi sesi terjadwal/aktif dilewati karena izin aturan Firestore belum diperbarui.'
        : summary.updatedSessionsCount > 0
          ? ` ${summary.updatedSessionsCount} sesi terjadwal/aktif juga diperbarui.`
          : '';
      showAlert(
        'Pengaturan global disimpan',
        `Cakupan lokasi ${result.data.radiusMeters} m dan batas keterlambatan ${result.data.defaultGracePeriodMinutes} menit diterapkan ke ${summary.updatedLabsCount} lab.${sessionNote}`,
      );
    } catch {
      setGlobalError('Pengaturan presensi global gagal disimpan. Periksa koneksi dan coba lagi.');
    } finally {
      writing.current = false;
      setGlobalBusy(false);
    }
  }

  const actionsDisabled = globalBusy || loading || Boolean(error);

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
    >
      <AppHeader
        eyebrow="Master Data Laboratorium"
        title={`Hai, ${getFirstName(displayName)}`}
        monoBadge={`${labs.length} RUANG LAB`}
        statusBadge="Asisten Laboratorium"
        backLabel="Dashboard"
        onBack={() =>
          router.canGoBack()
            ? router.back()
            : router.replace(APP_ROUTES.DASHBOARD as never)
        }
      />
      <View style={styles.body}>
        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
          Alat data & anggota
        </Text>
        <View style={[styles.toolPanel, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(APP_ROUTES.CLASSES as never)}
            style={({ pressed }) => [styles.toolRow, pressed && styles.pressed]}
          >
            <View style={styles.toolTextWrap}>
              <Text style={[styles.toolTitle, { color: colors.textPrimary }]}>
                Kelola kelas praktikum
              </Text>
              <Text style={[styles.toolSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                Tambah, ubah, dan atur anggota kelas praktikum
              </Text>
            </View>
            <ChevronRight size={16} color={colors.textSubtle} strokeWidth={1.75} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(APP_ROUTES.LAB_MEMBER_TRANSFER as never)}
            style={({ pressed }) => [
              styles.toolRow,
              { borderTopWidth: 1, borderTopColor: colors.border },
              pressed && styles.pressed,
            ]}
          >
            <View style={styles.toolTextWrap}>
              <Text style={[styles.toolTitle, { color: colors.textPrimary }]}>
                Pindahkan anggota lab
              </Text>
              <Text style={[styles.toolSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                Transfer praktikan, asisten praktikum, atau asisten laboratorium
              </Text>
            </View>
            <ChevronRight size={16} color={colors.textSubtle} strokeWidth={1.75} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(APP_ROUTES.LAB_EDITOR as never)}
            style={({ pressed }) => [
              styles.toolRow,
              { borderTopWidth: 1, borderTopColor: colors.border },
              pressed && styles.pressed,
            ]}
          >
            <View style={styles.toolTextWrap}>
              <Text style={[styles.toolTitle, { color: colors.textPrimary }]}>
                Editor laboratorium
              </Text>
              <Text style={[styles.toolSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                Tambah, ubah detail, titik lokasi, atau status laboratorium
              </Text>
            </View>
            <ChevronRight size={16} color={colors.textSubtle} strokeWidth={1.75} />
          </Pressable>
        </View>

        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
          Pengaturan Presensi Global
        </Text>
        {loading ? (
          <ActivityIndicator accessibilityLabel="Memuat data laboratorium" color={colors.baltic} />
        ) : error ? (
          <View style={styles.field}>
            <Text accessibilityRole="alert" style={{ color: colors.textPrimary }}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={retry} style={styles.button}>
              <Text style={[styles.label, { color: colors.pacificDark }]}>Coba lagi</Text>
            </Pressable>
          </View>
        ) : (
          <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surface }]}>
            <Text style={[styles.helperText, { color: colors.textSecondary }]}>
              Cakupan lokasi presensi dan batasan keterlambatan waktu ini berlaku untuk semua laboratorium dan sesi praktikum.
            </Text>
            {globalPolicy.hasInconsistentValues ? (
              <Text style={[styles.noticeText, { color: colors.pacificDark }]}>
                Beberapa lab saat ini memiliki nilai berbeda. Simpan di sini untuk menyeragamkan semua lab.
              </Text>
            ) : null}
            <View style={styles.field}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>
                Cakupan lokasi presensi (10–500 meter)
              </Text>
              <TextInput
                accessibilityLabel="Cakupan lokasi presensi (10–500 meter)"
                value={globalDraft.radiusMeters}
                onChangeText={(value) => {
                  setGlobalDraftOverride((current) => ({
                    ...(current ?? makeGlobalPolicyDraft(globalPolicy)),
                    radiusMeters: value,
                  }));
                }}
                keyboardType="decimal-pad"
                editable={!actionsDisabled && labs.length > 0}
                style={[styles.input, {
                  color: colors.textPrimary,
                  borderColor: colors.border,
                  backgroundColor: colors.background,
                }]}
              />
            </View>
            <View style={styles.field}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>
                Batasan keterlambatan waktu (menit)
              </Text>
              <TextInput
                accessibilityLabel="Batasan keterlambatan waktu (menit)"
                value={globalDraft.defaultGracePeriodMinutes}
                onChangeText={(value) => {
                  setGlobalDraftOverride((current) => ({
                    ...(current ?? makeGlobalPolicyDraft(globalPolicy)),
                    defaultGracePeriodMinutes: value,
                  }));
                }}
                keyboardType="number-pad"
                editable={!actionsDisabled && labs.length > 0}
                style={[styles.input, {
                  color: colors.textPrimary,
                  borderColor: colors.border,
                  backgroundColor: colors.background,
                }]}
              />
            </View>
            {globalError ? (
              <Text accessibilityRole="alert" style={{ color: colors.rosyDark }}>
                {globalError}
              </Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              disabled={actionsDisabled || labs.length === 0}
              onPress={() => void saveGlobalPolicy()}
              style={[
                styles.button,
                {
                  backgroundColor: colors.baltic,
                  opacity: actionsDisabled || labs.length === 0 ? 0.6 : 1,
                },
              ]}
            >
              <Text style={[styles.label, { color: '#fff' }]}>
                {globalBusy ? 'Menerapkan…' : 'Terapkan ke semua lab'}
              </Text>
            </Pressable>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 112 },
  body: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', padding: 16, gap: 14 },
  card: { borderWidth: 1, borderRadius: 18, padding: 16, gap: 14 },
  button: { minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 14, borderRadius: 12, maxWidth: '100%' },
  field: { gap: 5 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, minHeight: 44, fontFamily: FontFamily.sansRegular },
  label: { fontFamily: FontFamily.sansMedium, fontSize: 14 },
  sectionTitle: { fontFamily: FontFamily.sansBold, fontSize: 14 },
  toolPanel: { borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  toolRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, gap: 12 },
  toolTextWrap: { flex: 1, gap: 2 },
  toolTitle: { fontFamily: FontFamily.sansSemiBold, fontSize: 14 },
  toolSubtitle: { fontFamily: FontFamily.sansRegular, fontSize: 12 },
  helperText: { fontFamily: FontFamily.sansRegular, fontSize: 13, lineHeight: 18 },
  noticeText: { fontFamily: FontFamily.sansMedium, fontSize: 12, lineHeight: 17 },
  pressed: { opacity: 0.72 },
});
