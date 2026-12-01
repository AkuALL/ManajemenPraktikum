import { useRouter } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { SubScreenHeader } from '@/components/ui/app-header';
import { PickerBottomSheet } from '@/components/ui/picker-bottom-sheet';
import { Colors, FontFamily, MaxContentWidth } from '@/constants/theme';
import { useAuth } from '@/features/auth';
import { useLabs } from '@/features/labs/firestore-labs';
import { APP_ROUTES } from '@/features/navigation';
import { usePracticum } from '@/features/practicum';
import { useColorScheme } from '@/hooks/use-color-scheme';
import type { BulkInsertType, BulkReviewStatus } from '@/types';

import {
  BULK_FIELDS, BULK_LABELS, getTemplate, newBulkRow, parseBulkFile, validateBulkRow,
  type BulkFormat, type BulkRecord, type BulkRow, type BulkTarget,
} from './bulk-data';
import { BULK_SAVE_LIMIT, saveBulkRecords } from './bulk-store';
import { downloadTemplate, pickBulkFile } from './files';

const TYPES: BulkInsertType[] = ['lab', 'student', 'asprak'];
const EMPTY_TARGET: BulkTarget = { labId: '', courseId: '', courseName: '' };

export default function BulkInsertScreen() {
  const { user } = useAuth();
  if (user?.role !== 'aslab') return null;
  return <BulkEditor key={user.uid} userId={user.uid} />;
}

function BulkEditor({ userId }: { userId: string }) {
  const router = useRouter();
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const { labs, loading, error: labError, retry } = useLabs();
  const { classes } = usePracticum({ sessions: false });
  const [type, setType] = useState<BulkInsertType>('lab');
  const [target, setTarget] = useState(EMPTY_TARGET);
  const [targetClassId, setTargetClassId] = useState('');
  const [pickerVisible, setPickerVisible] = useState(false);
  const [classPickerVisible, setClassPickerVisible] = useState(false);
  const [rows, setRows] = useState<BulkRow[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const operation = useRef(false);
  const activeLab = labs.find((lab) => lab.id === target.labId && lab.isActive);
  const labOptions = useMemo(() => labs.filter((lab) => lab.isActive).map((lab) => ({
    value: lab.id, label: lab.name, subtitle: lab.courseName ?? lab.building,
  })), [labs]);
  const labClasses = useMemo(() => {
    if (!activeLab) return [];
    return classes.filter(
      (cls) =>
        cls.labId === activeLab.id ||
        (cls.lab && cls.lab.trim().toLowerCase() === activeLab.name.trim().toLowerCase()),
    );
  }, [activeLab, classes]);
  const selectedClass = labClasses.find((cls) => cls.id === targetClassId) ?? labClasses[0];
  const selectedCount = rows.filter((row) => row.reviewStatus === 'accepted').length;

  function startOperation() {
    if (operation.current) return false;
    operation.current = true;
    setBusy(true);
    setError('');
    setFeedback('');
    return true;
  }

  function endOperation() {
    operation.current = false;
    setBusy(false);
  }

  function changeType(value: BulkInsertType) {
    if (value === type) return;
    setType(value);
    setTarget(EMPTY_TARGET);
    setTargetClassId('');
    setRows([]);
    setExpanded(null);
    setError('');
    setFeedback('');
  }

  function changeTarget(values: Partial<BulkTarget>) {
    setTarget((current) => ({ ...current, ...values }));
    if (values.labId !== undefined) {
      setTargetClassId('');
    }
    setRows((current) => current.map((row) => row.reviewStatus === 'accepted'
      ? { ...row, reviewStatus: 'pending' } : row));
    setError('');
  }

  async function handleTemplate(format: BulkFormat) {
    if (!startOperation()) return;
    try {
      const template = getTemplate(type, format);
      const saved = await downloadTemplate(template.name, template.content, template.mimeType);
      if (saved) {
        setFeedback(`Template ${format.toUpperCase()} siap digunakan.`);
      }
    } catch {
      setError('Template belum tersimpan. Pilih folder yang bisa ditulis atau coba lagi.');
    } finally {
      endOperation();
    }
  }

  async function upload() {
    if (!startOperation()) return;
    try {
      const file = await pickBulkFile();
      if (!file) return;
      const parsed = parseBulkFile(type, file.format, file.text);
      setRows(parsed);
      setExpanded(parsed.length === 1 ? parsed[0].rowId : null);
    } catch (cause) {
      setError(cause instanceof SyntaxError ? 'Isi JSON tidak valid.' :
        cause instanceof Error ? cause.message : 'Berkas tidak dapat dibuka.');
    } finally {
      endOperation();
    }
  }

  function addSingle() {
    const row = newBulkRow(type, 1);
    setRows([row]);
    setExpanded(row.rowId);
    setError('');
    setFeedback('');
  }

  function checkRow(row: BulkRow) {
    const result = validateBulkRow(type, row, { ...target, labId: activeLab?.id ?? '' });
    if ('error' in result) return result;
    const { record } = result;
    if (record.kind === 'lab' && labs.some((lab) =>
      lab.courseId?.trim().toLowerCase() === (record.data.courseId ?? '').toLowerCase()
      && (lab.roomCode ?? lab.id).trim().toLowerCase() === record.data.roomCode.toLowerCase()
    )) {
      return { error: 'Kode ruang sudah terdaftar pada mata kuliah ini.' };
    }
    return result;
  }

  function editRow(row: BulkRow, key: string, value: string) {
    setRows((current) => current.map((item) => item.rowId === row.rowId
      ? newBulkRow(type, item.rawIndex, { ...item.data, [key]: value }) : item));
    setError('');
  }

  function reviewRow(row: BulkRow, reviewStatus: BulkReviewStatus) {
    setRows((current) => current.map((item) => item.rowId === row.rowId
      ? { ...item, reviewStatus } : item));
    setError('');
  }

  async function save() {
    if (!startOperation()) return;
    let saved = 0;
    try {
      if (rows.some((row) => row.reviewStatus === 'pending')) {
        throw new Error('Terima atau tolak semua baris sebelum menyimpan.');
      }
      const accepted: { row: BulkRow; record: BulkRecord }[] = [];
      const ids = new Set<string>();
      for (const row of rows.filter((item) => item.reviewStatus === 'accepted')) {
        const result = checkRow(row);
        if ('error' in result) throw new Error(`Baris ${row.rawIndex}: ${result.error}`);
        if (ids.has(result.record.id)) throw new Error(`Baris ${row.rawIndex}: kode duplikat di berkas.`);
        ids.add(result.record.id);
        accepted.push({ row, record: result.record });
      }

      for (let i = 0; i < accepted.length; i += BULK_SAVE_LIMIT) {
        const group = accepted.slice(i, i + BULK_SAVE_LIMIT);
        await saveBulkRecords(group.map(({ record }) => record), userId, selectedClass?.id);
        const savedIds = new Set(group.map(({ row }) => row.rowId));
        setRows((current) => current.filter((row) => !savedIds.has(row.rowId)));
        saved += group.length;
      }
      setRows([]);
      setExpanded(null);
      setFeedback(`${saved} data tersimpan.`);
    } catch (cause) {
      const message = cause instanceof Error && cause.name !== 'FirebaseError'
        ? cause.message : 'Simpan gagal. Periksa koneksi dan aturan akses Firestore, lalu coba lagi.';
      setError(message);
      if (saved) setFeedback(`${saved} data sudah tersimpan. Baris yang belum tersimpan tetap tersedia.`);
    } finally {
      endOperation();
    }
  }

  function input(label: string, value: string, onChangeText: (value: string) => void) {
    return (
      <View key={label} style={styles.field}>
        <Text style={[styles.label, { color: colors.textSecondary }]}>{label}</Text>
        <TextInput
          accessibilityLabel={label}
          editable={!busy}
          value={value}
          onChangeText={onChangeText}
          style={[styles.input, { borderColor: colors.border, color: colors.textPrimary }]}
        />
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <SubScreenHeader
        backLabel="Dashboard"
        onBack={() =>
          router.canGoBack()
            ? router.back()
            : router.replace(APP_ROUTES.DASHBOARD as never)
        }
        title="Impor Data Massal"
        subtitle="Unggah CSV/JSON atau tambah data lab, praktikan, dan asisten praktikum."
      />
      <FlatList
        data={rows}
        keyExtractor={(row) => row.rowId}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={styles.section}>
            <View style={styles.actions}>
              {TYPES.map((key) => (
                <BulkButton key={key} label={BULK_LABELS[key]} disabled={busy} selected={type === key}
                  onPress={() => changeType(key)} />
              ))}
            </View>
            {type === 'lab' ? (
              <>
                {input('Kode mata kuliah', target.courseId, (courseId) => changeTarget({ courseId }))}
                {input('Nama mata kuliah', target.courseName, (courseName) => changeTarget({ courseName }))}
              </>
            ) : (
              <>
                <BulkButton
                  label={activeLab?.name ?? (loading ? 'Memuat laboratorium…' : 'Pilih laboratorium aktif')}
                  onPress={() => setPickerVisible(true)}
                  disabled={busy || loading || Boolean(labError) || !labOptions.length}
                />
                {labClasses.length > 1 ? (
                  <BulkButton
                    label={`Kelas target: ${selectedClass ? `${selectedClass.courseName} · ${selectedClass.className}` : 'Otomatis'}`}
                    onPress={() => setClassPickerVisible(true)}
                    disabled={busy}
                  />
                ) : null}
              </>
            )}
            {labError ? <BulkButton label="Coba muat lab lagi" disabled={busy} onPress={retry} /> : null}
            {!loading && !labError && type !== 'lab' && !labOptions.length
              ? <Text style={{ color: colors.textSecondary }}>Tambahkan lab aktif sebelum mendaftarkan anggota.</Text> : null}
            <View style={styles.actions}>
              <BulkButton label="Template CSV" disabled={busy} onPress={() => void handleTemplate('csv')} />
              <BulkButton label="Template JSON" disabled={busy} onPress={() => void handleTemplate('json')} />
            </View>
            <View style={styles.actions}>
              <BulkButton label={rows.length ? 'Ganti dengan berkas lain' : 'Unggah CSV atau JSON'}
                disabled={busy} onPress={() => void upload()} />
              <BulkButton label={rows.length ? 'Ganti dengan satu data' : 'Tambah satu data'}
                disabled={busy} onPress={addSingle} />
            </View>
            {rows.length ? (
              <Text style={{ color: colors.textSecondary }}>
                {rows.length} baris · {selectedCount} diterima. Baris yang ditolak tidak disimpan.
              </Text>
            ) : null}
          </View>
        }
        renderItem={({ item }) => {
          const validation = checkRow(item);
          const invalid = 'error' in validation;
          const status = item.reviewStatus === 'accepted' ? 'Diterima'
            : item.reviewStatus === 'denied' ? 'Ditolak' : 'Belum ditinjau';
          const name = item.data.name || item.data.displayName;
          return (
            <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surface }]}>
              <Text style={[styles.label, { color: colors.textPrimary }]}>
                Baris {item.rawIndex}{name ? ` · ${name}` : ''} · {status}
              </Text>
              {invalid && item.reviewStatus !== 'denied' ? (
                <Text style={{ color: colors.rosyDark }}>
                  {item.missingFields.length
                    ? `Belum diisi: ${item.missingFields.map((key) => (BULK_FIELDS[type] as Record<string, string>)[key]).join(', ')}`
                    : validation.error}
                </Text>
              ) : null}
              {expanded === item.rowId
                ? Object.entries(BULK_FIELDS[type]).map(([key, label]) =>
                  input(`${label} (baris ${item.rawIndex})`, item.data[key], (value) => editRow(item, key, value)))
                : null}
              <View style={styles.actions}>
                <BulkButton label={expanded === item.rowId ? 'Tutup editor' : 'Edit'} disabled={busy}
                  onPress={() => setExpanded((current) => current === item.rowId ? null : item.rowId)} />
                <BulkButton label="Terima" disabled={busy || invalid} selected={item.reviewStatus === 'accepted'}
                  onPress={() => reviewRow(item, 'accepted')} />
                <BulkButton label="Tolak" disabled={busy} selected={item.reviewStatus === 'denied'}
                  onPress={() => reviewRow(item, 'denied')} />
              </View>
            </View>
          );
        }}
      />
      <View style={[styles.footer, { borderColor: colors.border, backgroundColor: colors.surface }]}>
        {error ? <Text accessibilityRole="alert" style={{ color: colors.rosyDark }}>{error}</Text> : null}
        {feedback ? <Text accessibilityLiveRegion="polite" style={{ color: colors.textPrimary }}>{feedback}</Text> : null}
        {rows.length ? (
          <BulkButton label={busy ? 'Memproses…' : `Simpan ${selectedCount} data`}
            disabled={busy || selectedCount === 0 || loading || Boolean(labError)}
            onPress={() => void save()} primary />
        ) : null}
      </View>
      <PickerBottomSheet
        visible={pickerVisible}
        onClose={() => setPickerVisible(false)}
        title="Pilih laboratorium aktif"
        options={labOptions}
        selectedValue={target.labId}
        onSelect={(labId) => changeTarget({ labId })}
        searchable
      />
      <PickerBottomSheet
        visible={classPickerVisible}
        onClose={() => setClassPickerVisible(false)}
        title="Pilih kelas target"
        options={labClasses.map((cls) => ({
          value: cls.id,
          label: `${cls.courseName} · ${cls.className}`,
          subtitle: `${cls.memberUids?.length ?? 0} praktikan`,
        }))}
        selectedValue={selectedClass?.id ?? ''}
        onSelect={setTargetClassId}
        searchable
      />
    </View>
  );
}

function BulkButton({ label, onPress, primary, disabled, selected }: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
  selected?: boolean;
}) {
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const filled = primary || selected;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, {
        backgroundColor: filled ? colors.baltic : colors.pacificSoft,
        opacity: disabled ? 0.55 : 1,
      }]}
    >
      <Text style={[styles.label, { color: filled ? '#fff' : colors.pacificDark }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', padding: 16, gap: 12 },
  section: { gap: 12, paddingBottom: 8 },
  title: { fontFamily: FontFamily.displayBold, fontSize: 26 },
  card: { borderWidth: 1, borderRadius: 16, padding: 12, gap: 10 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, borderRadius: 10 },
  field: { gap: 4 },
  input: { minHeight: 44, borderWidth: 1, paddingHorizontal: 10, borderRadius: 10, fontFamily: FontFamily.sansRegular },
  label: { fontFamily: FontFamily.sansSemiBold, fontSize: 14 },
  footer: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 9, paddingBottom: 92, gap: 6, borderTopWidth: 1 },
});
