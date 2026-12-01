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
import { FlyAwayBottomSheet } from '@/components/ui/fly-away-bottom-sheet';
import { PickerBottomSheet } from '@/components/ui/picker-bottom-sheet';
import { BottomTabInset, Colors, FontFamily, MaxContentWidth } from '@/constants/theme';
import { useAuth } from '@/features/auth';
import { applyGlobalAttendancePolicy, useLabs } from '@/features/labs/firestore-labs';
import { APP_ROUTES } from '@/features/navigation';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { showAlert } from '@/lib/cross-platform-alert';

import { makeLabDraft, parseLabNumber, validateLabDraft, type LabDraft } from './lab-form';

type Field = {
  key: keyof LabDraft;
  label: string;
  keyboardType?: TextInputProps['keyboardType'];
};

const DETAILS: Field[] = [
  { key: 'name', label: 'Nama laboratorium' },
  { key: 'building', label: 'Gedung (opsional)' },
  { key: 'floor', label: 'Lantai (opsional)', keyboardType: 'number-pad' },
  { key: 'capacity', label: 'Kapasitas (kursi)', keyboardType: 'number-pad' },
  { key: 'roomCode', label: 'Kode ruang' },
];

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

  const radius = parseLabNumber(draft.radiusMeters);
  const options = labs.map((lab) => ({
    value: lab.id,
    label: lab.name,
    subtitle: [lab.building, lab.isActive ? 'Aktif' : 'Nonaktif'].filter(Boolean).join(' · '),
  }));
  const actionsDisabled = busy || loading || Boolean(error);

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
        <Link href={APP_ROUTES.LAB_MEMBER_TRANSFER as never} asChild>
          <Pressable
            accessibilityRole="link"
            style={StyleSheet.flatten([styles.button, { backgroundColor: colors.pacificSoft }])}
          >
            <Text style={[styles.label, { color: colors.pacificDark }]}>Pindahkan anggota lab</Text>
          </Pressable>
        </Link>
        {loading ? (
          <ActivityIndicator accessibilityLabel="Memuat data laboratorium" color={colors.baltic} />
        ) : error ? (
          <View style={styles.field}>
            <Text accessibilityRole="alert" style={[styles.bodyText, { color: colors.rosyDark }]}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={retry} style={styles.button}>
              <Text style={[styles.label, { color: colors.pacificDark }]}>Coba lagi</Text>
            </Pressable>
          </View>
        ) : (
          <>
            {labs.length === 0 ? (
              <Text style={[styles.bodyText, { color: colors.textSecondary }]}>Belum ada lab. Tambahkan lab pertama di bawah.</Text>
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
            <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surface }]}>
              <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>
                {selection ? 'Detail laboratorium' : 'Laboratorium baru'}
              </Text>
              {selectedLab ? (
                <Text style={[styles.bodyText, { color: colors.textSecondary }]}>Status: {selectedLab.isActive ? 'Aktif' : 'Nonaktif'}</Text>
              ) : null}
              {DETAILS.map(renderField)}
              <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>Lokasi dan presensi</Text>
              <Pressable
                accessibilityRole="button"
                disabled={actionsDisabled}
                onPress={openMap}
                style={[styles.button, { backgroundColor: colors.pacificSoft }]}
              >
                <Text style={[styles.label, { color: colors.pacificDark }]}>Pilih titik dari peta</Text>
              </Pressable>
              {LOCATION.map(renderField)}
              {ATTENDANCE.map(renderField)}
              {formError ? <Text accessibilityRole="alert" style={[styles.bodyText, { color: colors.rosyDark }]}>{formError}</Text> : null}
              <Pressable
                accessibilityRole="button"
                disabled={actionsDisabled || Boolean(selection && !selectedLab)}
                onPress={() => void save()}
                style={[styles.button, { backgroundColor: colors.baltic, opacity: busy ? 0.6 : 1 }]}
              >
                <Text style={[styles.label, { color: Colors.light.surface }]}>{busy ? 'Memproses…' : 'Simpan lab'}</Text>
              </Pressable>
              {selectedLab ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={actionsDisabled}
                  onPress={confirmStatusChange}
                  style={[styles.button, { backgroundColor: colors.rosySoft }]}
                >
                  <Text style={[styles.label, { color: colors.rosyDark }]}>
                    {selectedLab.isActive ? 'Nonaktifkan lab' : 'Aktifkan kembali lab'}
                  </Text>
                </Pressable>
              ) : null}
            </View>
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
      <PickerBottomSheet
        visible={pickerVisible}
        onClose={() => setPickerVisible(false)}
        title="Pilih laboratorium"
        options={options}
        selectedValue={selection ?? ''}
        onSelect={selectLab}
      />
      <FlyAwayBottomSheet
        visible={mapSelection !== null}
        onClose={() => setMapSelection(null)}
        title="Pilih titik laboratorium"
        maxHeight="84%"
      >
        {mapSelection ? (
          <View style={styles.mapBody}>
            <LabCoordinatePicker
              {...mapSelection}
              radiusMeters={radius >= 10 && radius <= 500 ? radius : DEFAULT_LAB_RADIUS_METERS}
              onSelectCoordinate={setMapSelection}
            />
            <Text style={[styles.bodyText, { color: colors.textPrimary }]}>
              {mapSelection.latitude.toFixed(6)}, {mapSelection.longitude.toFixed(6)}
            </Text>
            <Pressable
              accessibilityRole="button"
              style={[styles.button, { backgroundColor: colors.baltic }]}
              onPress={() => {
                setDraft((current) => ({
                  ...current,
                  latitude: String(mapSelection.latitude),
                  longitude: String(mapSelection.longitude),
                }));
                setMapSelection(null);
              }}
            >
              <Text style={[styles.label, { color: Colors.light.surface }]}>Gunakan titik ini</Text>
            </Pressable>
          </View>
        ) : null}
      </FlyAwayBottomSheet>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: BottomTabInset + 16 },
  body: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', padding: 16, gap: 14 },
  viewBar: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  viewSegment: {
    flex: 1,
    height: 36,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  viewSegmentText: {
    fontSize: 12,
  },
  card: { borderWidth: 1, borderRadius: 18, padding: 16, gap: 14 },
  button: { minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 14, borderRadius: 12, maxWidth: '100%' },
  field: { gap: 5 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, minHeight: 44, fontFamily: FontFamily.sansRegular },
  label: { fontFamily: FontFamily.sansMedium, fontSize: 14 },
  bodyText: { fontFamily: FontFamily.sansRegular, fontSize: 13, lineHeight: 18 },
  title: { fontFamily: FontFamily.displayBold, fontSize: 18 },
  mapBody: { padding: 16, gap: 12 },
});
