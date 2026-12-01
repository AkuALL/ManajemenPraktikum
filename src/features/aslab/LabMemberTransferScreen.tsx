import { useRouter } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { SubScreenHeader } from '@/components/ui/app-header';
import { PickerBottomSheet } from '@/components/ui/picker-bottom-sheet';
import { BottomTabInset, Colors, FontFamily, MaxContentWidth, type ThemeColors } from '@/constants/theme';
import { useAuth } from '@/features/auth';
import { useLabs } from '@/features/labs/firestore-labs';
import { APP_ROUTES } from '@/features/navigation';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { confirmAction } from '@/lib/cross-platform-alert';

import {
  fetchAssistantDirectory,
  transferClassMember,
  useClassStudents,
  type ClassTransferMember,
} from './lab-member-store';
import { isSameCourse, transferClassError } from './lab-members';

const ROLE_LABELS: Record<ClassTransferMember['role'], string> = {
  student: 'Praktikan',
  asprak: 'Asisten Praktikum',
};

const ROLE_LABELS = { student: 'Praktikan', asprak: 'Asprak', aslab: 'Aslab' };
const UNASSIGNED = '/unassigned';

function resolveClassLab(cls: PracticumClass, labs: readonly StoredLab[]): StoredLab | undefined {
  if (cls.labId) {
    const byId = labs.find((lab) => lab.id === cls.labId);
    if (byId) return byId;
  }
  const normalizedName = cls.lab?.trim().toLowerCase();
  if (normalizedName) {
    return labs.find((lab) => lab.name.trim().toLowerCase() === normalizedName);
  }
  return undefined;
}

export default function LabMemberTransferScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const { user } = useAuth();
  if (user?.role !== 'aslab') return null;
  return <TransferEditor key={user.uid} user={user} embedded={embedded} />;
}

function TransferEditor({ user }: { user: { uid: string; displayName: string; identifier: string } }) {
  const router = useRouter();
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const { labs, loading: labsLoading, error: labsError, retry: retryLabs } = useLabs();
  const [sourceId, setSourceId] = useState('');
  const unassigned = sourceId === UNASSIGNED;
  const source = labs.find((lab) => lab.id === sourceId);
  const { members, loading, error: membersError, retry: retryMembers } = useLabMembers(source, unassigned);
  const [memberId, setMemberId] = useState('');
  const [targetClassId, setTargetClassId] = useState('');
  const [picker, setPicker] = useState<'sourceClass' | 'targetClass' | null>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const showFooter = Boolean(selected || busy || error || feedback);

  useEffect(() => {
    let active = true;
    void fetchAssistantDirectory()
      .then((map) => {
        if (active) setAssistantDirectory(map);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const sortedClasses = useMemo(
    () =>
      [...classes].sort(
        (left, right) =>
          left.courseName.localeCompare(right.courseName) ||
          left.className.localeCompare(right.className),
      ),
    [classes],
  );

  const sourceClass = sortedClasses.find((cls) => cls.id === sourceClassId);
  const sourceLab = sourceClass ? resolveClassLab(sourceClass, labs) : undefined;

  const {
    students,
    loading: studentsLoading,
    error: studentsError,
    retry: retryStudents,
  } = useClassStudents(sourceClass?.id);

  const classMembers = useMemo<ClassTransferMember[]>(() => {
    if (!sourceClass) return [];
    const assistants: ClassTransferMember[] = sourceClass.assistantIds.map((uid) => {
      const profile = assistantDirectory.get(uid);
      return {
        id: `asprak:${uid}`,
        role: 'asprak',
        displayName: profile?.displayName ?? 'Asisten Praktikum',
        identifier: profile?.identifier ?? uid,
        assistantUid: uid,
      };
    });
    return [...assistants, ...students];
  }, [assistantDirectory, sourceClass, students]);

  const selected = classMembers.find((member) => member.id === memberId);

  const visibleMembers = useMemo(() => {
    const searchText = search.trim().toLowerCase();
    return members.map((member) => {
      if (member.role !== 'aslab') {
        return { member, name: member.displayName, identifier: member.identifier };
      }
      return member.userId === user.uid
        ? { member, name: user.displayName, identifier: user.identifier }
        : { member, name: 'Aslab penanggung jawab', identifier: member.userId };
    }).filter(({ member, name, identifier }) =>
      `${name} ${identifier} ${ROLE_LABELS[member.role]}`.toLowerCase().includes(searchText)
    ).sort((a, b) => a.name.localeCompare(b.name) || a.identifier.localeCompare(b.identifier));
  }, [members, search, user.displayName, user.identifier, user.uid]);

  const labOptions = useMemo(() => [
    { value: UNASSIGNED, label: 'Belum ditempatkan' },
    ...labs.map((lab) => ({
      value: lab.id,
      label: lab.name,
      subtitle: [lab.building, lab.isActive ? 'Aktif' : 'Nonaktif'].filter(Boolean).join(' · '),
    })),
  ], [labs]);
  const targetOptions = useMemo(() => labs.filter((lab) => lab.isActive && lab.id !== sourceId)
    .map((lab) => ({ value: lab.id, label: lab.name, subtitle: lab.building || undefined })),
  [labs, sourceId]);

  function selectLab(id: string) {
    setError('');
    setFeedback('');
    if (picker === 'sourceClass') {
      setSourceClassId(id);
      setMemberId('');
      setTargetClassId('');
      setSearch('');
    } else if (picker === 'targetClass') {
      setTargetClassId(id);
    }
  }

  async function saveTransfer(
    member: ClassTransferMember,
    fromClass: PracticumClass,
    toClass: PracticumClass,
    fromLab: StoredLab,
    toLab: StoredLab,
    description: string,
  ) {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      const hasOtherSourceLabAssignment = classes.some((cls) => {
        if (cls.id === fromClass.id) return false;
        const clsLab = resolveClassLab(cls, labs);
        if (clsLab?.id !== fromLab.id) return false;
        if (member.role === 'student') {
          return cls.memberUids?.includes(member.identifier) ?? false;
        }
        return member.assistantUid ? cls.assistantIds.includes(member.assistantUid) : false;
      });

      await transferClassMember({
        member,
        sourceClass: { id: fromClass.id, courseName: fromClass.courseName, labId: fromLab.id },
        targetClass: { id: toClass.id, courseName: toClass.courseName, labId: toLab.id },
        sourceLab: { id: fromLab.id, name: fromLab.name, courseName: fromClass.courseName },
        targetLab: {
          id: toLab.id,
          name: toLab.name,
          courseName: toClass.courseName,
          isActive: toLab.isActive,
        },
        actorId: user.uid,
        hasOtherSourceLabAssignment,
      });

      setMemberId('');
      setTargetClassId('');
      setFeedback(description);
    } catch (cause) {
      const message =
        cause instanceof Error && cause.name !== 'FirebaseError'
          ? cause.message
          : 'Transfer gagal. Periksa koneksi dan izin Firestore, lalu coba lagi.';
      setError(message);
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  function requestTransfer() {
    if (!selected || writing.current) return;
    const problem = transferError(selected, target);
    if (problem || !target) {
      setError(problem ?? 'Pilih lab tujuan.');
      return;
    }

    const { cls: targetClass, lab: targetLab } = targetEntry;
    confirmAction({
      title: unassigned ? 'Tempatkan anggota?' : 'Pindahkan anggota?',
      message: source
        ? `${name} akan dipindahkan dari ${source.name} ke ${target.name}. Jadwal sesi tetap mengikuti kelas asal.`
        : `${name} akan ditempatkan di ${target.name}.`,
      confirmText: unassigned ? 'Tempatkan' : 'Pindahkan',
      onConfirm: () => void save(selected, target.id,
        `${name} ${unassigned ? 'ditempatkan di' : 'dipindahkan ke'} ${target.name}.`),
    });
  }

  const transferValidationError =
    selected && sourceClass && sourceLab
      ? transferClassError(
          { id: sourceClass.id, courseName: sourceClass.courseName, labId: sourceLab.id },
          targetEntry
            ? { id: targetEntry.cls.id, courseName: targetEntry.cls.courseName, labId: targetEntry.lab.id }
            : undefined,
          targetEntry?.lab,
          sourceLab.id,
        )
      : 'Pilih kelas dan anggota.';

  const initialLoading = labsLoading || loadingClasses;
  const displayedMembers = labsError || studentsError || studentsLoading ? [] : visibleMembers;

  const headerSection = (
    <View style={styles.section}>
      <TransferButton
        label={
          sourceClass
            ? `${sourceClass.courseName} · ${sourceClass.className} (${sourceLab?.name ?? 'Lab belum diatur'})`
            : 'Pilih kelas mata kuliah asal'
        }
        colors={colors}
        disabled={busy || initialLoading || Boolean(labsError) || !sourceClassOptions.length}
        onPress={() => setPicker('sourceClass')}
      />
      {labsError ? (
        <>
          <Text accessibilityRole="alert" style={{ color: colors.rosyDark }}>{labsError}</Text>
          <TransferButton label="Muat ulang lab" colors={colors} onPress={retryLabs} />
        </>
      ) : initialLoading || studentsLoading ? (
        <ActivityIndicator accessibilityLabel="Memuat data" color={colors.baltic} />
      ) : !sourceClassOptions.length ? (
        <Text style={{ color: colors.textSecondary }}>Belum ada kelas praktikum.</Text>
      ) : studentsError ? (
        <>
          <Text accessibilityRole="alert" style={{ color: colors.rosyDark }}>
            Daftar anggota kelas gagal dimuat.
          </Text>
          <TransferButton label="Muat ulang anggota" colors={colors} onPress={retryStudents} />
        </>
      ) : sourceClass && !sourceLab ? (
        <Text accessibilityRole="alert" style={{ color: colors.rosyDark }}>
          Kelas ini belum terhubung ke laboratorium aktif. Atur lab kelas terlebih dahulu.
        </Text>
      ) : sourceClass && classMembers.length ? (
        <>
          <Text style={[styles.helperText, { color: colors.textSecondary }]}>
            Mata kuliah: {sourceClass.courseName} · Lab asal: {sourceLab?.name}
          </Text>
          <TextInput
            accessibilityLabel="Cari nama, NIM/kode, atau peran anggota"
            placeholder="Cari nama, NIM/kode, atau peran"
            placeholderTextColor={colors.textSubtle}
            value={search}
            editable={!busy}
            onChangeText={setSearch}
            style={[styles.input, { borderColor: colors.border, color: colors.textPrimary }]}
          />
          {!visibleMembers.length ? (
            <Text style={{ color: colors.textSecondary }}>
              Anggota yang cocok tidak ditemukan.
            </Text>
          ) : null}
        </>
      ) : sourceClass ? (
        <Text style={{ color: colors.textSecondary }}>
          Belum ada anggota di kelas ini.
        </Text>
      ) : null}
    </View>
  );

  const renderMemberCard = (member: ClassTransferMember) => (
    <Pressable
      key={member.id}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected?.id === member.id, disabled: busy }}
      disabled={busy}
      onPress={() => {
        setMemberId(member.id);
        setTargetClassId('');
        setError('');
        setFeedback('');
      }}
      style={[
        styles.card,
        {
          borderColor: selected?.id === member.id ? colors.baltic : colors.border,
          backgroundColor: selected?.id === member.id ? colors.pacificSoft : colors.surface,
        },
      ]}
    >
      <Text style={[styles.label, { color: colors.textPrimary }]}>{member.displayName}</Text>
      <Text style={{ color: colors.textSecondary }}>
        {ROLE_LABELS[member.role]} · {member.identifier}
      </Text>
    </Pressable>
  );

  const actionFooter = selected || busy || error || feedback ? (
    <View
      style={[
        embedded ? styles.embeddedFooter : styles.footer,
        { borderColor: colors.border, backgroundColor: colors.surface },
      ]}
    >
      {selected && sourceClass ? (
        <>
          <TransferButton
            label={
              targetEntry
                ? `Lab tujuan: ${targetEntry.lab.name} (${targetEntry.cls.className})`
                : `Pilih lab tujuan (${sourceClass.courseName})`
            }
            colors={colors}
            disabled={busy || !targetOptions.length}
            onPress={() => setPicker('targetClass')}
          />
          {!targetOptions.length ? (
            <Text style={[styles.helperText, { color: colors.textSecondary }]}>
              Belum ada lab tujuan lain untuk mata kuliah {sourceClass.courseName}. Pemindahan hanya diperbolehkan dalam mata kuliah yang sama.
            </Text>
          ) : null}
          <TransferButton
            label={busy ? 'Memindahkan…' : 'Konfirmasi pindah'}
            colors={colors}
            disabled={busy || Boolean(transferValidationError)}
            primary
            onPress={requestTransfer}
          />
        </>
      ) : busy ? (
        <ActivityIndicator accessibilityLabel="Memindahkan anggota" color={colors.baltic} />
      ) : null}
      {error ? <Text accessibilityRole="alert" style={{ color: colors.rosyDark }}>{error}</Text> : null}
      {feedback ? <Text accessibilityLiveRegion="polite" style={{ color: colors.textPrimary }}>{feedback}</Text> : null}
    </View>
  ) : null;

  const pickerSheet = (
    <PickerBottomSheet
      visible={picker !== null}
      title={
        picker === 'targetClass'
          ? `Pilih lab tujuan (${sourceClass?.courseName ?? ''})`
          : 'Pilih kelas mata kuliah asal'
      }
      subtitle={
        picker === 'targetClass'
          ? 'Hanya menampilkan lab aktif pada mata kuliah praktikum yang sama'
          : 'Pilih kelas praktikum untuk melihat lab dan daftar anggotanya'
      }
      options={picker === 'targetClass' ? targetOptions : sourceClassOptions}
      selectedValue={picker === 'targetClass' ? targetClassId : sourceClassId}
      onSelect={handlePickerSelect}
      onClose={() => setPicker(null)}
      searchable
    />
  );

  if (embedded) {
    return (
      <View style={styles.embeddedContainer}>
        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
          Pindahkan anggota lab
        </Text>
        {headerSection}
        {actionFooter}
        {displayedMembers.map(renderMemberCard)}
        {pickerSheet}
      </View>
    );
  }

  return (
    <View style={[styles.screen, showFooter && styles.withFooter, { backgroundColor: colors.background }]}>
      <FlatList
        data={displayedMembers}
        keyExtractor={(member) => member.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingBottom: showFooter ? 16 : BottomTabInset + 16 }]}
        ListHeaderComponent={
          <View style={styles.header}>
            <SubScreenHeader backLabel="Master Lab" onBack={() => router.navigate(APP_ROUTES.MASTER_LAB)}
              title="Pindahkan Anggota Lab" />
            <View style={styles.section}>
              <TransferButton
                label={unassigned ? 'Belum ditempatkan' : source ? `Lab asal ${source.name}` : 'Pilih asal anggota'}
                colors={colors}
                disabled={busy || labsLoading || Boolean(labsError)}
                onPress={() => setPicker('source')}
              />
              {labsError ? (
                <>
                  <Text accessibilityRole="alert" style={[styles.body, { color: colors.rosyDark }]}>{labsError}</Text>
                  <TransferButton label="Muat ulang lab" colors={colors} onPress={retryLabs} />
                </>
              ) : labsLoading || loading ? (
                <ActivityIndicator accessibilityLabel="Memuat data" color={colors.baltic} />
              ) : membersError ? (
                <>
                  <Text accessibilityRole="alert" style={[styles.body, { color: colors.rosyDark }]}>Daftar anggota gagal dimuat.</Text>
                  <TransferButton label="Muat ulang anggota" colors={colors} onPress={retryMembers} />
                </>
              ) : members.length > 0 ? (
                <>
                  <TextInput
                    accessibilityLabel="Cari nama, kode, atau peran anggota"
                    placeholder="Cari nama, kode, atau peran"
                    placeholderTextColor={colors.textSubtle}
                    value={search}
                    editable={!busy}
                    onChangeText={setSearch}
                    style={[styles.input, {
                      borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.surface,
                    }]}
                  />
                  {!visibleMembers.length
                    ? <Text style={[styles.body, { color: colors.textSecondary }]}>Anggota yang cocok tidak ditemukan.</Text>
                    : null}
                </>
              ) : source || unassigned ? (
                <Text style={[styles.body, { color: colors.textSecondary }]}>
                  {unassigned ? 'Semua anggota sudah ditempatkan.' : 'Belum ada anggota di lab ini.'}
                </Text>
              ) : null}
            </View>
          </View>
        }
        renderItem={({ item: { member, name, identifier } }) => (
          <Pressable
            accessibilityRole="radio"
            accessibilityState={{ checked: selected?.id === member.id, disabled: busy }}
            disabled={busy}
            onPress={() => {
              setMemberId(member.id);
              setTargetId('');
              setError('');
              setFeedback('');
            }}
            style={({ pressed }) => [styles.card, {
              borderColor: selected?.id === member.id ? colors.pacificLight : colors.border,
              backgroundColor: selected?.id === member.id ? colors.pacificSoft : colors.surface,
            }, pressed && styles.pressed]}
          >
            <Text style={[styles.label, { color: colors.textPrimary }]}>{name}</Text>
            <Text style={[styles.body, { color: colors.textSecondary }]}>
              {ROLE_LABELS[member.role]} · {identifier}
            </Text>
            {member.role === 'aslab' ? (
              <Text style={[styles.body, { color: colors.textSecondary }]}>
                Penugasan awal: {labs.find((lab) => lab.id === member.initialLabId)?.name ?? member.initialLabId}
              </Text>
            ) : null}
          </Pressable>
        )}
      />
      {showFooter ? (
        <View style={[styles.footer, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          {selected ? (
            <>
              <TransferButton label={target ? `Lab tujuan: ${target.name}` : 'Pilih lab tujuan'}
                colors={colors} disabled={busy || !targetOptions.length} onPress={() => setPicker('target')} />
              {!targetOptions.length ? (
                <Text style={[styles.body, { color: colors.textSecondary }]}>Belum ada lab aktif lain sebagai tujuan.</Text>
              ) : null}
              <TransferButton label={busy ? 'Menyimpan…' : unassigned ? 'Tempatkan anggota' : 'Konfirmasi pindah'} colors={colors}
                disabled={busy || Boolean(transferError(selected, target))} primary onPress={requestTransfer} />
            </>
          ) : busy ? <ActivityIndicator accessibilityLabel="Memindahkan anggota" color={colors.baltic} /> : null}
          {error ? <Text accessibilityRole="alert" style={[styles.body, { color: colors.rosyDark }]}>{error}</Text> : null}
          {feedback ? <Text accessibilityLiveRegion="polite" style={[styles.body, { color: colors.pacificDark }]}>{feedback}</Text> : null}
        </View>
      ) : null}
      <PickerBottomSheet
        visible={picker !== null}
        title={picker === 'target' ? 'Pilih lab tujuan' : 'Pilih asal anggota'}
        options={picker === 'target' ? targetOptions : labOptions}
        selectedValue={picker === 'target' ? targetId : sourceId}
        onSelect={selectLab}
        onClose={() => setPicker(null)}
        searchable
      />
      {actionFooter}
      {pickerSheet}
    </View>
  );
}

function TransferButton({
  label,
  colors,
  onPress,
  disabled,
  primary,
}: {
  label: string;
  colors: ThemeColors;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, {
        backgroundColor: disabled ? colors.disabledSurface : primary ? colors.baltic : colors.pacificSoft,
      }, pressed && styles.pressed]}
    >
      <Text style={[styles.buttonLabel, { color: disabled ? colors.disabledText : primary ? Colors.light.surface : colors.pacificDark }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  withFooter: { paddingBottom: BottomTabInset },
  content: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', gap: 10 },
  header: { gap: 14 },
  section: { gap: 10, paddingHorizontal: 14 },
  label: { fontFamily: FontFamily.sansSemiBold, fontSize: 14 },
  body: { fontFamily: FontFamily.sansRegular, fontSize: 13, lineHeight: 18 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontFamily: FontFamily.sansRegular, fontSize: 14 },
  card: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 4, marginHorizontal: 14 },
  button: { minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 12 },
  buttonLabel: { fontFamily: FontFamily.sansSemiBold, fontSize: 13, textAlign: 'center' },
  footer: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: 1, gap: 8 },
  pressed: { opacity: 0.82 },
});
