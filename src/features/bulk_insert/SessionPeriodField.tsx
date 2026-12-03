import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { FlyAwayBottomSheet } from '@/components/ui/fly-away-bottom-sheet';
import { Colors, FontFamily, Radius, type ThemeColors } from '@/constants/theme';
import { buildCalendarDays, formatCalendarDateLabel, isWeekendDate } from '@/features/practicum/validation';
import { useColorScheme } from '@/hooks/use-color-scheme';

import { parseSessionPeriod, validateWeeklySchedule } from './weekly-schedule';

const weekdays = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const hours = Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0'));
const minutes = Array.from({ length: 60 }, (_, index) => String(index).padStart(2, '0'));
const timeRowHeight = 44;

type Props = {
  value: string;
  onChange: (period: string) => void;
  disabled: boolean;
};

export function SessionPeriodField({ value, onChange, disabled }: Props) {
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const [open, setOpen] = useState(false);
  const period = parseSessionPeriod(value);
  const summary = period
    ? `${formatCalendarDateLabel(period.date)} · ${period.startTime}–${period.endTime}`
    : 'Pilih tanggal dan jam';

  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.textPrimary }]}>Periode Sesi Pertama (WIB)</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Periode sesi pertama, ${summary}`}
        accessibilityState={{ disabled, expanded: open }}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={[styles.control, { borderColor: colors.border, backgroundColor: colors.background }]}
      >
        <CalendarDays size={18} color={colors.pacificDark} />
        <Text style={[styles.value, styles.flex, { color: period ? colors.textPrimary : colors.textSubtle }]}>{summary}</Text>
        <ChevronDown size={18} color={colors.pacificDark} />
      </Pressable>
      {open ? (
        <PeriodSheet value={value} colors={colors} onClose={() => setOpen(false)} onApply={(next) => {
          onChange(next);
          setOpen(false);
        }} />
      ) : null}
    </View>
  );
}

function PeriodSheet({ value, colors, onClose, onApply }: {
  value: string;
  colors: ThemeColors;
  onClose: () => void;
  onApply: (value: string) => void;
}) {
  const initial = parseSessionPeriod(value);
  const [openedAt] = useState(() => Date.now());
  const today = new Date(openedAt + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const [date, setDate] = useState(initial?.date ?? '');
  const [month, setMonth] = useState(() => {
    const currentMonth = new Date(`${today.slice(0, 7)}-01T00:00:00`);
    const savedMonth = initial ? new Date(`${initial.date.slice(0, 7)}-01T00:00:00`) : currentMonth;
    return savedMonth >= currentMonth ? savedMonth : currentMonth;
  });
  const [showCalendar, setShowCalendar] = useState(true);
  const [activeTime, setActiveTime] = useState<'start' | 'end'>('start');
  const [startTime, setStartTime] = useState(initial?.startTime ?? '08:00');
  const [endTime, setEndTime] = useState(initial?.endTime ?? '10:00');
  const [hour, minute] = (activeTime === 'start' ? startTime : endTime).split(':');
  const draft = `${date} ${startTime}-${endTime}`;
  const validation = showCalendar ? null : validateWeeklySchedule(draft, '1', openedAt);
  const error = validation && 'error' in validation ? validation.error : null;
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const atEarliestMonth = `${year}-${String(monthIndex + 1).padStart(2, '0')}` === today.slice(0, 7);

  function changeTime(nextHour: string, nextMinute: string) {
    const setTime = activeTime === 'start' ? setStartTime : setEndTime;
    setTime(`${nextHour}:${nextMinute}`);
  }

  return (
    <FlyAwayBottomSheet
      visible
      onClose={onClose}
      title={showCalendar ? 'Pilih Tanggal Sesi' : 'Pilih Jam Sesi (WIB)'}
      subtitle={showCalendar ? 'Pilih tanggal sesi pertama, Senin–Jumat.' : undefined}
      footer={!showCalendar ? (
        <Pressable accessibilityRole="button" disabled={Boolean(error)} onPress={() => onApply(draft)}
          style={[styles.apply, { backgroundColor: error ? colors.disabledSurface : colors.baltic }]}>
          <Text style={[styles.label, { color: error ? colors.disabledText : Colors.light.surface }]}>Terapkan</Text>
        </Pressable>
      ) : undefined}
    >
      {showCalendar ? (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.monthHeader}>
            <Pressable accessibilityRole="button" accessibilityLabel="Bulan sebelumnya" disabled={atEarliestMonth}
              onPress={() => setMonth(new Date(year, monthIndex - 1, 1))} style={styles.monthButton}>
              <ChevronLeft size={20} color={atEarliestMonth ? colors.disabledText : colors.pacificDark} />
            </Pressable>
            <Text accessibilityLiveRegion="polite" style={[styles.label, { color: colors.textPrimary }]}>
              {month.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}
            </Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Bulan berikutnya" disabled={year === 9999 && monthIndex === 11}
              onPress={() => setMonth(new Date(year, monthIndex + 1, 1))} style={styles.monthButton}>
              <ChevronRight size={20} color={colors.pacificDark} />
            </Pressable>
          </View>
          <View style={styles.grid}>
            {weekdays.map((day) => (
              <Text key={day} style={[styles.value, styles.column, styles.center, { color: colors.textSecondary }]}>{day}</Text>
            ))}
            {buildCalendarDays(year, monthIndex).map((day, index) => {
              if (!day) return <View key={`empty-${index}`} style={styles.column} />;
              const disabled = day < today || isWeekendDate(day);
              const selected = day === date && !disabled;
              return (
                <Pressable key={day} accessibilityRole="button" accessibilityLabel={formatCalendarDateLabel(day)}
                  accessibilityState={{ selected, disabled }} disabled={disabled}
                  style={[styles.column, styles.day, selected && { backgroundColor: colors.baltic }]}
                  onPress={() => { setDate(day); setShowCalendar(false); }}>
                  <Text style={[styles.value, { color: selected ? Colors.light.surface : disabled ? colors.disabledText : colors.textPrimary }]}>
                    {Number(day.slice(-2))}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
      ) : (
        <View style={[styles.content, styles.timeContent]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Ubah tanggal sesi" onPress={() => setShowCalendar(true)}
            style={[styles.control, { borderColor: colors.border, backgroundColor: colors.background }]}>
            <CalendarDays size={18} color={colors.pacificDark} />
            <Text style={[styles.value, styles.flex, { color: colors.textPrimary }]}>{formatCalendarDateLabel(date)}</Text>
            <ChevronDown size={18} color={colors.pacificDark} />
          </Pressable>
          <View style={styles.row}>
            {([['start', 'Jam mulai', startTime], ['end', 'Jam selesai', endTime]] as const).map(([key, label, time]) => {
              const selected = key === activeTime;
              return (
                <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => setActiveTime(key)}
                  style={[styles.control, styles.flex, styles.timeTab, { borderColor: selected ? colors.pacificDark : colors.border,
                    backgroundColor: selected ? colors.pacificSoft : colors.background }]}>
                  <Text style={[styles.label, { color: colors.textPrimary }]}>{label}</Text>
                  <Text style={[styles.value, { color: colors.pacificDark }]}>{time}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.timeColumns}>
            <TimeColumn key={`${activeTime}-hours`} label="Jam" options={hours} value={hour} colors={colors}
              onSelect={(next) => changeTime(next, minute)} />
            <TimeColumn key={`${activeTime}-minutes`} label="Menit" options={minutes} value={minute} colors={colors}
              onSelect={(next) => changeTime(hour, next)} />
          </View>
          {error ? <Text accessibilityLiveRegion="polite" style={[styles.value, { color: colors.rosyDark }]}>{error}</Text> : null}
        </View>
      )}
    </FlyAwayBottomSheet>
  );
}

function TimeColumn({ label, options, value, colors, onSelect }: {
  label: string;
  options: string[];
  value: string;
  colors: ThemeColors;
  onSelect: (value: string) => void;
}) {
  return (
    <View style={[styles.field, styles.flex]}>
      <Text style={[styles.label, styles.center, { color: colors.textPrimary }]}>{label}</Text>
      <FlatList data={options} keyExtractor={(item) => item} initialScrollIndex={Math.max(0, Number(value) - 1)}
        style={[styles.timeList, { borderColor: colors.border, backgroundColor: colors.background }]}
        getItemLayout={(_, index) => ({ index, length: timeRowHeight, offset: index * timeRowHeight })}
        renderItem={({ item }) => (
          <Pressable accessibilityRole="button" accessibilityLabel={`${label} ${item}`} accessibilityState={{ selected: value === item }}
            onPress={() => onSelect(item)} style={[styles.timeOption, value === item && { backgroundColor: colors.pacificSoft }]}>
            <Text style={[styles.value, { color: value === item ? colors.pacificDark : colors.textPrimary }]}>{item}</Text>
          </Pressable>
        )} />
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 4 },
  flex: { flex: 1 },
  label: { fontFamily: FontFamily.sansMedium, fontSize: 14 },
  value: { fontFamily: FontFamily.sansRegular, fontSize: 14 },
  control: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderRadius: Radius.md },
  content: { gap: 12 },
  timeContent: { flexShrink: 1 },
  monthHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  monthButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  column: { width: '14.28%' },
  center: { textAlign: 'center' },
  day: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.md },
  row: { flexDirection: 'row', gap: 8 },
  timeTab: { flexDirection: 'column', justifyContent: 'center', gap: 4 },
  timeColumns: { flexDirection: 'row', gap: 12, flexShrink: 1 },
  timeList: { maxHeight: timeRowHeight * 4, borderWidth: 1, borderRadius: Radius.md },
  timeOption: { height: timeRowHeight, alignItems: 'center', justifyContent: 'center' },
  apply: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.md },
});
