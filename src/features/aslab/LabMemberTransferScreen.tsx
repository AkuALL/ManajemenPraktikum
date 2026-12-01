import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { SubScreenHeader } from '@/components/ui/app-header';
import { PickerBottomSheet } from '@/components/ui/picker-bottom-sheet';
import { Colors, FontFamily, MaxContentWidth } from '@/constants/theme';
import { useAuth } from '@/features/auth';
import { useLabs } from '@/features/labs/firestore-labs';
import { APP_ROUTES } from '@/features/navigation';
import { usePracticum } from '@/features/practicum';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { confirmAction } from '@/lib/cross-platform-alert';

import { fetchAslabDirectory, transferLabMember, useLabMembers } from './lab-member-store';
import { transferError, type LabMember } from './lab-members';

const ROLE_LABELS = {
  student: 'Praktikan',
  asprak: 'Asisten Praktikum',
  aslab: 'Asisten Laboratorium',
};
type ActionColors = (typeof Colors)['light' | 'dark'];

export default function LabMemberTransferScreen() {
  const { user } = useAuth();
  if (user?.role !== 'aslab') return null;
  return <TransferEditor key={user.uid} user={user} />;
}

function TransferEditor({ user }: { user: { uid: string; displayName: string; identifier: string } }) {
  const router = useRouter();
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const { labs, loading: labsLoading, error: labsError, retry: retryLabs } = useLabs();
  const { classes } = usePracticum({ sessions: false });
  const [aslabDirectory, setAslabDirectory] = useState<Map<string, { displayName: string; identifier: string }>>(
    () => new Map(),
  );
  const [sourceId, setSourceId] = useState('');
  const source = labs.find((lab) => lab.id === sourceId);
  const { members, loading, error: membersError, retry: retryMembers } = useLabMembers(source);
  const [memberId, setMemberId] = useState('');
  const selected = members.find((member) => member.id === memberId);
  const [targetId, setTargetId] = useState('');
  const [targetClassId, setTargetClassId] = useState('');
  const target = labs.find((lab) => lab.id === targetId);
  const [picker, setPicker] = useState<'source' | 'target' | 'targetClass' | null>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    let active = true;
    void fetchAslabDirectory()
      .then((map) => {
        if (active) setAslabDirectory(map);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const targetLabClasses = useMemo(() => {
    if (!target || selected?.role === 'aslab') return [];
    return classes.filter(
      (cls) =>
        cls.labId === target.id ||
        (cls.lab && cls.lab.trim().toLowerCase() === target.name.trim().toLowerCase()),
    );
  }, [classes, selected?.role, target]);
  const selectedTargetClass = targetLabClasses.find((cls) => cls.id === targetClassId) ?? targetLabClasses[0];

  const visibleMembers = useMemo(() => {
    const searchText = search.trim().toLowerCase();
    return members.map((member) => {
      if (member.role !== 'aslab') {
        return { member, name: member.displayName, identifier: member.identifier };
      }
      if (member.userId === user.uid) {
        return { member, name: user.displayName, identifier: user.identifier };
      }
      const profile = aslabDirectory.get(member.userId);
      return profile
        ? { member, name: profile.displayName, identifier: profile.identifier }
        : { member, name: 'Asisten Laboratorium penanggung jawab', identifier: member.userId };
    }).filter(({ member, name, identifier }) =>
      `${name} ${identifier} ${ROLE_LABELS[member.role]}`.toLowerCase().includes(searchText)
    ).sort((a, b) => a.name.localeCompare(b.name) || a.identifier.localeCompare(b.identifier));
  }, [aslabDirectory, members, search, user.displayName, user.identifier, user.uid]);

  const labOptions = useMemo(() => labs.map((lab) => ({
    value: lab.id,
    label: lab.name,
    subtitle: `${lab.courseName ?? lab.building} · ${lab.isActive ? 'Aktif' : 'Nonaktif'}`,
  })), [labs]);
  const targetOptions = useMemo(() => labs.filter((lab) => lab.isActive && lab.id !== sourceId)
    .map((lab) => ({ value: lab.id, label: lab.name, subtitle: lab.courseName ?? lab.building })),
  [labs, sourceId]);

  function selectLab(id: string) {
    setError('');
    setFeedback('');
    if (picker === 'targetClass') {
      setTargetClassId(id);
    } else if (picker === 'target') {
      setTargetId(id);
      setTargetClassId('');
    } else if (picker === 'source') {
      setSourceId(id);
      setMemberId('');
      setTargetId('');
      setTargetClassId('');
      setSearch('');
    }
  }

  async function save(member: LabMember, destinationId: string, description: string, destinationClassId?: string) {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      await transferLabMember(member, destinationId, user.uid, destinationClassId);
      setMemberId('');
      setTargetId('');
      setTargetClassId('');
      setFeedback(description);
    } catch (cause) {
      const message = cause instanceof Error && cause.name !== 'FirebaseError'
        ? cause.message
        : 'Transfer gagal. Periksa koneksi dan izin Firestore, lalu coba lagi.';
      setError(message);
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  function requestTransfer() {
    if (!selected || !source || writing.current) return;
    const problem = transferError(selected, target);
    if (problem || !target) {
      setError(problem ?? 'Pilih lab tujuan.');
      return;
    }
    const aslabProfile = selected.role === 'aslab' ? aslabDirectory.get(selected.userId) : undefined;
    const name = selected.role === 'aslab'
      ? selected.userId === user.uid
        ? user.displayName
        : (aslabProfile?.displayName ?? 'Asisten Laboratorium penanggung jawab')
      : selected.displayName;
    confirmAction({
      title: 'Pindahkan anggota?',
      message: `${name} akan dipindahkan dari ${source.name} ke ${target.name}. Jadwal sesi tetap mengikuti kelas asal.`,
      confirmText: 'Pindahkan',
      onConfirm: () =>
        void save(selected, target.id, `${name} dipindahkan ke ${target.name}.`, selectedTargetClass?.id),
    });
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
        subtitle="Transfer praktikan, asisten praktikum, atau asisten laboratorium antar laboratorium."
      />
      <FlatList
        data={labsError || membersError || loading ? [] : visibleMembers}
        keyExtractor={({ member }) => member.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={styles.section}>
            <TransferButton
              label={source ? `Lab asal: ${source.name}` : 'Pilih lab asal'}
              colors={colors}
              disabled={busy || labsLoading || Boolean(labsError) || !labOptions.length}
              onPress={() => setPicker('source')}
            />
            {labsError ? (
              <>
                <Text accessibilityRole="alert" style={{ color: colors.rosyDark }}>{labsError}</Text>
                <TransferButton label="Muat ulang lab" colors={colors} onPress={retryLabs} />
              </>
            ) : labsLoading || loading ? (
              <ActivityIndicator accessibilityLabel="Memuat data" color={colors.baltic} />
            ) : !labOptions.length ? (
              <Text style={{ color: colors.textSecondary }}>Belum ada laboratorium.</Text>
            ) : membersError ? (
              <>
                <Text accessibilityRole="alert" style={{ color: colors.rosyDark }}>Daftar anggota gagal dimuat.</Text>
                <TransferButton label="Muat ulang anggota" colors={colors} onPress={retryMembers} />
              </>
            ) : source && members.length ? (
              <>
                <TextInput
                  accessibilityLabel="Cari nama, kode, atau peran anggota"
                  placeholder="Cari nama, kode, atau peran"
                  placeholderTextColor={colors.textSubtle}
                  value={search}
                  editable={!busy}
                  onChangeText={setSearch}
                  style={[styles.input, { borderColor: colors.border, color: colors.textPrimary }]}
                />
                {!visibleMembers.length
                  ? <Text style={{ color: colors.textSecondary }}>Anggota yang cocok tidak ditemukan.</Text>
                  : null}
              </>
            ) : source ? (
              <Text style={{ color: colors.textSecondary }}>Belum ada anggota di lab ini.</Text>
            ) : null}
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
            style={[styles.card, {
              borderColor: selected?.id === member.id ? colors.baltic : colors.border,
              backgroundColor: selected?.id === member.id ? colors.pacificSoft : colors.surface,
            }]}
          >
            <Text style={[styles.label, { color: colors.textPrimary }]}>{name}</Text>
            <Text style={{ color: colors.textSecondary }}>
              {ROLE_LABELS[member.role]} · {identifier}
            </Text>
            {member.role === 'aslab' ? (
              <Text style={{ color: colors.textSecondary }}>
                Penugasan awal: {labs.find((lab) => lab.id === member.initialLabId)?.name ?? member.initialLabId}
              </Text>
            ) : null}
          </Pressable>
        )}
      />
      {selected || busy || error || feedback ? (
        <View style={[styles.footer, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          {selected ? (
            <>
              <TransferButton label={target ? `Lab tujuan: ${target.name}` : 'Pilih lab tujuan'}
                colors={colors} disabled={busy || !targetOptions.length} onPress={() => setPicker('target')} />
              {targetLabClasses.length > 1 ? (
                <TransferButton
                  label={`Kelas tujuan: ${selectedTargetClass ? `${selectedTargetClass.courseName} · ${selectedTargetClass.className}` : 'Otomatis'}`}
                  colors={colors}
                  disabled={busy}
                  onPress={() => setPicker('targetClass')}
                />
              ) : null}
              {!targetOptions.length ? (
                <Text style={{ color: colors.textSecondary }}>Belum ada lab aktif lain sebagai tujuan.</Text>
              ) : null}
              <TransferButton label={busy ? 'Memindahkan…' : 'Konfirmasi pindah'} colors={colors}
                disabled={busy || Boolean(transferError(selected, target))} primary onPress={requestTransfer} />
            </>
          ) : busy ? <ActivityIndicator accessibilityLabel="Memindahkan anggota" color={colors.baltic} /> : null}
          {error ? <Text accessibilityRole="alert" style={{ color: colors.rosyDark }}>{error}</Text> : null}
          {feedback ? <Text accessibilityLiveRegion="polite" style={{ color: colors.textPrimary }}>{feedback}</Text> : null}
        </View>
      ) : null}
      <PickerBottomSheet
        visible={picker !== null}
        title={
          picker === 'targetClass'
            ? 'Pilih kelas tujuan'
            : picker === 'target'
              ? 'Pilih lab tujuan'
              : 'Pilih lab asal'
        }
        options={
          picker === 'targetClass'
            ? targetLabClasses.map((cls) => ({
                value: cls.id,
                label: `${cls.courseName} · ${cls.className}`,
                subtitle: `${cls.memberUids?.length ?? 0} praktikan`,
              }))
            : picker === 'target'
              ? targetOptions
              : labOptions
        }
        selectedValue={
          picker === 'targetClass'
            ? (selectedTargetClass?.id ?? '')
            : picker === 'target'
              ? targetId
              : sourceId
        }
        onSelect={selectLab}
        onClose={() => setPicker(null)}
        searchable
      />
    </View>
  );
}

function TransferButton({ label, colors, onPress, disabled, primary }: {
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
      style={[styles.button, {
        backgroundColor: primary ? colors.baltic : colors.pacificSoft,
        opacity: disabled ? 0.55 : 1,
      }]}
    >
      <Text style={[styles.label, { color: primary ? '#fff' : colors.pacificDark }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', padding: 16, gap: 10 },
  section: { gap: 10 },
  title: { fontFamily: FontFamily.displayBold, fontSize: 26 },
  label: { fontFamily: FontFamily.sansSemiBold, fontSize: 14 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10 },
  card: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 3 },
  button: { minHeight: 44, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, borderRadius: 10 },
  footer: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', padding: 12, borderTopWidth: 1, gap: 8 },
});
