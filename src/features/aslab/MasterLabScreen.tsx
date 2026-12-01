import { useRouter } from 'expo-router';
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
import { Colors, FontFamily, MaxContentWidth, Radius } from '@/constants/theme';
import { useAuth } from '@/features/auth';
import { applyGlobalAttendancePolicy, useLabs } from '@/features/labs/firestore-labs';
import { APP_ROUTES } from '@/features/navigation';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { showAlert } from '@/lib/cross-platform-alert';

import ClassesScreen from '@/features/practicum/ClassesScreen';
import { LabEditorPanel } from './LabEditorScreen';
import LabMemberTransferScreen from './LabMemberTransferScreen';
import {
  makeGlobalPolicyDraft,
  resolveGlobalAttendancePolicy,
  validateGlobalPolicyDraft,
  type GlobalAttendancePolicyDraft,
} from './lab-form';

type MasterLabTab = 'global' | 'editor' | 'classes' | 'transfer';

const MENU_TABS: readonly { value: MasterLabTab; label: string }[] = [
  { value: 'global', label: 'Konfigurasi Global' },
  { value: 'editor', label: 'Kelola Lab' },
  { value: 'classes', label: 'Kelola Kelas' },
  { value: 'transfer', label: 'Pindah Mahasiswa' },
];

export default function MasterLabScreen() {
  const { user } = useAuth();
  if (user?.role !== 'aslab') return null;
  return <MasterLabHub key={user.uid} userId={user.uid} displayName={user.displayName} />;
}

function MasterLabHub({ userId, displayName }: { userId: string; displayName: string }) {
  const router = useRouter();
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const { labs, loading, error, retry } = useLabs();
  const [activeTab, setActiveTab] = useState<MasterLabTab>('global');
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
        `Cakupan lokasi ${result.data.radiusMeters} m, toleransi ${result.data.defaultGracePeriodMinutes} menit, dan denda Rp${result.data.defaultFineAmount.toLocaleString('id-ID')}/menit diterapkan ke ${summary.updatedLabsCount} lab.${sessionNote}`,
      );
    } catch {
      setGlobalError('Pengaturan presensi global gagal disimpan. Periksa koneksi dan coba lagi.');
    } finally {
      writing.current = false;
      setGlobalBusy(false);
    }
  }

  function handleSelectTab(tab: MasterLabTab) {
    setActiveTab(tab);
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
        <View
          style={[
            styles.viewBar,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          {MENU_TABS.map((option) => {
            const active = activeTab === option.value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => handleSelectTab(option.value)}
                style={({ pressed }) => [
                  styles.viewSegment,
                  active && { backgroundColor: colors.baltic },
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={[
                    styles.viewSegmentText,
                    {
                      color: active ? '#FCFCFA' : colors.textSecondary,
                      fontFamily: active ? FontFamily.sansBold : FontFamily.sansMedium,
                    },
                  ]}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {activeTab === 'global' ? (
          <>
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
                {globalPolicy.hasInconsistentValues ? (
                  <Text style={[styles.noticeText, { color: colors.pacificDark }]}>
                    Beberapa lab saat ini memiliki nilai berbeda. Simpan di sini untuk menyeragamkan semua lab.
                  </Text>
                ) : null}
                <View style={styles.field}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>
                    Cakupan lokasi presensi (meter)
                  </Text>
                  <TextInput
                    accessibilityLabel="Cakupan lokasi presensi (meter)"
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
                    Toleransi keterlambatan (menit)
                  </Text>
                  <TextInput
                    accessibilityLabel="Toleransi keterlambatan (menit)"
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
                <View style={styles.field}>
                  <Text style={[styles.label, { color: colors.textSecondary }]}>
                    Denda keterlambatan per menit (Rp)
                  </Text>
                  <TextInput
                    accessibilityLabel="Denda keterlambatan per menit (Rp)"
                    value={globalDraft.defaultFineAmount}
                    onChangeText={(value) => {
                      setGlobalDraftOverride((current) => ({
                        ...(current ?? makeGlobalPolicyDraft(globalPolicy)),
                        defaultFineAmount: value,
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
          </>
        ) : activeTab === 'editor' ? (
          <LabEditorPanel
            userId={userId}
            labs={labs}
            loading={loading}
            error={error}
            retry={retry}
          />
        ) : activeTab === 'classes' ? (
          <ClassesScreen embedded />
        ) : (
          <LabMemberTransferScreen embedded />
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 112 },
  body: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', padding: 16, gap: 14 },
  viewBar: {
    flexDirection: 'row',
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  viewSegment: {
    flex: 1,
    height: 36,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  viewSegmentText: {
    fontSize: 12,
  },
  card: { borderWidth: 1, borderRadius: Radius.xl, padding: 16, gap: 14 },
  button: { minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 14, borderRadius: Radius.md, maxWidth: '100%' },
  field: { gap: 5 },
  input: { borderWidth: 1, borderRadius: Radius.md, paddingHorizontal: 12, minHeight: 44, fontFamily: FontFamily.sansRegular },
  label: { fontFamily: FontFamily.sansMedium, fontSize: 14 },
  sectionTitle: { fontFamily: FontFamily.sansBold, fontSize: 14 },
  noticeText: { fontFamily: FontFamily.sansMedium, fontSize: 12, lineHeight: 17 },
  pressed: { opacity: 0.72 },
});
