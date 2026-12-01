import { Check, ChevronDown, ChevronUp } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { PickerBottomSheet } from '@/components/ui/picker-bottom-sheet';
import { Colors, FontFamily, Radius, type ThemeColors } from '@/constants/theme';
import type { PracticumClass } from '@/features/practicum/types';
import { useColorScheme } from '@/hooks/use-color-scheme';

import { classSeries, compareClassLabels, filterClassGroups, groupClasses } from './student-class-filters';

type Props = {
  classes: readonly PracticumClass[];
  selectedIds: readonly string[];
  disabled: boolean;
  onChange: (ids: string[]) => void;
};

export function StudentClassDropdowns({ classes, selectedIds, disabled, onChange }: Props) {
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const assigned = classes.find((cls) => cls.id === selectedIds[0]);
  const [course, setCourse] = useState(assigned?.courseName.trim() ?? '');
  const [picker, setPicker] = useState<'course' | 'class' | null>(null);
  const groups = groupClasses(classes);
  const courses = [...groups.keys()].sort(compareClassLabels);
  const courseClasses = [...(groups.get(course) ?? [])].sort((a, b) => compareClassLabels(a.className, b.className));
  const coursePicker = picker === 'course';
  const title = coursePicker ? 'Mata Kuliah' : 'Kelas Praktikum';

  return (
    <>
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.textPrimary }]}>Mata Kuliah</Text>
        <Dropdown colors={colors} label="Mata Kuliah" value={course || 'Pilih mata kuliah'}
          hasValue={Boolean(course)} disabled={disabled || !courses.length}
          expanded={coursePicker} onPress={() => setPicker('course')} />
      </View>
      <View style={styles.field}>
        <Text style={[styles.label, { color: colors.textPrimary }]}>Kelas Praktikum</Text>
        <Dropdown colors={colors} label="Kelas Praktikum" value={assigned?.className || 'Pilih kelas praktikum'}
          hasValue={Boolean(assigned)} disabled={disabled || !courseClasses.length}
          expanded={picker === 'class'} onPress={() => setPicker('class')} />
      </View>
      {picker ? (
        <PickerBottomSheet
          visible
          title={title}
          onClose={() => setPicker(null)}
          options={coursePicker ? courses.map((name) => ({ value: name, label: name }))
            : courseClasses.map((cls) => ({ value: cls.id, label: cls.className }))}
          selectedValue={coursePicker ? course : assigned?.id ?? ''}
          onSelect={(value) => {
            if (coursePicker) {
              if (course !== value) {
                setCourse(value);
                onChange([]);
              }
            } else {
              onChange([value]);
            }
          }}
        />
      ) : null}
    </>
  );
}

export function StudentBulkClassPicker({ classes, selectedIds, disabled, onChange }: Props) {
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const [open, setOpen] = useState(true);
  const [query, setQuery] = useState('');
  const [courseName, setCourseName] = useState('');
  const [series, setSeries] = useState('');
  const [filterPicker, setFilterPicker] = useState<'course' | 'series' | null>(null);
  const [collapsedCourses, setCollapsedCourses] = useState<string[]>([]);
  const courseOptions = [...groupClasses(classes).keys()].sort(compareClassLabels);
  const seriesOptions = [...new Set(classes.map((cls) => classSeries(cls.className)).filter(Boolean))]
    .sort(compareClassLabels);
  const groups = filterClassGroups(classes, { courseName, series, query });
  const matchingIds = new Set(groups.flatMap((group) => group.classes.map((cls) => cls.id)));
  const hiddenCount = selectedIds.filter((id) => !matchingIds.has(id)).length;
  const filtersActive = Boolean(courseName || series || query.trim());

  function resetFilters() {
    setCourseName('');
    setSeries('');
    setQuery('');
    setCollapsedCourses([]);
    setOpen(true);
  }

  return (
    <View style={styles.field}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>
        Pilih Mata Kuliah &amp; Kelas Praktikum
      </Text>
      <Dropdown colors={colors} label="Pilih mata kuliah dan kelas"
        value={selectedIds.length ? selectedIds.length + ' kelas dipilih' : 'Pilih mata kuliah'}
        hasValue={selectedIds.length > 0} disabled={disabled || !classes.length} expanded={open}
        onPress={() => setOpen((current) => !current)} />
      {open && classes.length > 0 ? (
        <View style={[styles.options, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          <TextInput
            accessibilityLabel="Cari mata kuliah"
            placeholder="Cari mata kuliah..."
            placeholderTextColor={colors.textSubtle}
            editable={!disabled}
            value={query}
            onChangeText={(value) => {
              setQuery(value);
              setCollapsedCourses([]);
            }}
            style={[styles.control, styles.body, {
              color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.background,
            }]}
          />
          <View style={styles.filters}>
            <View style={styles.filterField}>
              <Text style={[styles.label, { color: colors.textPrimary }]}>Mata Kuliah</Text>
              <Dropdown colors={colors} label="Filter mata kuliah" value={courseName || 'Semua Mata Kuliah'}
                hasValue={Boolean(courseName)} disabled={disabled} expanded={filterPicker === 'course'}
                onPress={() => setFilterPicker('course')} />
            </View>
            <View style={styles.filterField}>
              <Text style={[styles.label, { color: colors.textPrimary }]}>Seri Kelas</Text>
              <Dropdown colors={colors} label="Filter seri kelas" value={series || 'Semua Seri'}
                hasValue={Boolean(series)} disabled={disabled || !seriesOptions.length} expanded={filterPicker === 'series'}
                onPress={() => setFilterPicker('series')} />
            </View>
          </View>
          {groups.length === 0 ? (
            <Text style={[styles.body, { color: colors.textSecondary }]}>Tidak ada kelas yang cocok dengan filter.</Text>
          ) : null}
          {groups.map(({ name, classes: courseClasses }) => {
            const expanded = !collapsedCourses.includes(name);
            return (
              <View key={name}>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded, disabled }} disabled={disabled}
                  onPress={() => setCollapsedCourses((current) => expanded
                    ? [...current, name] : current.filter((value) => value !== name))}
                  style={({ pressed }) => [styles.course, { backgroundColor: colors.balticSoft }, pressed && styles.pressed]}>
                  <Text style={[styles.label, styles.grow, { color: colors.textPrimary }]}>{name}</Text>
                  {expanded ? <ChevronUp size={16} color={colors.pacificDark} /> : <ChevronDown size={16} color={colors.pacificDark} />}
                </Pressable>
                {expanded ? courseClasses.map((cls) => {
                  const checked = selectedIds.includes(cls.id);
                  return (
                    <Pressable key={cls.id} accessibilityRole="checkbox" accessibilityLabel={name + ', ' + cls.className}
                      accessibilityState={{ checked, disabled }} disabled={disabled}
                      style={({ pressed }) => [styles.checkboxRow, checked && { backgroundColor: colors.pacificSoft }, pressed && styles.pressed]}
                      onPress={() => onChange(checked
                        ? selectedIds.filter((id) => id !== cls.id) : [...selectedIds, cls.id])}>
                      <View style={[styles.checkbox, {
                        borderColor: checked ? colors.baltic : colors.borderStrong,
                        backgroundColor: checked ? colors.baltic : colors.surface,
                      }]}>
                        {checked ? <Check size={12} color={Colors.light.surface} /> : null}
                      </View>
                      <Text style={[styles.body, styles.grow, { color: colors.textPrimary }]}>{cls.className}</Text>
                    </Pressable>
                  );
                }) : null}
              </View>
            );
          })}
          {filtersActive ? (
            <Pressable accessibilityRole="button" disabled={disabled} onPress={resetFilters} style={styles.reset}>
              <Text style={[styles.label, { color: colors.pacificDark }]}>Tampilkan semua kelas</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {selectedIds.length > 0 ? (
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          Setiap praktikan yang diterima akan ditambahkan ke semua kelas yang dipilih.
        </Text>
      ) : null}
      {filtersActive && hiddenCount > 0 ? (
        <Text accessibilityLiveRegion="polite" style={[styles.body, { color: colors.textSecondary }]}>
          {hiddenCount} kelas di luar filter masih dipilih.
        </Text>
      ) : null}
      {filterPicker ? (
        <PickerBottomSheet
          visible
          title={filterPicker === 'course' ? 'Filter Mata Kuliah' : 'Filter Seri Kelas'}
          onClose={() => setFilterPicker(null)}
          selectedValue={filterPicker === 'course' ? courseName : series}
          options={filterPicker === 'course'
            ? [{ value: '', label: 'Semua Mata Kuliah' }, ...courseOptions.map((name) => ({ value: name, label: name }))]
            : [{ value: '', label: 'Semua Seri' }, ...seriesOptions.map((value) => ({ value, label: value }))]}
          onSelect={(value) => {
            if (filterPicker === 'course') {
              setCourseName(value);
              setQuery('');
            } else {
              setSeries(value);
            }
            setCollapsedCourses([]);
          }}
        />
      ) : null}
    </View>
  );
}

function Dropdown({ colors, label, value, hasValue, disabled, expanded, onPress }: {
  colors: ThemeColors; label: string; value: string; hasValue: boolean;
  disabled: boolean; expanded: boolean; onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityValue={{ text: value }}
      accessibilityState={{ disabled, expanded }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [
        styles.control, styles.dropdown, { borderColor: colors.border, backgroundColor: colors.background },
        (disabled || pressed) && styles.pressed,
      ]}>
      <Text style={[styles.body, styles.grow, { color: hasValue ? colors.textPrimary : colors.textSubtle }]}>{value}</Text>
      {expanded ? <ChevronUp size={18} color={colors.pacificDark} /> : <ChevronDown size={18} color={colors.pacificDark} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  label: { fontFamily: FontFamily.sansMedium, fontSize: 14 },
  body: { fontFamily: FontFamily.sansRegular, fontSize: 14 },
  title: { fontFamily: FontFamily.displayBold, fontSize: 18, lineHeight: 23 },
  grow: { flex: 1 },
  control: { minHeight: 44, borderWidth: 1, borderRadius: Radius.md, paddingHorizontal: 12, paddingVertical: 7 },
  dropdown: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pressed: { opacity: 0.82 },
  options: { borderWidth: 1, borderRadius: Radius.lg, padding: 8, gap: 8 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filterField: { flexGrow: 1, flexBasis: 136, gap: 4 },
  reset: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  course: {
    minHeight: 44, paddingHorizontal: 12, paddingVertical: 8,
    flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: Radius.md,
  },
  checkboxRow: { minHeight: 44, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: Radius.md },
  checkbox: { width: 18, height: 18, borderWidth: 1, borderRadius: 3, alignItems: 'center', justifyContent: 'center' },
});
