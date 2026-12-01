import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { useRef, useState } from 'react';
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

import { AppHeader, getFirstName } from '@/components/ui/app-header';
import { FlyAwayBottomSheet } from '@/components/ui/fly-away-bottom-sheet';
import { PickerBottomSheet } from '@/components/ui/picker-bottom-sheet';
import { Colors, FontFamily, MaxContentWidth } from '@/constants/theme';
import { useAuth } from '@/features/auth';
import { DEFAULT_LAB_RADIUS_METERS, FSM_UNDIP_LABS } from '@/features/labs/fsm-undip-labs';
import { saveLab, setLabActive, useLabs } from '@/features/labs/firestore-labs';
import { LabCoordinatePicker } from '@/features/maps/lab-coordinate-picker';
import { APP_ROUTES } from '@/features/navigation';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { confirmAction, showAlert } from '@/lib/cross-platform-alert';

import { makeLabDraft, parseLabNumber, validateLabDraft, type LabDraft } from './lab-form';

type Field = {
  key: keyof LabDraft;
  label: string;
  keyboardType?: TextInputProps['keyboardType'];
};

const DETAILS: Field[] = [
  { key: 'name', label: 'Nama laboratorium' },
  { key: 'building', label: 'Gedung' },
  { key: 'floor', label: 'Lantai (opsional)', keyboardType: 'number-pad' },
  { key: 'capacity', label: 'Kapasitas (kursi)', keyboardType: 'number-pad' },
  { key: 'roomCode', label: 'Kode ruang' },
  { key: 'courseId', label: 'Kode mata kuliah' },
  { key: 'courseName', label: 'Nama mata kuliah' },
];

const LOCATION: Field[] = [
  { key: 'latitude', label: 'Latitude', keyboardType: 'numbers-and-punctuation' },
  { key: 'longitude', label: 'Longitude', keyboardType: 'numbers-and-punctuation' },
  { key: 'radiusMeters', label: 'Radius presensi (10–500 meter)', keyboardType: 'decimal-pad' },
];

const ATTENDANCE: Field[] = [
  { key: 'defaultGracePeriodMinutes', label: 'Toleransi keterlambatan (menit)', keyboardType: 'number-pad' },
  { key: 'defaultFineAmount', label: 'Denda keterlambatan default (Rp)', keyboardType: 'number-pad' },
];

export default function MasterLabScreen() {
  const { user } = useAuth();
  if (user?.role !== 'aslab') return null;
  return <MasterLabEditor key={user.uid} userId={user.uid} displayName={user.displayName} />;
}

function MasterLabEditor({ userId, displayName }: { userId: string; displayName: string }) {
  const router = useRouter();
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const { labs, loading, error, retry } = useLabs();
  const [selection, setSelection] = useState<string | null>(null);
  const selectedLab = labs.find((lab) => lab.id === selection);
  const [draft, setDraft] = useState(() => makeLabDraft());
  const [pickerVisible, setPickerVisible] = useState(false);
  const [mapSelection, setMapSelection] = useState<{ latitude: number; longitude: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const [formError, setFormError] = useState<string | null>(null);

  function selectLab(id: string | null) {
    setSelection(id);
    setDraft(makeLabDraft(labs.find((lab) => lab.id === id)));
    setFormError(null);
  }

  async function save() {
    if (writing.current || (selection && !selectedLab)) return;
    const result = validateLabDraft(draft);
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

  function renderField({ key, label, keyboardType }: Field) {
    return (
      <View key={key} style={styles.field}>
        <Text style={[styles.label, { color: colors.textSecondary }]}>{label}</Text>
        <TextInput
          accessibilityLabel={label}
          value={draft[key]}
          onChangeText={(value) => setDraft((current) => ({ ...current, [key]: value }))}
          keyboardType={keyboardType}
          editable={!busy}
          style={[styles.input, {
            color: colors.textPrimary,
            borderColor: colors.border,
            backgroundColor: colors.background,
          }]}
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

  const radius = parseLabNumber(draft.radiusMeters);
  const options = labs.map((lab) => ({
    value: lab.id,
    label: lab.name,
    subtitle: `${lab.building} · ${lab.isActive ? 'Aktif' : 'Nonaktif'}`,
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
        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
          Alat data & anggota
        </Text>
        <View style={[styles.toolPanel, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(APP_ROUTES.BULK_INSERT as never)}
            style={({ pressed }) => [styles.toolRow, pressed && styles.pressed]}
          >
            <View style={styles.toolTextWrap}>
              <Text style={[styles.toolTitle, { color: colors.textPrimary }]}>
                Impor data lab dan anggota
              </Text>
              <Text style={[styles.toolSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                Unggah CSV/JSON laboratorium, praktikan, & asisten praktikum
              </Text>
            </View>
            <ChevronRight size={16} color={colors.textSubtle} strokeWidth={1.75} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(APP_ROUTES.CLASSES as never)}
            style={({ pressed }) => [
              styles.toolRow,
              { borderTopWidth: 1, borderTopColor: colors.border },
              pressed && styles.pressed,
            ]}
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
        </View>

        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
          Editor laboratorium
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
          <>
            {labs.length === 0 ? (
              <Text style={{ color: colors.textSecondary }}>Belum ada lab. Tambahkan lab pertama di bawah.</Text>
            ) : (
              <View style={styles.actions}>
                <Pressable
                  accessibilityRole="button"
                  disabled={actionsDisabled}
                  onPress={() => setPickerVisible(true)}
                  style={[styles.button, { backgroundColor: colors.pacificSoft }]}
                >
                  <Text style={[styles.label, { color: colors.pacificDark }]} numberOfLines={1}>
                    {selectedLab?.name ?? 'Pilih laboratorium'}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={actionsDisabled}
                  onPress={() => selectLab(null)}
                  style={[styles.button, { backgroundColor: colors.pacificSoft }]}
                >
                  <Text style={[styles.label, { color: colors.pacificDark }]}>Tambah lab</Text>
                </Pressable>
              </View>
            )}
            <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surface }]}>
              <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>
                {selection ? 'Detail laboratorium' : 'Laboratorium baru'}
              </Text>
              {selectedLab ? (
                <Text style={{ color: colors.textSecondary }}>Status: {selectedLab.isActive ? 'Aktif' : 'Nonaktif'}</Text>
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
              {formError ? <Text accessibilityRole="alert" style={{ color: colors.rosyDark }}>{formError}</Text> : null}
              <Pressable
                accessibilityRole="button"
                disabled={actionsDisabled || Boolean(selection && !selectedLab)}
                onPress={() => void save()}
                style={[styles.button, { backgroundColor: colors.baltic, opacity: busy ? 0.6 : 1 }]}
              >
                <Text style={[styles.label, { color: '#fff' }]}>{busy ? 'Memproses…' : 'Simpan lab'}</Text>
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
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 112 },
  body: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', padding: 16, gap: 14 },
  card: { borderWidth: 1, borderRadius: 18, padding: 16, gap: 14 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  button: { minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 14, borderRadius: 12, maxWidth: '100%' },
  field: { gap: 5 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, minHeight: 44, fontFamily: FontFamily.sansRegular },
  label: { fontFamily: FontFamily.sansMedium, fontSize: 14 },
  title: { fontFamily: FontFamily.displayBold, fontSize: 18 },
  sectionTitle: { fontFamily: FontFamily.sansBold, fontSize: 14 },
  toolPanel: { borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  toolRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, gap: 12 },
  toolTextWrap: { flex: 1, gap: 2 },
  toolTitle: { fontFamily: FontFamily.sansSemiBold, fontSize: 14 },
  toolSubtitle: { fontFamily: FontFamily.sansRegular, fontSize: 12 },
  pressed: { opacity: 0.72 },
  mapBody: { padding: 16, gap: 12 },
});
