import { ChevronDown } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { PickerBottomSheet, type PickerOption } from '@/components/ui/picker-bottom-sheet';
import { Colors, FontFamily } from '@/constants/theme';
import type { StoredLab } from '@/features/labs/firestore-labs';
import { usePracticum } from '@/features/practicum';
import { useColorScheme } from '@/hooks/use-color-scheme';

import { hasClassName } from './class-creation';
import { DEFAULT_SESSION_COUNT, validateWeeklySchedule, type WeeklySchedule } from './weekly-schedule';

type Props = {
  labs: readonly StoredLab[];
  labsLoaded: boolean;
  busy: boolean;
  onCreate: (courseName: string, className: string, labId: string, schedule: WeeklySchedule) => Promise<boolean>;
};

type Field = 'course' | 'lab';

const labels = {
  course: 'Mata Kuliah',
  lab: 'Nama Laboratorium',
};

export function ClassLabForm({ labs, labsLoaded, busy, onCreate }: Props) {
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const { classes, loadingClasses, classesError, retryClasses } = usePracticum({ classes: true, sessions: false });
  const [courseName, setCourseName] = useState('');
  const [newClassName, setNewClassName] = useState('');
  const [labId, setLabId] = useState<string>();
  const [sessionPeriod, setSessionPeriod] = useState('');
  const [sessionCount, setSessionCount] = useState(String(DEFAULT_SESSION_COUNT));
  const [picker, setPicker] = useState<Field | null>(null);

  const activeLabs = labs.filter((lab) => lab.isActive);
  const courseNames = [...new Set(classes.map((cls) => cls.courseName.trim()).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right, 'id'));
  const className = newClassName.trim();
  const duplicate = Boolean(courseName && className && hasClassName(classes, courseName, className));
  const selectedLab = activeLabs.find((lab) => lab.id === labId);
  const weekly = sessionPeriod.trim() ? validateWeeklySchedule(sessionPeriod, sessionCount) : null;

  const options: Record<Field, PickerOption[]> = {
    course: courseNames.map((name) => ({ value: name, label: name })),
    lab: activeLabs.map((lab) => ({
      value: lab.id,
      label: lab.name,
      subtitle: lab.roomCode || lab.building || undefined,
    })),
  };
  const selected = {
    course: courseNames.includes(courseName) ? courseName : '',
    lab: selectedLab?.id ?? '',
  };
  const canSave = labsLoaded && !loadingClasses && !classesError && Boolean(selected.course && selectedLab)
    && className.length >= 2 && !duplicate && weekly !== null && 'schedule' in weekly;
  const saveDisabled = busy || !canSave;
  const inputColors = { backgroundColor: colors.background, borderColor: colors.border, color: colors.textPrimary };

  function select(value: string) {
    if (picker === 'course') {
      setCourseName(value);
    } else if (picker === 'lab') {
      setLabId(value);
    }
  }

  async function submit() {
    if (!canSave || !selectedLab || busy || !weekly || 'error' in weekly) return;
    if (await onCreate(courseName, className, selectedLab.id, weekly.schedule)) {
      setNewClassName('');
      setSessionPeriod('');
    }
  }

  function dropdown(field: Field, value: string | undefined, placeholder: string, blocked: boolean) {
    const disabled = blocked || busy;
    return (
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.textPrimary }]}>{labels[field]}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={labels[field]}
          accessibilityValue={{ text: value || placeholder }}
          accessibilityState={{ disabled, expanded: picker === field }}
          disabled={disabled}
          onPress={() => setPicker(field)}
          style={({ pressed }) => [
            styles.input, styles.dropdown, inputColors, (disabled || pressed) && styles.pressed,
          ]}
        >
          <Text style={[styles.value, styles.dropdownValue, { color: value ? colors.textPrimary : colors.textSubtle }]}>
            {value || placeholder}
          </Text>
          <ChevronDown size={18} color={colors.pacificDark} />
        </Pressable>
      </View>
    );
  }

  return (
    <>
      {dropdown('course', selected.course, 'Pilih mata kuliah', loadingClasses || !!classesError || !courseNames.length)}
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.textPrimary }]}>Kelas Baru</Text>
        <TextInput
          accessibilityLabel="Kelas baru"
          placeholder="Contoh A3"
          placeholderTextColor={colors.textSubtle}
          autoCapitalize="characters"
          autoCorrect={false}
          editable={!busy}
          maxLength={80}
          value={newClassName}
          onChangeText={setNewClassName}
          style={[
            styles.input, styles.value, inputColors,
            duplicate && { borderColor: colors.rosy },
          ]}
        />
        {duplicate ? (
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.value, { color: colors.rosyDark }]}>
            Kelas {className} sudah tersedia untuk mata kuliah ini. Masukkan nama kelas baru.
          </Text>
        ) : null}
      </View>
      {dropdown('lab', selectedLab?.name, 'Pilih nama laboratorium', !labsLoaded || !activeLabs.length)}
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.textPrimary }]}>Periode Sesi Pertama (WIB)</Text>
        <TextInput accessibilityLabel="Periode sesi pertama dalam WIB"
          placeholder="YYYY-MM-DD HH:mm-HH:mm" placeholderTextColor={colors.textSubtle}
          editable={!busy} autoCorrect={false} value={sessionPeriod} onChangeText={setSessionPeriod}
          style={[styles.input, styles.value, inputColors]} />
      </View>
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.textPrimary }]}>Jumlah Sesi</Text>
        <TextInput accessibilityLabel="Jumlah sesi" keyboardType="number-pad"
          placeholder={String(DEFAULT_SESSION_COUNT)} placeholderTextColor={colors.textSubtle}
          editable={!busy} value={sessionCount} onChangeText={setSessionCount}
          style={[styles.input, styles.value, inputColors]} />
        {weekly && 'error' in weekly ? (
          <Text accessibilityLiveRegion="polite" style={[styles.value, { color: colors.rosyDark }]}>{weekly.error}</Text>
        ) : null}
      </View>
      {classesError ? (
        <Pressable accessibilityRole="button" onPress={retryClasses} disabled={busy} style={styles.retry}>
          <Text style={[styles.label, { color: colors.rosyDark }]}>Daftar kelas gagal dimuat. Coba lagi</Text>
        </Pressable>
      ) : loadingClasses ? (
        <Text style={[styles.value, { color: colors.textSecondary }]}>Memuat daftar kelas…</Text>
      ) : !courseNames.length ? (
        <Text style={[styles.value, { color: colors.textSecondary }]}>Belum ada kelas praktikum.</Text>
      ) : labsLoaded && !activeLabs.length ? (
        <Text style={[styles.value, { color: colors.textSecondary }]}>Tambahkan lab aktif di Master Lab.</Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: saveDisabled }}
        disabled={saveDisabled}
        onPress={() => void submit()}
        style={({ pressed }) => [
          styles.save,
          { backgroundColor: saveDisabled ? colors.disabledSurface : colors.baltic },
          pressed && styles.pressed,
        ]}
      >
        <Text style={[styles.buttonLabel, { color: saveDisabled ? colors.disabledText : Colors.light.surface }]}>
          {busy ? 'Menyimpan…' : 'Buat Kelas dan Jadwal'}
        </Text>
      </Pressable>
      {picker ? (
        <PickerBottomSheet
          visible
          onClose={() => setPicker(null)}
          title={labels[picker]}
          options={options[picker]}
          selectedValue={selected[picker]}
          onSelect={select}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  field: { gap: 4 },
  label: { fontFamily: FontFamily.sansMedium, fontSize: 14 },
  input: { paddingHorizontal: 12, paddingVertical: 7, minHeight: 44, borderWidth: 1, borderRadius: 10 },
  dropdown: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  value: { fontFamily: FontFamily.sansRegular, fontSize: 14, flexShrink: 1 },
  dropdownValue: { flex: 1 },
  retry: { minHeight: 44, justifyContent: 'center' },
  save: { alignItems: 'center', justifyContent: 'center', minHeight: 44, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 12 },
  buttonLabel: { fontFamily: FontFamily.sansSemiBold, fontSize: 13, textAlign: 'center' },
  pressed: { opacity: 0.82 },
});
