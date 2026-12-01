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

import { transferLabMember, useLabMembers } from './lab-member-store';
import { transferError, type LabMember } from './lab-members';

const ROLE_LABELS = { student: 'Praktikan', asprak: 'Asprak', aslab: 'Aslab' };
const UNASSIGNED = '/unassigned';

export default function LabMemberTransferScreen() {
  const { user } = useAuth();
  if (user?.role !== 'aslab') return null;
  return <TransferEditor key={user.uid} user={user} />;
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
  const selected = members.find((member) => member.id === memberId);
  const [targetId, setTargetId] = useState('');
  const target = labs.find((lab) => lab.id === targetId);
  const [picker, setPicker] = useState<'source' | 'target' | null>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const showFooter = Boolean(selected || busy || error || feedback);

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
    if (picker === 'target') {
      setTargetId(id);
    } else if (picker === 'source') {
      setSourceId(id);
      setMemberId('');
      setTargetId('');
      setSearch('');
    }
  }

  async function save(member: LabMember, destinationId: string, description: string) {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      await transferLabMember(member, destinationId, user.uid);
      setMemberId('');
      setTargetId('');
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
    if (!selected || writing.current) return;
    const problem = transferError(selected, target);
    if (problem || !target) {
      setError(problem ?? 'Pilih lab tujuan.');
      return;
    }
    const name = selected.role === 'aslab'
      ? selected.userId === user.uid ? user.displayName : 'Aslab penanggung jawab'
      : selected.displayName;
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

  return (
    <View style={[styles.screen, showFooter && styles.withFooter, { backgroundColor: colors.background }]}>
      <FlatList
        data={labsError || membersError || loading ? [] : visibleMembers}
        keyExtractor={({ member }) => member.id}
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
    </View>
  );
}

function TransferButton({ label, colors, onPress, disabled, primary }: {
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
