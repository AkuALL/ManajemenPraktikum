import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { SubScreenHeader } from '@/components/ui/app-header';
import { PickerBottomSheet } from '@/components/ui/picker-bottom-sheet';
import { Colors, FontFamily, MaxContentWidth, Radius } from '@/constants/theme';
import { useAuth } from '@/features/auth';
import { useLabs, type StoredLab } from '@/features/labs/firestore-labs';
import { APP_ROUTES } from '@/features/navigation';
import { usePracticum, type PracticumClass } from '@/features/practicum';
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

type ActionColors = (typeof Colors)['light' | 'dark'];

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

function TransferEditor({
  user,
  embedded = false,
}: {
  user: { uid: string; displayName: string; identifier: string };
  embedded?: boolean;
}) {
  const router = useRouter();
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const { labs, loading: labsLoading, error: labsError, retry: retryLabs } = useLabs();
  const { classes, loadingClasses } = usePracticum({ sessions: false });
  const [assistantDirectory, setAssistantDirectory] = useState<
    Map<string, { displayName: string; identifier: string }>
  >(() => new Map());

  const [sourceClassId, setSourceClassId] = useState('');
  const [memberId, setMemberId] = useState('');
  const [targetClassId, setTargetClassId] = useState('');
  const [picker, setPicker] = useState<'sourceClass' | 'targetClass' | null>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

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
    return classMembers
      .filter((member) =>
        `${member.displayName} ${member.identifier} ${ROLE_LABELS[member.role]}`
          .toLowerCase()
          .includes(searchText),
      )
      .sort(
        (left, right) =>
          left.role.localeCompare(right.role) ||
          left.displayName.localeCompare(right.displayName) ||
          left.identifier.localeCompare(right.identifier),
      );
  }, [classMembers, search]);

  const sourceClassOptions = useMemo(
    () =>
      sortedClasses.map((cls) => {
        const lab = resolveClassLab(cls, labs);
        return {
          value: cls.id,
          label: `${cls.courseName} · ${cls.className}`,
          subtitle: `${lab?.name ?? cls.lab ?? 'Lab belum diatur'} · ${cls.memberUids?.length ?? 0} praktikan · ${cls.assistantIds.length} asprak`,
        };
      }),
    [labs, sortedClasses],
  );

  const sameCourseTargets = useMemo(() => {
    if (!sourceClass || !sourceLab) return [];
    return sortedClasses
      .filter(
        (cls) => cls.id !== sourceClass.id && isSameCourse(sourceClass.courseName, cls.courseName),
      )
      .map((cls) => ({ cls, lab: resolveClassLab(cls, labs) }))
      .filter(
        (entry): entry is { cls: PracticumClass; lab: StoredLab } =>
          Boolean(entry.lab && entry.lab.isActive && entry.lab.id !== sourceLab.id),
      );
  }, [labs, sortedClasses, sourceClass, sourceLab]);

  const targetEntry = sameCourseTargets.find((entry) => entry.cls.id === targetClassId);
  const targetOptions = useMemo(
    () =>
      sameCourseTargets.map(({ cls, lab }) => ({
        value: cls.id,
        label: `${lab.name} (${cls.className})`,
        subtitle: `${cls.courseName} · ${cls.memberUids?.length ?? 0} praktikan · ${cls.assistantIds.length} asprak`,
      })),
    [sameCourseTargets],
  );

  function handlePickerSelect(id: string) {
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
    if (!selected || !sourceClass || !sourceLab || writing.current) return;
    const problem = transferClassError(
      { id: sourceClass.id, courseName: sourceClass.courseName, labId: sourceLab.id },
      targetEntry ? { id: targetEntry.cls.id, courseName: targetEntry.cls.courseName, labId: targetEntry.lab.id } : undefined,
      targetEntry?.lab,
      sourceLab.id,
    );
    if (problem || !targetEntry) {
      setError(problem ?? 'Pilih lab tujuan pada mata kuliah yang sama.');
      return;
    }

    const { cls: targetClass, lab: targetLab } = targetEntry;
    confirmAction({
      title: 'Pindahkan anggota?',
      message: `${selected.displayName} (${ROLE_LABELS[selected.role]}) akan dipindahkan pada mata kuliah ${sourceClass.courseName} dari ${sourceLab.name} (${sourceClass.className}) ke ${targetLab.name} (${targetClass.className}).`,
      confirmText: 'Pindahkan',
      onConfirm: () =>
        void saveTransfer(
          selected,
          sourceClass,
          targetClass,
          sourceLab,
          targetLab,
          `${selected.displayName} dipindahkan ke ${targetLab.name} (${targetClass.courseName} · ${targetClass.className}).`,
        ),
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
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <SubScreenHeader
        backLabel="Master Lab"
        onBack={() =>
          router.canGoBack()
            ? router.back()
            : router.replace(APP_ROUTES.MASTER_LAB as never)
        }
        title="Pindahkan Anggota Lab"
        subtitle="Pilih kelas mata kuliah asal, pilih anggota, lalu arahkan ke lab tujuan pada mata kuliah yang sama."
      />
      <FlatList
        data={displayedMembers}
        keyExtractor={(member) => member.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
        ListHeaderComponent={headerSection}
        renderItem={({ item }) => renderMemberCard(item)}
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
  colors: ActionColors;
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
      style={[
        styles.button,
        {
          backgroundColor: primary ? colors.baltic : colors.pacificSoft,
          opacity: disabled ? 0.55 : 1,
        },
      ]}
    >
      <Text style={[styles.label, { color: primary ? '#fff' : colors.pacificDark }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  embeddedContainer: { width: '100%', gap: 10 },
  sectionTitle: { fontFamily: FontFamily.sansBold, fontSize: 14 },
  content: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', padding: 16, gap: 10 },
  section: { gap: 10 },
  label: { fontFamily: FontFamily.sansSemiBold, fontSize: 14 },
  helperText: { fontFamily: FontFamily.sansRegular, fontSize: 12, lineHeight: 17 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: Radius.md, paddingHorizontal: 10 },
  card: { borderWidth: 1, borderRadius: Radius.lg, padding: 12, gap: 3 },
  button: { minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, borderRadius: Radius.md },
  footer: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', padding: 12, borderTopWidth: 1, gap: 8 },
  embeddedFooter: { borderWidth: 1, borderRadius: Radius.lg, padding: 12, gap: 8 },
});
