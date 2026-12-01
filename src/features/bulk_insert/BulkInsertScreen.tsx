import { useRouter } from 'expo-router';
import {
  Check, ChevronDown, ChevronUp, CloudUpload, FileText,
  FolderOpen, GraduationCap, IdCard, Layers,
  Pencil, Plus, Send, User, Users, type LucideIcon,
} from 'lucide-react-native';
import { useRef, useState } from 'react';
import { FlatList, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { SubScreenHeader } from '@/components/ui/app-header';
import { PickerBottomSheet, type PickerOption } from '@/components/ui/picker-bottom-sheet';
import { BottomTabInset, Colors, FontFamily, MaxContentWidth, type ThemeColors } from '@/constants/theme';
import { useAuth } from '@/features/auth';
import { useLabs } from '@/features/labs/firestore-labs';
import { APP_ROUTES } from '@/features/navigation';
import { usePracticum } from '@/features/practicum';
import { useColorScheme } from '@/hooks/use-color-scheme';
import type { BulkInsertType, BulkReviewStatus } from '@/types';

import {
  assistantClassLabel, BULK_FIELDS, BULK_LABELS, getBulkRowFields, getTemplate, newBulkRow, parseBulkFile, validateBulkRow,
  type BulkRecord, type BulkRow,
} from './bulk-data';
import { BULK_SAVE_LIMIT, createClassInLab, saveBulkRecords, saveStudentEnrollment } from './bulk-store';
import { ClassLabForm } from './ClassLabForm';
import { FileDropArea, type BulkFile } from './FileDropArea';
import { downloadTemplate, pickBulkFile } from './files';
import { StudentBulkClassPicker, StudentClassDropdowns } from './StudentClassPicker';
import { compareClassLabels, groupClasses } from './student-class-filters';
import { DEFAULT_SESSION_COUNT, type WeeklySchedule } from './weekly-schedule';

const TYPES: BulkInsertType[] = ['lab', 'student', 'asprak'];
const TYPE_ICONS = { lab: Layers, student: Users, asprak: GraduationCap };
const FIELD_ICONS: Record<string, LucideIcon> = {
  displayName: User,
  nim: IdCard,
  assistantCode: IdCard,
  classLabel: Layers,
};
const FIELD_PLACEHOLDERS: Record<string, string> = {
  name: 'Masukkan nama laboratorium',
  roomCode: 'Contoh LAB-A',
  courseName: 'Contoh Dasar Pemrograman',
  className: 'Contoh A3',
  roomId: 'Contoh E202',
  sessionPeriod: 'YYYY-MM-DD HH:mm-HH:mm (WIB)',
  sessionCount: String(DEFAULT_SESSION_COUNT),
  latitude: 'Contoh -7.048237',
  longitude: 'Contoh 110.440766',
  displayName: 'Masukkan nama lengkap',
  nim: 'Masukkan NIM',
  assistantCode: 'Masukkan ID asisten',
  classLabel: 'Contoh Dasar Pemrograman · A1',
};
type InputMode = 'single' | 'bulk';

export default function BulkInsertScreen() {
  const { user } = useAuth();
  if (user?.role !== 'aslab') return null;
  return <BulkEditor key={user.uid} userId={user.uid} />;
}

function BulkEditor({ userId }: { userId: string }) {
  const router = useRouter();
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const accent = colors.pacificDark;
  const { labs, loading, error: labError, retry } = useLabs();

  const [type, setType] = useState<BulkInsertType>('lab');
  const [mode, setMode] = useState<InputMode>('bulk');
  const [typeOpen, setTypeOpen] = useState(false);
  const [single, setSingle] = useState(() => newBulkRow('lab', 1));
  const [singleClassIds, setSingleClassIds] = useState<string[]>([]);
  const [bulkClassIds, setBulkClassIds] = useState<string[]>([]);
  const [assistantClassId, setAssistantClassId] = useState('');
  const [assistantCourseName, setAssistantCourseName] = useState('');
  const [rows, setRows] = useState<BulkRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ error?: string; feedback?: string; inReview?: boolean }>({});
  const [busy, setBusy] = useState(false);
  const operation = useRef(false);

  const isSingle = mode === 'single';
  const isLab = type === 'lab';
  const isStudent = type === 'student';
  const isAsprak = type === 'asprak';
  const isAssistantSingle = isAsprak && isSingle;
  const isAssistantBulk = isAsprak && !isSingle;
  const needsClasses = !isLab || (!isSingle && rows.some((row) => Object.hasOwn(row.data, 'courseName')));
  const showDecorations = !isLab && !isStudent;
  const { classes, loadingClasses, classesError, retryClasses } =
    usePracticum({ classes: needsClasses, sessions: false });
  const classIds = isSingle ? singleClassIds : bulkClassIds;
  const classesUnavailable = loadingClasses || Boolean(classesError);
  const assistantClassOptions = isAssistantSingle ? classes.map((cls) => ({
    value: cls.id,
    label: assistantClassLabel(cls),
  })).sort((left, right) => compareClassLabels(left.label, right.label)) : [];
  const selectedAssistantClass = assistantClassOptions.find((option) => option.value === assistantClassId);
  const assistantCourseGroups = isAssistantBulk ? groupClasses(classes) : undefined;
  const assistantCourseOptions = [
    { value: '', label: 'Semua mata kuliah' },
    ...[...(assistantCourseGroups?.keys() ?? [])].sort(compareClassLabels).map((name) => ({ value: name, label: name })),
  ];
  const availableClasses = isAssistantBulk && assistantCourseName
    ? assistantCourseGroups?.get(assistantCourseName) ?? [] : classes;
  const labsLoaded = !loading && !labError;
  const canSelectMembers = labsLoaded && labs.length > 0;
  const memberInputLocked = type !== 'lab' && !canSelectMembers;
  const assistantPickerDisabled = busy || memberInputLocked || classesUnavailable;
  const hasStudentClasses = classIds.length > 0 && classIds.every((id) => classes.some((cls) => cls.id === id));
  const canSave = labsLoaded && !memberInputLocked && (!(isStudent || isAssistantSingle) || !classesUnavailable)
    && (!isStudent || hasStudentClasses) && (!isAssistantSingle || Boolean(selectedAssistantClass));
  const selectedCount = rows.filter((row) => row.reviewStatus === 'accepted').length;
  const bulkReady = selectedCount > 0 && rows.every((row) => row.reviewStatus !== 'pending');
  const isReviewing = !isSingle && rows.length > 0;
  const TypeIcon = TYPE_ICONS[type];
  const fields = isStudent
    ? [['displayName', 'Nama'], ['nim', 'NIM']]
    : isAssistantSingle ? [['assistantCode', 'Kode Asprak'], ['displayName', 'Nama Asprak']]
      : Object.entries(BULK_FIELDS[type]);

  function selectStudentClasses(ids: string[]) {
    if (isSingle) setSingleClassIds(ids);
    else setBulkClassIds(ids);
    setNotice({});
  }

  function selectAssistantCourse(courseName: string) {
    if (courseName === assistantCourseName) return;
    setAssistantCourseName(courseName);
    setRows((current) => current.map((row) => row.reviewStatus === 'accepted'
      ? { ...row, reviewStatus: 'pending' } : row));
    setNotice({});
  }

  function startOperation() {
    if (operation.current) return false;
    operation.current = true;
    setBusy(true);
    setNotice({});
    return true;
  }

  function endOperation() {
    operation.current = false;
    setBusy(false);
  }

  function changeType(value: BulkInsertType) {
    if (value !== 'lab' && !canSelectMembers) return;
    setTypeOpen(false);
    if (value === type) return;
    setType(value);
    setSingle(newBulkRow(value, 1));
    setAssistantClassId('');
    setAssistantCourseName('');
    setRows([]);
    setFileName('');
    setExpanded(null);
    setNotice({});
  }

  function changeMode(value: InputMode) {
    if (mode === value) return;
    setMode(value);
    setNotice({});
  }

  async function handleTemplate() {
    if (!startOperation()) return;
    try {
      const template = getTemplate(type);
      await downloadTemplate(template.name, template.content, template.mimeType);
      setNotice({ feedback: 'Template CSV siap digunakan.' });
    } catch {
      setNotice({ error: 'Template belum tersimpan. Pilih folder yang bisa ditulis atau coba lagi.' });
    } finally {
      endOperation();
    }
  }

  async function upload(read: () => Promise<BulkFile | null>) {
    if (memberInputLocked || !startOperation()) return;
    try {
      const file = await read();
      if (!file) return;
      const parsed = parseBulkFile(type, file.text);
      setRows(parsed);
      setFileName(file.name);
      setExpanded(parsed.length === 1 ? parsed[0].rowId : null);
    } catch (cause) {
      setNotice({
        error: cause instanceof Error ? cause.message : 'Berkas tidak dapat dibuka.',
      });
    } finally {
      endOperation();
    }
  }

  function checkRow(row: BulkRow) {
    const isLabClassRow = Object.hasOwn(row.data, 'courseName');
    if (isLabClassRow && !labsLoaded) {
      return { error: loading ? 'Daftar laboratorium sedang dimuat.' : 'Muat ulang daftar laboratorium untuk memeriksa baris ini.' };
    }
    if ((row.data.classLabel || isLabClassRow) && classesUnavailable) {
      return { error: loadingClasses ? 'Daftar kelas sedang dimuat.' : 'Muat ulang daftar kelas untuk memeriksa baris ini.' };
    }
    if (isAssistantBulk && assistantCourseName && !row.data.classLabel?.trim()) {
      return { error: 'Isi kelas praktikum untuk mata kuliah yang dipilih.' };
    }
    const result = validateBulkRow(type, row, availableClasses, labs);
    if ('error' in result) return result;
    const { record } = result;
    if (record.kind === 'lab' && labs.some((lab) =>
      (lab.roomCode ?? lab.id).trim().toLowerCase() === record.data.roomCode.toLowerCase()
    )) {
      return { error: 'Kode ruang sudah terdaftar.' };
    }
    return result;
  }

  function editRow(rowId: string, key: string, value: string) {
    setRows((current) => current.map((row) => row.rowId === rowId
      ? newBulkRow(type, row.rawIndex, { ...row.data, [key]: value }) : row));
    setNotice({});
  }

  function reviewRow(rowId: string, reviewStatus: BulkReviewStatus) {
    setRows((current) => current.map((row) => row.rowId === rowId ? { ...row, reviewStatus } : row));
    setNotice({});
  }

  async function save() {
    if (!canSave || (!isSingle && !bulkReady) || !startOperation()) return;
    let saved = 0;
    try {
      const records: { row: BulkRow; record: BulkRecord }[] = [];
      const ids = new Set<string>();
      const rowsToSave = isSingle ? [single] : rows.filter((row) => row.reviewStatus === 'accepted');
      for (const row of rowsToSave) {
        const result = checkRow(row);
        if ('error' in result) {
          throw new Error(isSingle ? result.error : 'Baris ' + row.rawIndex + ': ' + result.error);
        }
        if (ids.has(result.record.id)) {
          const duplicate = result.record.kind === 'class' ? 'kelas duplikat pada mata kuliah yang sama.' : 'kode duplikat di berkas.';
          throw new Error('Baris ' + row.rawIndex + ': ' + duplicate);
        }
        ids.add(result.record.id);
        const record = result.record.kind === 'asprak' && selectedAssistantClass
          ? { ...result.record, classId: selectedAssistantClass.value }
          : result.record;
        records.push({ row, record });
      }

      const sessionCount = records.reduce((count, { record }) => count
        + (record.kind === 'class' ? record.schedule?.count ?? 0 : 0), 0);
      const limit = isStudent || sessionCount ? 1 : BULK_SAVE_LIMIT;
      for (let i = 0; i < records.length; i += limit) {
        const group = records.slice(i, i + limit);
        const record = group[0].record;
        if (record.kind === 'student') {
          await saveStudentEnrollment(record, classIds, userId);
        } else {
          await saveBulkRecords(group.map(({ record }) => record), userId);
        }
        if (!isSingle) {
          const savedIds = new Set(group.map(({ row }) => row.rowId));
          setRows((current) => current.filter((row) => !savedIds.has(row.rowId)));
        }
        saved += group.length;
      }
      if (isSingle) {
        setSingle(newBulkRow(type, 1));
        if (isAssistantSingle) setAssistantClassId('');
      } else {
        setRows([]);
        setFileName('');
        setExpanded(null);
      }
      setNotice({ feedback: selectedAssistantClass
        ? 'Data asisten tersimpan untuk ' + selectedAssistantClass.label + '.'
        : sessionCount ? `${saved} kelas dan ${sessionCount} sesi mingguan tersimpan.` : saved + ' data tersimpan.' });
    } catch (cause) {
      const message = cause instanceof Error && cause.name !== 'FirebaseError'
        ? cause.message : 'Simpan gagal. Periksa koneksi dan aturan akses Firestore, lalu coba lagi.';
      setNotice({
        error: message,
        feedback: saved ? saved + ' data sudah tersimpan. Baris yang belum tersimpan tetap tersedia.' : undefined,
        inReview: !isSingle,
      });
    } finally {
      endOperation();
    }
  }

  async function addClass(courseName: string, className: string, labId: string, schedule: WeeklySchedule) {
    if (!labsLoaded || !startOperation()) return false;
    try {
      await createClassInLab(courseName, className, labId, userId, schedule);
      setNotice({ feedback: `Kelas ${className} dan ${schedule.count} sesi mingguan berhasil dibuat.` });
      return true;
    } catch (cause) {
      setNotice({
        error: cause instanceof Error && cause.name !== 'FirebaseError'
          ? cause.message : 'Kelas gagal dibuat. Periksa koneksi dan izin Firestore.',
      });
      return false;
    } finally {
      endOperation();
    }
  }

  function input(key: string, label: string, value: string, onChangeText: (value: string) => void) {
    const Icon = FIELD_ICONS[key] ?? FileText;
    const identifier = key === 'nim' || key === 'assistantCode' || key === 'roomCode' || key === 'roomId';
    return (
      <View key={key} style={styles.fieldRow}>
        {showDecorations ? <Icon size={21} color={accent} style={styles.fieldIcon} /> : null}
        <View style={styles.field}>
          <Text style={[styles.label, { color: colors.textPrimary }]}>{label}</Text>
          <TextInput
            accessibilityLabel={label}
            editable={!busy}
            autoCapitalize={identifier ? 'none' : 'sentences'}
            autoCorrect={!identifier && key !== 'latitude' && key !== 'longitude'}
            placeholder={FIELD_PLACEHOLDERS[key]}
            keyboardType={key === 'sessionCount' ? 'number-pad' : 'default'}
            placeholderTextColor={colors.textSubtle}
            value={value}
            onChangeText={onChangeText}
            style={[
              styles.input,
              { borderColor: colors.border, backgroundColor: colors.background, color: colors.textPrimary },
            ]}
          />
        </View>
      </View>
    );
  }

  function messages(inReview: boolean) {
    if (Boolean(notice.inReview) !== inReview) return null;
    return (
      <>
        {notice.error ? (
          <Text accessibilityRole="alert" style={[styles.body, { color: colors.rosyDark }]}>{notice.error}</Text>
        ) : null}
        {notice.feedback ? (
          <Text accessibilityLiveRegion="polite" style={[styles.body, { color: colors.textPrimary }]}>{notice.feedback}</Text>
        ) : null}
      </>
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
        data={isSingle ? [] : rows}
        keyExtractor={(row) => row.rowId}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={styles.section}>
            <SubScreenHeader
              backLabel="Dashboard"
              onBack={() => router.navigate(APP_ROUTES.DASHBOARD)}
              title="Impor Data Massal"
              subtitle="Unggah CSV atau tambah data lab, praktikan, dan asisten praktikum."
            />

            <View style={styles.group}>
              <Text style={[styles.heading, { color: colors.textPrimary }]}>Jenis Data</Text>
              <View style={[styles.dropdown, { backgroundColor: colors.surface, borderColor: colors.borderStrong }]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={'Jenis data, ' + BULK_LABELS[type]}
                  accessibilityState={{ expanded: typeOpen, disabled: busy }}
                  disabled={busy}
                  onPress={() => setTypeOpen((current) => !current)}
                  style={({ pressed }) => [styles.dropdownRow, pressed && styles.pressed]}
                >
                  {showDecorations ? <TypeIcon size={22} color={accent} /> : null}
                  <Text style={[styles.dropdownLabel, { color: colors.textPrimary }]}>{BULK_LABELS[type]}</Text>
                  {typeOpen ? <ChevronUp size={19} color={accent} /> : <ChevronDown size={19} color={accent} />}
                </Pressable>
                {typeOpen ? TYPES.map((key) => {
                  const OptionIcon = TYPE_ICONS[key];
                  const disabled = busy || (key !== 'lab' && !canSelectMembers);
                  const iconColor = disabled ? colors.disabledText : accent;
                  return (
                    <Pressable
                      key={key}
                      accessibilityRole="button"
                      disabled={disabled}
                      accessibilityState={{ selected: type === key, disabled }}
                      onPress={() => changeType(key)}
                      style={({ pressed }) => [
                        styles.dropdownRow, styles.option,
                        { borderColor: colors.border, backgroundColor: type === key ? colors.pacificSoft : colors.surface },
                        pressed && styles.pressed,
                      ]}
                    >
                      {showDecorations ? <OptionIcon size={20} color={iconColor} /> : null}
                      <Text style={[styles.dropdownLabel, { color: disabled ? colors.disabledText : colors.textPrimary }]}>
                        {BULK_LABELS[key]}
                      </Text>
                      {type === key ? <Check size={17} color={iconColor} /> : null}
                    </Pressable>
                  );
                }) : null}
              </View>
              {!canSelectMembers ? (
                <Text accessibilityLiveRegion="polite" style={[styles.body, { color: colors.textSecondary }]}>
                  {loading ? 'Memeriksa daftar laboratorium…' : labError
                    ? 'Daftar laboratorium gagal dimuat.'
                    : 'Tambahkan satu laboratorium untuk membuka pilihan Praktikan dan Asisten Praktikum.'}
                </Text>
              ) : null}
            </View>

            <View style={styles.group}>
              <View style={styles.modeHeading}>
                <Text style={[styles.heading, { color: colors.textPrimary }]}>Mode Input</Text>
                {!isSingle ? (
                  <ActionButton label="Unduh Template CSV" colors={colors} disabled={busy}
                    onPress={() => void handleTemplate()} />
                ) : null}
              </View>
              <View accessibilityRole="tablist" style={[styles.segments, { backgroundColor: colors.surfaceMuted, borderColor: colors.border }]}>
                <Segment label="Single" icon={showDecorations ? Pencil : undefined} selected={isSingle} disabled={busy}
                  colors={colors} onPress={() => changeMode('single')} />
                <Segment label="Bulk" icon={showDecorations ? CloudUpload : undefined} selected={!isSingle} disabled={busy}
                  colors={colors} onPress={() => changeMode('bulk')} />
              </View>
            </View>

            <View style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <View style={[styles.panelHeading, { backgroundColor: colors.balticSoft, borderColor: colors.border }]}>
                {showDecorations ? <TypeIcon size={23} color={accent} /> : null}
                <Text accessibilityRole="header" style={[styles.panelTitle, { color: colors.textPrimary }]}>
                  {isLab ? (isSingle ? 'Data Laboratorium' : 'Tambah Data Laboratorium')
                    : isStudent ? (isSingle ? 'Data Praktikan' : 'Tambah Data Praktikan')
                    : 'Data Asisten Praktikum'}
                </Text>
              </View>
              <View style={styles.panelBody}>
                {labError ? (
                  <ActionButton label="Coba muat lab lagi" colors={colors} disabled={busy} onPress={retry} />
                ) : null}
                {needsClasses && classesError ? (
                  <ActionButton label="Daftar kelas gagal dimuat. Coba lagi"
                    colors={colors} disabled={busy} onPress={retryClasses} />
                ) : null}
                {needsClasses && !classesError && (loadingClasses || !classes.length) ? (
                  <Text style={[styles.body, { color: colors.textSecondary }]}>
                    {loadingClasses ? 'Memuat daftar kelas…' : 'Belum ada kelas praktikum.'}
                  </Text>
                ) : null}
                {isSingle && isLab ? (
                  <>
                    <ClassLabForm labs={labs} labsLoaded={labsLoaded} busy={busy} onCreate={addClass} />
                    {messages(false)}
                  </>
                ) : isSingle ? (
                  <>
                    {fields.map(([key, label]) => input(key, label, single.data[key], (value) => {
                      setSingle((current) => newBulkRow(type, 1, { ...current.data, [key]: value }));
                      setNotice({});
                    }))}
                    {isStudent ? (
                      <StudentClassDropdowns classes={classes} selectedIds={classIds}
                        disabled={busy || classesUnavailable} onChange={selectStudentClasses} />
                    ) : null}
                    {isAssistantSingle ? (
                      <AssistantPickerField label="Kelas Praktikum" placeholder="Pilih kelas praktikum"
                        subtitle="Pilih kelas untuk asisten praktikum" searchPlaceholder="Cari mata kuliah atau kelas…"
                        colors={colors} accent={accent} disabled={assistantPickerDisabled}
                        options={assistantClassOptions} selectedValue={assistantClassId}
                        onSelect={(id) => { setAssistantClassId(id); setNotice({}); }} />
                    ) : null}
                    {messages(false)}
                    <ActionButton label={busy ? 'Memproses…' : 'Tambah Data'} icon={showDecorations ? Plus : undefined}
                      colors={colors} primary
                      disabled={busy || !canSave} onPress={() => void save()} />
                  </>
                ) : (
                  <>
                    {isLab ? (
                      <Text style={[styles.body, { color: colors.textSecondary }]}>
                        Isi periode sesi pertama dengan format YYYY-MM-DD HH:mm-HH:mm (WIB). Jumlah sesi default {DEFAULT_SESSION_COUNT}.
                      </Text>
                    ) : null}
                    {isStudent ? (
                      <StudentBulkClassPicker classes={classes} selectedIds={classIds}
                        disabled={busy || classesUnavailable} onChange={selectStudentClasses} />
                    ) : null}
                    {isAssistantBulk ? (
                      <AssistantPickerField label="Mata Kuliah"
                        placeholder={assistantCourseName ? assistantCourseName + ' (tidak tersedia)' : 'Pilih mata kuliah'}
                        subtitle="Pemilihan mata kuliah menentukan kelas yang dicocokkan dari CSV."
                        searchPlaceholder="Cari mata kuliah…" colors={colors} accent={accent}
                        disabled={assistantPickerDisabled || (!assistantCourseGroups?.size && !assistantCourseName)}
                        options={assistantCourseOptions} selectedValue={assistantCourseName} onSelect={selectAssistantCourse} />
                    ) : null}
                    <FileDropArea disabled={busy || memberInputLocked} onFile={(read) => void upload(read)}>
                      <View style={[
                        styles.dropZone,
                        { backgroundColor: colors.balticSoft, borderColor: colors.borderStrong },
                      ]}>
                        {showDecorations ? <CloudUpload size={38} color={accent} strokeWidth={2} /> : null}
                        <View style={styles.dropCopy}>
                          <Text numberOfLines={2} style={[styles.uploadTitle, styles.center, { color: colors.textPrimary }]}>
                            {fileName || 'Unggah file CSV'}
                          </Text>
                          <Text style={[styles.body, styles.center, { color: colors.textSecondary }]}>
                            {fileName ? rows.length + ' baris siap ditinjau'
                              : Platform.OS === 'web' ? 'Tarik dan lepas file di sini, atau pilih file' : 'Pilih satu file dari perangkat'}
                          </Text>
                        </View>
                        <ActionButton label={fileName ? 'Ganti File' : 'Pilih File'} icon={showDecorations ? FolderOpen : undefined}
                          disabled={busy || memberInputLocked} colors={colors} onPress={() => void upload(pickBulkFile)} />
                      </View>
                    </FileDropArea>
                    {messages(false)}
                    {!isReviewing ? (
                      <ActionButton label="Submit" icon={showDecorations ? Send : undefined} colors={colors} primary disabled
                        onPress={() => void save()} />
                    ) : null}
                  </>
                )}
              </View>
            </View>
            {isReviewing ? (
              <View style={styles.group}>
                <Text accessibilityRole="header" style={[styles.heading, { color: colors.textPrimary }]}>Tinjau Data</Text>
                <Text style={[styles.body, { color: colors.textSecondary }]}>
                  {selectedCount} dari {rows.length} baris diterima. Terima atau tolak setiap baris sebelum menyimpan.
                </Text>
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item }) => {
          const validation = checkRow(item);
          const invalid = 'error' in validation;
          const accepted = item.reviewStatus === 'accepted';
          const denied = item.reviewStatus === 'denied';
          const name = item.data.name || item.data.displayName || item.data.courseName;
          const classLabel = item.data.classLabel || item.data.className;
          const rowFields = getBulkRowFields(type, item.data);
          const editableFields = isLab ? Object.entries(rowFields) : fields;
          const statusColor = accepted ? colors.pacificDark : denied ? colors.rosyDark : colors.textSecondary;
          const statusBackground = accepted ? colors.pacificSoft : denied ? colors.rosySoft : colors.surfaceMuted;
          return (
            <View style={[styles.reviewCard, { borderColor: colors.border, backgroundColor: colors.surface }]}>
              <View style={styles.reviewHeading}>
                <Text style={[styles.reviewName, styles.label, { color: colors.textPrimary }]}>
                  {'Baris ' + item.rawIndex + (name ? ' · ' + name : '')}
                </Text>
                <View style={[styles.reviewStatus, { backgroundColor: statusBackground }]}>
                  <Text style={[styles.statusLabel, { color: statusColor }]}>
                    {accepted ? 'Diterima' : denied ? 'Ditolak' : 'Belum ditinjau'}
                  </Text>
                </View>
              </View>
              {classLabel ? (
                <Text numberOfLines={2} style={[styles.body, { color: colors.textSecondary }]}>
                  {classLabel}{item.data.roomId ? ' · ' + item.data.roomId : ''}
                </Text>
              ) : null}
              {item.data.sessionPeriod ? (
                <Text style={[styles.body, { color: colors.textSecondary }]}>
                  {item.data.sessionPeriod} WIB · {item.data.sessionCount} sesi
                </Text>
              ) : null}
              {invalid && !denied ? (
                <Text style={[styles.body, { color: colors.rosyDark }]}>
                  {item.missingFields.length
                    ? 'Belum diisi: ' + item.missingFields.map((key) => rowFields[key]).join(', ')
                    : validation.error}
                </Text>
              ) : null}
              {expanded === item.rowId ? editableFields.map(([key, label]) =>
                input(key, label, item.data[key] ?? '', (value) => editRow(item.rowId, key, value))) : null}
              <View style={styles.actions}>
                <ActionButton label={expanded === item.rowId ? 'Tutup editor' : 'Edit'} colors={colors} disabled={busy}
                  onPress={() => setExpanded((current) => current === item.rowId ? null : item.rowId)} />
                <ActionButton label="Terima" colors={colors} disabled={busy || invalid} selected={accepted}
                  onPress={() => reviewRow(item.rowId, 'accepted')} />
                <ActionButton label="Tolak" colors={colors} danger disabled={busy} selected={denied}
                  onPress={() => reviewRow(item.rowId, 'denied')} />
              </View>
            </View>
          );
        }}
        ListFooterComponent={isReviewing ? (
          <View style={styles.reviewFooter}>
            {messages(true)}
            {isStudent && classIds.length === 0 ? (
              <Text style={[styles.body, { color: colors.textSecondary }]}>Pilih kelas praktikum sebelum Submit.</Text>
            ) : null}
            <ActionButton label={busy ? 'Memproses…' : 'Submit'} icon={showDecorations ? Send : undefined} colors={colors} primary
              disabled={busy || !bulkReady || !canSave} onPress={() => void save()} />
          </View>
        ) : undefined}
      />
    </View>
  );
}

function AssistantPickerField({
  label, placeholder, subtitle, searchPlaceholder, colors, accent, disabled, options, selectedValue, onSelect,
}: {
  label: string;
  placeholder: string;
  subtitle: string;
  searchPlaceholder: string;
  colors: ThemeColors;
  accent: string;
  disabled: boolean;
  options: PickerOption[];
  selectedValue: string;
  onSelect: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.value === selectedValue);
  const value = selected?.label ?? placeholder;
  const blocked = disabled || !options.length;
  const expanded = open && !blocked;

  return (
    <View style={styles.fieldRow}>
      <Layers size={21} color={accent} style={styles.fieldIcon} />
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.textPrimary }]}>{label}</Text>
        <Pressable
          accessibilityRole="button" accessibilityLabel={label} accessibilityValue={{ text: value }}
          accessibilityState={{ disabled: blocked, expanded }} disabled={blocked} onPress={() => setOpen(true)}
          style={({ pressed }) => [
            styles.input, styles.pickerTrigger,
            { borderColor: colors.border, backgroundColor: colors.background },
            pressed && styles.pressed,
          ]}>
          <Text numberOfLines={1} style={[styles.pickerValue, { color: selected ? colors.textPrimary : colors.textSubtle }]}>
            {value}
          </Text>
          <ChevronDown size={18} color={accent} />
        </Pressable>
      </View>
      <PickerBottomSheet visible={expanded} title={label} subtitle={subtitle} searchPlaceholder={searchPlaceholder}
        options={options} selectedValue={selectedValue} onClose={() => setOpen(false)} onSelect={onSelect} />
    </View>
  );
}

function Segment({ label, icon: Icon, selected, disabled, colors, onPress }: {
  label: string;
  icon?: LucideIcon;
  selected: boolean;
  disabled: boolean;
  colors: ThemeColors;
  onPress: () => void;
}) {
  const color = selected ? Colors.light.surface : disabled ? colors.disabledText : colors.textPrimary;
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.segment, selected && { backgroundColor: colors.baltic }, pressed && styles.pressed,
      ]}
    >
      {Icon ? <Icon size={21} color={color} /> : null}
      <Text style={[styles.segmentLabel, { color }]}>{label}</Text>
    </Pressable>
  );
}

function ActionButton({ label, icon: Icon, colors, onPress, primary, disabled, selected, danger }: {
  label: string;
  icon?: LucideIcon;
  colors: ThemeColors;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
  selected?: boolean;
  danger?: boolean;
}) {
  const ink = disabled ? colors.disabledText
    : primary ? Colors.light.surface : danger ? colors.rosyDark : colors.pacificDark;
  const backgroundColor = disabled ? colors.disabledSurface : primary ? colors.baltic
    : selected ? (danger ? colors.rosySoft : colors.pacificSoft) : colors.surface;
  const borderColor = disabled ? colors.border : primary ? colors.baltic
    : danger ? colors.rosyBorder : selected ? colors.pacificLight : colors.borderStrong;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary && styles.primary,
        { backgroundColor, borderColor },
        pressed && styles.pressed,
      ]}
    >
      {Icon ? <Icon size={primary ? 21 : 17} color={ink} /> : null}
      <Text style={[styles.buttonLabel, { color: ink }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: {
    width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center',
    paddingBottom: BottomTabInset + 16, gap: 10,
  },
  section: { gap: 14 },
  group: { gap: 8, marginHorizontal: 14 },
  heading: { fontFamily: FontFamily.displayBold, fontSize: 18, lineHeight: 23 },
  dropdown: { borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  dropdownRow: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 13, gap: 10, minHeight: 46,
  },
  dropdownLabel: { fontFamily: FontFamily.sansMedium, fontSize: 14, flex: 1, paddingVertical: 8 },
  option: { borderTopWidth: StyleSheet.hairlineWidth },
  modeHeading: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6,
  },
  segments: { flexDirection: 'row', borderWidth: 1, borderRadius: 12, overflow: 'hidden', padding: 2 },
  segment: {
    flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    borderRadius: 10, gap: 8, paddingVertical: 7,
  },
  segmentLabel: { fontFamily: FontFamily.sansSemiBold, fontSize: 14 },
  panel: { borderWidth: 1, borderRadius: 18, overflow: 'hidden', marginHorizontal: 14 },
  panelHeading: { paddingHorizontal: 16, paddingVertical: 11, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  panelTitle: { fontFamily: FontFamily.displayBold, fontSize: 18, lineHeight: 23, flex: 1 },
  panelBody: { padding: 16, gap: 14 },
  dropZone: {
    borderWidth: 1, borderStyle: 'dashed', borderRadius: 12, padding: 16, alignItems: 'center', gap: 8,
  },
  dropCopy: { gap: 3, maxWidth: '100%' },
  uploadTitle: { fontFamily: FontFamily.sansSemiBold, fontSize: 14, lineHeight: 19 },
  center: { textAlign: 'center' },
  fieldRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  fieldIcon: { marginTop: 3 },
  field: { flex: 1, gap: 4 },
  input: {
    minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 7,
    fontFamily: FontFamily.sansRegular, fontSize: 14,
  },
  pickerTrigger: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pickerValue: { flex: 1, fontFamily: FontFamily.sansRegular, fontSize: 14 },
  reviewCard: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 8, marginHorizontal: 14 },
  reviewHeading: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  reviewName: { flex: 1 },
  reviewStatus: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4, maxWidth: '45%' },
  statusLabel: { fontFamily: FontFamily.sansSemiBold, fontSize: 11, lineHeight: 15 },
  reviewFooter: { gap: 8, marginHorizontal: 14 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  label: { fontFamily: FontFamily.sansMedium, fontSize: 14 },
  body: { fontFamily: FontFamily.sansRegular, fontSize: 12.5, lineHeight: 18 },
  button: {
    minHeight: 44, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 7,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7,
  },
  primary: { alignSelf: 'stretch' },
  buttonLabel: { fontFamily: FontFamily.sansSemiBold, fontSize: 13, textAlign: 'center', flexShrink: 1 },
  pressed: { opacity: 0.82 },
});
