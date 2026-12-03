import { useRouter } from 'expo-router';
import { ChevronDown } from 'lucide-react-native';
import { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';

import { SubScreenHeader } from '@/components/ui/app-header';
import { FlyAwayBottomSheet } from '@/components/ui/fly-away-bottom-sheet';
import { PickerBottomSheet } from '@/components/ui/picker-bottom-sheet';
import { Colors, FontFamily, MaxContentWidth, Radius } from '@/constants/theme';
import { useAuth } from '@/features/auth';
import { FSM_UNDIP_LABS } from '@/features/labs/fsm-undip-labs';
import { deleteUnusedLab, saveLab, setLabActive, useLabs, type StoredLab } from '@/features/labs/firestore-labs';
import { LabCoordinatePicker } from '@/features/maps/lab-coordinate-picker';
import { APP_ROUTES } from '@/features/navigation';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { confirmAction, showAlert } from '@/lib/cross-platform-alert';

import {
  makeLabDraft,
  parseLabNumber,
  resolveGlobalAttendancePolicy,
  validateLabDraft,
  type LabDraft,
} from './lab-form';

const NEW_LAB_OPTION_VALUE = '__new_lab__';

function labDeletionErrorMessage(error: unknown): string {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  switch (code) {
    case 'functions/failed-precondition':
      return 'Lab ini tidak dapat dihapus karena masih terhubung dengan kelas praktikum. Pindahkan kelas ke lab lain terlebih dahulu.';
    case 'functions/not-found':
      return 'Layanan hapus lab belum tersedia di Firebase. Fungsi deleteUnusedLab perlu di-deploy.';
    case 'functions/unauthenticated':
      return 'Sesi login sudah tidak berlaku. Masuk kembali lalu coba hapus lab.';
    case 'functions/permission-denied':
      return 'Hanya akun Aslab yang dapat menghapus laboratorium.';
    case 'functions/unavailable':
    case 'functions/deadline-exceeded':
      return 'Layanan hapus lab belum merespons. Periksa koneksi lalu coba lagi.';
    default:
      return 'Penghapusan lab gagal. Coba lagi.';
  }
}

type Field = {
  key: keyof LabDraft;
  label: string;
  placeholder?: string;
  keyboardType?: TextInputProps['keyboardType'];
};

const DETAILS: Field[] = [
  { key: 'name', label: 'Nama laboratorium', placeholder: 'Contoh: Lab Jaringan Komputer' },
  { key: 'building', label: 'Gedung', placeholder: 'Contoh: Gedung E FSM' },
  { key: 'floor', label: 'Lantai (opsional)', placeholder: 'Contoh: 2', keyboardType: 'number-pad' },
  { key: 'capacity', label: 'Kapasitas (kursi)', placeholder: 'Contoh: 32', keyboardType: 'number-pad' },
  { key: 'roomCode', label: 'Kode ruang', placeholder: 'Contoh: E202' },
];

const LOCATION: Field[] = [
  { key: 'latitude', label: 'Latitude', placeholder: 'Contoh: -7.048900', keyboardType: 'numbers-and-punctuation' },
  { key: 'longitude', label: 'Longitude', placeholder: 'Contoh: 110.440800', keyboardType: 'numbers-and-punctuation' },
];

export default function LabEditorScreen() {
  const { user } = useAuth();
  if (user?.role !== 'aslab') return null;
  return <LabEditorRouteContent key={user.uid} userId={user.uid} />;
}

function LabEditorRouteContent({ userId }: { userId: string }) {
  const router = useRouter();
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const { labs, loading, error, retry } = useLabs();

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <SubScreenHeader
        backLabel="Master Lab"
        onBack={() =>
          router.canGoBack()
            ? router.back()
            : router.replace(APP_ROUTES.MASTER_LAB as never)
        }
        title="Editor Laboratorium"
        subtitle="Tambah, ubah detail, titik lokasi, atau status ruang laboratorium."
      />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
      >
        <View style={styles.body}>
          <LabEditorPanel
            userId={userId}
            labs={labs}
            loading={loading}
            error={error}
            retry={retry}
          />
        </View>
      </ScrollView>
    </View>
  );
}

export function LabEditorPanel({
  userId,
  labs,
  loading,
  error,
  retry,
}: {
  userId: string;
  labs: readonly StoredLab[];
  loading: boolean;
  error: string | null;
  retry: () => void;
}) {
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const globalPolicy = useMemo(() => resolveGlobalAttendancePolicy(labs), [labs]);
  const [selection, setSelection] = useState<string | null>(null);
  const selectedLab = labs.find((lab) => lab.id === selection);
  const [draft, setDraft] = useState(() => makeLabDraft(undefined, globalPolicy));
  const [pickerVisible, setPickerVisible] = useState(false);
  const [mapSelection, setMapSelection] = useState<{ latitude: number; longitude: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const [formError, setFormError] = useState<string | null>(null);

  function selectLab(id: string | null) {
    setSelection(id);
    setDraft(makeLabDraft(labs.find((lab) => lab.id === id), globalPolicy));
    setFormError(null);
  }

  async function save() {
    if (writing.current || (selection && !selectedLab)) return;
    const result = validateLabDraft({
      ...draft,
      radiusMeters: String(globalPolicy.radiusMeters),
      defaultGracePeriodMinutes: String(globalPolicy.defaultGracePeriodMinutes),
      defaultFineAmount: String(globalPolicy.defaultFineAmount),
    });
    if ('error' in result) {
      setFormError(result.error);
      return;
    }
    writing.current = true;
    setBusy(true);
    setFormError(null);
    try {
      const id = await saveLab(result.data, userId, selectedLab);
      setSelection(id);
      showAlert('Lab tersimpan', 'Perubahan laboratorium berhasil disimpan.');
    } catch {
      setFormError('Perubahan lab tidak dapat disimpan. Periksa koneksi dan coba lagi.');
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  function confirmStatusChange() {
    if (!selectedLab || writing.current) return;
    const { id, name, isActive } = selectedLab;
    const action = isActive ? 'Nonaktifkan' : 'Aktifkan';
    confirmAction({
      title: `${action} laboratorium?`,
      message: isActive
        ? `${name} tidak akan tersedia saat memilih lab untuk sesi baru. Data sesi lama tetap tersimpan.`
        : `${name} akan tersedia kembali untuk sesi baru.`,
      confirmText: action,
      destructive: isActive,
      onConfirm: async () => {
        if (writing.current) return;
        writing.current = true;
        setBusy(true);
        try {
          await setLabActive(id, !isActive);
        } catch {
          showAlert('Status lab gagal diubah', 'Periksa koneksi dan coba lagi.');
        } finally {
          writing.current = false;
          setBusy(false);
        }
      },
    });
  }

  function confirmLabDeletion() {
    if (!selectedLab || writing.current) return;
    const { id, name } = selectedLab;
    confirmAction({
      title: 'Hapus laboratorium?',
      message: `${name} akan dihapus secara permanen jika sudah tidak terhubung dengan kelas praktikum.`,
      confirmText: 'Hapus lab',
      destructive: true,
      onConfirm: async () => {
        if (writing.current) return;
        writing.current = true;
        setBusy(true);
        setFormError(null);
        try {
          await deleteUnusedLab(id);
          selectLab(null);
          showAlert('Lab dihapus', `${name} berhasil dihapus.`);
        } catch (error) {
          showAlert('Lab tidak dapat dihapus', labDeletionErrorMessage(error));
        } finally {
          writing.current = false;
          setBusy(false);
        }
      },
    });
  }

  function renderField({ key, label, placeholder, keyboardType }: Field) {
    return (
      <View key={key} style={styles.field}>
        <Text style={[styles.label, { color: colors.textSecondary }]}>{label}</Text>
        <TextInput
          accessibilityLabel={label}
          value={draft[key]}
          placeholder={placeholder}
          placeholderTextColor={colors.textSubtle}
          onChangeText={(value) => setDraft((current) => ({ ...current, [key]: value }))}
          keyboardType={keyboardType}
          editable={!busy}
          style={[
            styles.input,
            {
              color: colors.textPrimary,
              borderColor: colors.border,
              backgroundColor: colors.background,
            },
          ]}
        />
      </View>
    );
  }

  function openMap() {
    const latitude = parseLabNumber(draft.latitude);
    const longitude = parseLabNumber(draft.longitude);
    setMapSelection({
      latitude: Math.abs(latitude) <= 90 ? latitude : FSM_UNDIP_LABS[0].latitude,
      longitude: Math.abs(longitude) <= 180 ? longitude : FSM_UNDIP_LABS[0].longitude,
    });
  }

  const options = useMemo(
    () => [
      {
        value: NEW_LAB_OPTION_VALUE,
        label: 'Tambah lab baru',
        subtitle: 'Isi data laboratorium baru dari awal',
      },
      ...labs.map((lab) => ({
        value: lab.id,
        label: lab.name,
        subtitle: `${lab.building} · ${lab.isActive ? 'Aktif' : 'Nonaktif'}`,
      })),
    ],
    [labs],
  );
  const actionsDisabled = busy || loading || Boolean(error);

  return (
    <>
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
        <>
          <View style={styles.field}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
              Pilih laboratorium
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Pilih laboratorium"
              disabled={actionsDisabled}
              onPress={() => setPickerVisible(true)}
              style={({ pressed }) => [
                styles.dropdown,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.dropdownTextWrap}>
                <Text
                  style={[styles.dropdownLabel, { color: colors.textPrimary }]}
                  numberOfLines={1}
                >
                  {selectedLab?.name ?? 'Tambah lab baru'}
                </Text>
                <Text
                  style={[styles.dropdownSubtitle, { color: colors.textSecondary }]}
                  numberOfLines={1}
                >
                  {selectedLab
                    ? `${selectedLab.building} · ${selectedLab.isActive ? 'Aktif' : 'Nonaktif'}`
                    : 'Isi data laboratorium baru dari awal'}
                </Text>
              </View>
              <ChevronDown size={18} color={colors.textSubtle} strokeWidth={2} />
            </Pressable>
          </View>
          <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surface }]}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>
              {selection ? 'Detail laboratorium' : 'Tambah lab baru'}
            </Text>
            {selectedLab ? (
              <Text style={{ color: colors.textSecondary }}>
                Status: {selectedLab.isActive ? 'Aktif' : 'Nonaktif'}
              </Text>
            ) : null}
            {DETAILS.map(renderField)}
            <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>
              Lokasi dan presensi
            </Text>
            <Pressable
              accessibilityRole="button"
              disabled={actionsDisabled}
              onPress={openMap}
              style={[styles.button, { backgroundColor: colors.pacificSoft }]}
            >
              <Text style={[styles.label, { color: colors.pacificDark }]}>Pilih titik dari peta</Text>
            </Pressable>
            {LOCATION.map(renderField)}
            {formError ? (
              <Text accessibilityRole="alert" style={{ color: colors.rosyDark }}>
                {formError}
              </Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              disabled={actionsDisabled || Boolean(selection && !selectedLab)}
              onPress={() => void save()}
              style={[styles.button, { backgroundColor: colors.baltic, opacity: busy ? 0.6 : 1 }]}
            >
              <Text style={[styles.label, { color: '#fff' }]}>
                {busy ? 'Memproses…' : 'Simpan lab'}
              </Text>
            </Pressable>
            {selectedLab ? (
              <>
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
                <Pressable
                  accessibilityRole="button"
                  disabled={actionsDisabled}
                  onPress={confirmLabDeletion}
                  style={[styles.button, styles.deleteButton, { borderColor: colors.rosyBorder, opacity: busy ? 0.6 : 1 }]}
                >
                  <Text style={[styles.label, { color: colors.rosyDark }]}>Hapus lab</Text>
                </Pressable>
              </>
            ) : null}
          </View>
        </>
      )}
      <PickerBottomSheet
        visible={pickerVisible}
        onClose={() => setPickerVisible(false)}
        title="Pilih laboratorium"
        subtitle="Pilih lab untuk diedit atau tambah lab baru dari awal"
        options={options}
        selectedValue={selection ?? NEW_LAB_OPTION_VALUE}
        onSelect={(value) => selectLab(value === NEW_LAB_OPTION_VALUE ? null : value)}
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
              radiusMeters={globalPolicy.radiusMeters}
              onSelectCoordinate={setMapSelection}
            />
            <Text style={{ color: colors.textPrimary }}>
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
              <Text style={[styles.label, { color: '#fff' }]}>Gunakan titik ini</Text>
            </Pressable>
          </View>
        ) : null}
      </FlyAwayBottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingBottom: 40 },
  body: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', padding: 16, gap: 14 },
  card: { borderWidth: 1, borderRadius: Radius.xl, padding: 16, gap: 14 },
  dropdown: {
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  dropdownTextWrap: { flex: 1, gap: 2 },
  dropdownLabel: { fontFamily: FontFamily.sansSemiBold, fontSize: 14 },
  dropdownSubtitle: { fontFamily: FontFamily.sansRegular, fontSize: 12 },
  button: { minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 14, borderRadius: Radius.md, maxWidth: '100%' },
  deleteButton: { borderWidth: 1 },
  field: { gap: 5 },
  input: { borderWidth: 1, borderRadius: Radius.md, paddingHorizontal: 12, minHeight: 44, fontFamily: FontFamily.sansRegular },
  label: { fontFamily: FontFamily.sansMedium, fontSize: 14 },
  sectionTitle: { fontFamily: FontFamily.sansBold, fontSize: 14 },
  title: { fontFamily: FontFamily.displayBold, fontSize: 18 },
  pressed: { opacity: 0.72 },
  mapBody: { padding: 16, gap: 12 },
});
