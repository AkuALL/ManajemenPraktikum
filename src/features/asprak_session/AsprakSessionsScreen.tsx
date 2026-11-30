import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { PickerBottomSheet } from '@/components/ui/picker-bottom-sheet';
import { CardListSkeleton } from '@/components/ui/skeleton';
import { Colors, FontFamily, MaxContentWidth } from '@/constants/theme';
import { useAuth } from '@/features/auth';
import { SessionCard, usePracticum } from '@/features/practicum';
import { compareSessions } from '@/features/practicum/sequence';
import { useColorScheme } from '@/hooks/use-color-scheme';

export default function AsprakSessionsScreen() {
  const { user } = useAuth();
  if (user?.role !== 'assistant') return null;
  return <AssignedSessions key={user.uid} uid={user.uid} />;
}

function AssignedSessions({ uid }: { uid: string }) {
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const {
    classes, sessions, loadingClasses, loadingSessions, sessionsError, retrySessions,
    openSession, closeSession,
  } = usePracticum();
  const [classId, setClassId] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const assigned = useMemo(() => new Map(classes.filter((item) => item.assistantIds.includes(uid))
    .map((item) => [item.id, item])), [classes, uid]);
  const selection = assigned.get(classId);
  const items = useMemo(() => sessions
    .filter((session) => assigned.has(session.classId) && (!selection || selection.id === session.classId))
    .sort((a, b) => Number(b.status === 'open') - Number(a.status === 'open') || compareSessions(a, b)),
  [assigned, selection, sessions]);
  const loading = loadingClasses || loadingSessions;

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <FlatList
        data={loading || sessionsError ? [] : items}
        keyExtractor={(session) => session.id}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>Sesi praktikum</Text>
            <Pressable
              accessibilityRole="button"
              disabled={loading || !assigned.size}
              onPress={() => setPickerOpen(true)}
              style={[styles.button, { backgroundColor: colors.pacificSoft }]}
            >
              <Text style={[styles.label, { color: colors.pacificDark }]}>
                {selection ? `${selection.courseName} · ${selection.className}` : 'Semua kelas'}
              </Text>
            </Pressable>
          </View>
        }
        ListEmptyComponent={sessionsError ? (
          <View style={styles.header}>
            <Text accessibilityRole="alert" style={{ color: colors.rosyDark }}>{sessionsError}</Text>
            <Pressable accessibilityRole="button" onPress={retrySessions}
              style={[styles.button, { backgroundColor: colors.pacificSoft }]}>
              <Text style={[styles.label, { color: colors.pacificDark }]}>Coba lagi</Text>
            </Pressable>
          </View>
        ) : loading ? (
          <CardListSkeleton count={2} label="Memuat jadwal Asprak" />
        ) : (
          <Text style={{ color: colors.textSecondary }}>
            {assigned.size ? 'Belum ada sesi untuk kelas ini.' : 'Belum ada kelas yang ditugaskan kepada Anda.'}
          </Text>
        )}
        renderItem={({ item }) => (
          <SessionCard session={item} isAssistant onOpenSession={openSession} onCloseSession={closeSession} />
        )}
      />
      <PickerBottomSheet
        visible={pickerOpen}
        title="Pilih kelas"
        options={[
          { value: '', label: 'Semua kelas' },
          ...Array.from(assigned.values(), (item) => ({
            value: item.id, label: item.courseName, subtitle: item.className,
          })),
        ]}
        selectedValue={selection?.id ?? ''}
        onClose={() => setPickerOpen(false)}
        onSelect={setClassId}
        searchable
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', padding: 16, gap: 12 },
  header: { gap: 10, paddingBottom: 6 },
  title: { fontFamily: FontFamily.displayBold, fontSize: 26 },
  label: { fontFamily: FontFamily.sansSemiBold, fontSize: 14 },
  button: { justifyContent: 'center', minHeight: 44, padding: 12, borderRadius: 10 },
});
