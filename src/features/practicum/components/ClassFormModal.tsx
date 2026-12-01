import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Check, Search } from 'lucide-react-native';

import { FlyAwayBottomSheet } from '@/components/ui/fly-away-bottom-sheet';
import { Colors, FontFamily } from '@/constants/theme';
import { useLabs } from '@/features/labs/firestore-labs';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { confirmAction } from '@/lib/cross-platform-alert';

import type {
  AddMemberInput,
  AssistantCandidate,
  CreateClassInput,
  PracticumClass,
  StudentCandidate,
} from '../types';
import { validateClassInput } from '../validation';

interface ClassFormModalProps {
  visible: boolean;
  initialClass?: PracticumClass | null;
  onClose: () => void;
  fetchAssistantCandidates?: () => Promise<AssistantCandidate[]>;
  fetchStudentCandidates?: () => Promise<StudentCandidate[]>;
  onSubmit: (
    input: CreateClassInput,
    initialStudents?: AddMemberInput[],
  ) => Promise<void>;
  onDelete?: (classId: string) => Promise<void>;
}

function ClassFormContent({
  initialClass,
  onClose,
  fetchAssistantCandidates,
  fetchStudentCandidates,
  onSubmit,
  onDelete,
}: {
  initialClass?: PracticumClass | null;
  onClose: () => void;
  fetchAssistantCandidates?: () => Promise<AssistantCandidate[]>;
  fetchStudentCandidates?: () => Promise<StudentCandidate[]>;
  onSubmit: (
    input: CreateClassInput,
    initialStudents?: AddMemberInput[],
  ) => Promise<void>;
  onDelete?: (classId: string) => Promise<void>;
}) {
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const { labs: storedLabs, loading: labsLoading } = useLabs();
  const activeLabs = storedLabs.filter((item) => item.isActive);

  const [courseName, setCourseName] = useState(initialClass?.courseName ?? '');
  const [className, setClassName] = useState(initialClass?.className ?? '');
  const [lab, setLab] = useState(initialClass?.lab ?? '');
  const [labId, setLabId] = useState(initialClass?.labId ?? '');
  const [selectedAssistantIds, setSelectedAssistantIds] = useState<string[]>(
    initialClass?.assistantIds ?? [],
  );
  const [assistantCandidates, setAssistantCandidates] = useState<AssistantCandidate[]>([]);
  const [loadingAssistants, setLoadingAssistants] = useState(
    Boolean(fetchAssistantCandidates),
  );
  const [assistantSearch, setAssistantSearch] = useState('');

  const [studentCandidates, setStudentCandidates] = useState<StudentCandidate[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(
    Boolean(!initialClass && fetchStudentCandidates),
  );
  const [studentSearch, setStudentSearch] = useState('');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (!fetchAssistantCandidates) return;
    let cancelled = false;
    fetchAssistantCandidates()
      .then((list) => {
        if (!cancelled) {
          setAssistantCandidates(list);
          setLoadingAssistants(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAssistantCandidates([]);
          setLoadingAssistants(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [fetchAssistantCandidates]);

  useEffect(() => {
    if (initialClass || !fetchStudentCandidates) return;
    let cancelled = false;
    fetchStudentCandidates()
      .then((list) => {
        if (!cancelled) {
          setStudentCandidates(list);
          setLoadingStudents(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStudentCandidates([]);
          setLoadingStudents(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [fetchStudentCandidates, initialClass]);

  const filteredAssistants = useMemo(() => {
    const q = assistantSearch.trim().toLowerCase();
    if (!q) return assistantCandidates;
    return assistantCandidates.filter(
      (a) =>
        a.displayName.toLowerCase().includes(q) ||
        a.identifier.toLowerCase().includes(q),
    );
  }, [assistantCandidates, assistantSearch]);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return studentCandidates;
    return studentCandidates.filter(
      (s) =>
        s.displayName.toLowerCase().includes(q) ||
        s.identifier.toLowerCase().includes(q),
    );
  }, [studentCandidates, studentSearch]);

  const toggleAssistant = (uid: string) => {
    setSelectedAssistantIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
  };

  const toggleStudent = (userId: string) => {
    setSelectedStudentIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  };

  const handleSubmit = async () => {
    if (submitting) return;

    const validation = validateClassInput({ courseName, className, lab, labId });
    if ('error' in validation) {
      setErrorMessage(validation.error);
      return;
    }

    const selectedSet = new Set(selectedStudentIds);
    const initialStudents: AddMemberInput[] = !initialClass
      ? studentCandidates
          .filter((s) => selectedSet.has(s.userId))
          .map((s) => ({
            userId: s.userId,
            displayName: s.displayName,
            identifier: s.identifier,
          }))
      : [];

    try {
      setSubmitting(true);
      setErrorMessage('');
      await onSubmit(
        {
          ...validation.value,
          assistantIds: selectedAssistantIds,
        },
        initialStudents.length > 0 ? initialStudents : undefined,
      );
      onClose();
    } catch (err: any) {
      setErrorMessage(err.message ?? 'Gagal menyimpan kelas');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeletePress = () => {
    if (!initialClass || !onDelete || submitting) return;
    confirmAction({
      title: 'Hapus Kelas',
      message: `Yakin ingin menghapus "${initialClass.courseName} · ${initialClass.className}"?`,
      confirmText: 'Hapus',
      destructive: true,
      onConfirm: () => {
        void (async () => {
          setSubmitting(true);
          try {
            await onDelete(initialClass.id);
            onClose();
          } catch (err: any) {
            setErrorMessage(err.message ?? 'Gagal menghapus kelas');
          } finally {
            setSubmitting(false);
          }
        })();
      },
    });
  };

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.form}
    >
      {errorMessage ? (
        <View
          accessibilityRole="alert"
          style={[
            styles.errorBox,
            { backgroundColor: colors.rosySoft, borderColor: colors.rosyBorder },
          ]}
        >
          <Text style={[styles.errorText, { color: colors.rosyDark }]}>{errorMessage}</Text>
        </View>
      ) : null}

      <View style={styles.fieldGroup}>
        <Text style={[styles.label, { color: colors.textSecondary }]}>
          Nama Mata Kuliah / Praktikum
        </Text>
        <TextInput
          style={[
            styles.input,
            {
              color: colors.textPrimary,
              borderColor: colors.border,
              backgroundColor: colors.background,
            },
          ]}
          placeholder="Contoh: Jaringan Komputer"
          placeholderTextColor={colors.textSubtle}
          value={courseName}
          onChangeText={(value) => {
            setCourseName(value);
            setErrorMessage('');
          }}
          editable={!submitting}
          maxLength={120}
        />
      </View>

      <View style={styles.fieldGroup}>
        <Text style={[styles.label, { color: colors.textSecondary }]}>Nama Kelas</Text>
        <TextInput
          style={[
            styles.input,
            {
              color: colors.textPrimary,
              borderColor: colors.border,
              backgroundColor: colors.background,
            },
          ]}
          placeholder="Contoh: A1, A2, B1, B2"
          placeholderTextColor={colors.textSubtle}
          autoCapitalize="characters"
          value={className}
          onChangeText={(value) => {
            setClassName(value);
            setErrorMessage('');
          }}
          editable={!submitting}
          maxLength={80}
        />
      </View>

      <View style={styles.fieldGroup}>
        <Text style={[styles.label, { color: colors.textSecondary }]}>
          Ruang Laboratorium (Opsional)
        </Text>
        {labsLoading ? (
          <Text style={[styles.helperNote, { color: colors.textSecondary }]}>
            Memuat daftar laboratorium dari database...
          </Text>
        ) : activeLabs.length === 0 ? (
          <Text style={[styles.helperNote, { color: colors.rosyDark }]}>
            Belum ada laboratorium di database. Jalankan seeder atau tambahkan di Master Lab.
          </Text>
        ) : (
          <View style={styles.labChipRow}>
            <Pressable
              accessibilityRole="button"
              disabled={submitting}
              onPress={() => {
                setLab('');
                setLabId('');
                setErrorMessage('');
              }}
              style={({ pressed }) => [
                styles.labChip,
                {
                  backgroundColor: !lab.trim() ? colors.pacificSoft : colors.background,
                  borderColor: !lab.trim() ? colors.pacific : colors.border,
                },
                pressed && styles.pressed,
              ]}
            >
              <Text
                style={[
                  styles.labChipText,
                  { color: !lab.trim() ? colors.pacificDark : colors.textSecondary },
                ]}
              >
                Belum ditentukan
              </Text>
            </Pressable>

            {activeLabs.map((item) => {
              const selected =
                (labId && labId === item.id) ||
                (!labId && lab.trim().toLowerCase() === item.name.toLowerCase());
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  disabled={submitting}
                  onPress={() => {
                    setLab(item.name);
                    setLabId(item.id);
                    setErrorMessage('');
                  }}
                  style={({ pressed }) => [
                    styles.labChip,
                    {
                      backgroundColor: selected ? colors.pacificSoft : colors.background,
                      borderColor: selected ? colors.pacific : colors.border,
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text
                    style={[
                      styles.labChipText,
                      { color: selected ? colors.pacificDark : colors.textPrimary },
                    ]}
                  >
                    {item.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>

      {fetchAssistantCandidates ? (
        <View style={styles.fieldGroup}>
          <View style={styles.sectionHeaderInline}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>
              Pilih Asisten Praktikum
            </Text>
            <Text style={[styles.countMeta, { color: colors.pacificDark }]}>
              {selectedAssistantIds.length} dipilih
            </Text>
          </View>

          <View
            style={[
              styles.searchBox,
              { backgroundColor: colors.background, borderColor: colors.border },
            ]}
          >
            <Search size={14} color={colors.textSubtle} strokeWidth={2} />
            <TextInput
              value={assistantSearch}
              onChangeText={setAssistantSearch}
              placeholder="Cari nama atau kode asisten praktikum..."
              placeholderTextColor={colors.textSubtle}
              editable={!submitting}
              style={[styles.searchInput, { color: colors.textPrimary }]}
            />
          </View>

          {loadingAssistants ? (
            <ActivityIndicator color={colors.pacific} size="small" />
          ) : filteredAssistants.length === 0 ? (
            <Text style={[styles.helperNote, { color: colors.textSecondary }]}>
              {assistantCandidates.length === 0
                ? 'Belum ada akun asisten praktikum terdaftar.'
                : 'Asisten praktikum tidak ditemukan.'}
            </Text>
          ) : (
            <ScrollView
              nestedScrollEnabled
              style={[styles.checklistScroll, { borderColor: colors.border }]}
              contentContainerStyle={styles.checklistContent}
              showsVerticalScrollIndicator={false}
            >
              {filteredAssistants.map((assistant) => {
                const checked = selectedAssistantIds.includes(assistant.uid);
                return (
                  <Pressable
                    key={assistant.uid}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked }}
                    disabled={submitting}
                    onPress={() => toggleAssistant(assistant.uid)}
                    style={({ pressed }) => [
                      styles.checkRow,
                      {
                        backgroundColor: checked ? colors.pacificSoft : colors.background,
                        borderColor: checked ? colors.pacific : colors.border,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <View
                      style={[
                        styles.checkbox,
                        {
                          backgroundColor: checked ? colors.pacific : colors.surface,
                          borderColor: checked ? colors.pacific : colors.borderStrong,
                        },
                      ]}
                    >
                      {checked ? <Check size={12} color="#FCFCFA" strokeWidth={3} /> : null}
                    </View>
                    <View style={styles.checkInfo}>
                      <Text style={[styles.checkName, { color: colors.textPrimary }]} numberOfLines={1}>
                        {assistant.displayName}
                      </Text>
                      <Text style={[styles.checkMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                        {assistant.identifier}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
        </View>
      ) : null}

      {!initialClass && fetchStudentCandidates ? (
        <View style={styles.fieldGroup}>
          <View style={styles.sectionHeaderInline}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>
              Tambah Praktikan (opsional)
            </Text>
            <Text style={[styles.countMeta, { color: colors.pacificDark }]}>
              {selectedStudentIds.length} dipilih
            </Text>
          </View>

          <View
            style={[
              styles.searchBox,
              { backgroundColor: colors.background, borderColor: colors.border },
            ]}
          >
            <Search size={14} color={colors.textSubtle} strokeWidth={2} />
            <TextInput
              value={studentSearch}
              onChangeText={setStudentSearch}
              placeholder="Cari nama atau NIM praktikan..."
              placeholderTextColor={colors.textSubtle}
              editable={!submitting}
              style={[styles.searchInput, { color: colors.textPrimary }]}
            />
          </View>

          {loadingStudents ? (
            <ActivityIndicator color={colors.pacific} size="small" />
          ) : filteredStudents.length === 0 ? (
            <Text style={[styles.helperNote, { color: colors.textSecondary }]}>
              {studentCandidates.length === 0
                ? 'Belum ada akun praktikan terdaftar.'
                : 'Praktikan tidak ditemukan.'}
            </Text>
          ) : (
            <ScrollView
              nestedScrollEnabled
              style={[styles.checklistScroll, { borderColor: colors.border }]}
              contentContainerStyle={styles.checklistContent}
              showsVerticalScrollIndicator={false}
            >
              {filteredStudents.map((student) => {
                const checked = selectedStudentIds.includes(student.userId);
                return (
                  <Pressable
                    key={student.userId}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked }}
                    disabled={submitting}
                    onPress={() => toggleStudent(student.userId)}
                    style={({ pressed }) => [
                      styles.checkRow,
                      {
                        backgroundColor: checked ? colors.pacificSoft : colors.background,
                        borderColor: checked ? colors.pacific : colors.border,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <View
                      style={[
                        styles.checkbox,
                        {
                          backgroundColor: checked ? colors.pacific : colors.surface,
                          borderColor: checked ? colors.pacific : colors.borderStrong,
                        },
                      ]}
                    >
                      {checked ? <Check size={12} color="#FCFCFA" strokeWidth={3} /> : null}
                    </View>
                    <View style={styles.checkInfo}>
                      <Text style={[styles.checkName, { color: colors.textPrimary }]} numberOfLines={1}>
                        {student.displayName}
                      </Text>
                      <Text style={[styles.checkMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                        {student.identifier}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
        </View>
      ) : null}

      <View style={styles.buttonRow}>
        <Pressable
          accessibilityRole="button"
          onPress={onClose}
          disabled={submitting}
          style={({ pressed }) => [
            styles.cancelBtn,
            { backgroundColor: colors.background, borderColor: colors.border },
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.cancelBtnText, { color: colors.textSecondary }]}>Batal</Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => void handleSubmit()}
          disabled={submitting}
          style={({ pressed }) => [
            styles.submitBtn,
            { backgroundColor: colors.rosy },
            pressed && styles.pressed,
          ]}
        >
          {submitting ? (
            <ActivityIndicator color="#FCFCFA" size="small" />
          ) : (
            <Text style={styles.submitBtnText}>
              {initialClass ? 'Simpan Perubahan' : 'Buat Kelas'}
            </Text>
          )}
        </Pressable>
      </View>

      {initialClass && onDelete ? (
        <Pressable
          accessibilityRole="button"
          onPress={handleDeletePress}
          disabled={submitting}
          style={({ pressed }) => [
            styles.deleteBtn,
            { backgroundColor: colors.rosySoft, borderColor: colors.rosyBorder },
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.deleteBtnText, { color: colors.rosyDark }]}>Hapus Kelas Ini</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

export function ClassFormModal({
  visible,
  initialClass,
  onClose,
  fetchAssistantCandidates,
  fetchStudentCandidates,
  onSubmit,
  onDelete,
}: ClassFormModalProps) {
  return (
    <FlyAwayBottomSheet
      visible={visible}
      onClose={onClose}
      title={initialClass ? 'Ubah Kelas Praktikum' : 'Tambah Kelas Baru'}
      subtitle="Lengkapi detail mata kuliah, asisten praktikum, dan praktikan"
      maxHeight="90%"
    >
      <ClassFormContent
        key={initialClass?.id ?? 'new-class'}
        initialClass={initialClass}
        onClose={onClose}
        fetchAssistantCandidates={fetchAssistantCandidates}
        fetchStudentCandidates={fetchStudentCandidates}
        onSubmit={onSubmit}
        onDelete={onDelete}
      />
    </FlyAwayBottomSheet>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: 13,
    paddingBottom: 12,
  },
  errorBox: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  errorText: {
    fontFamily: FontFamily.sansMedium,
    fontSize: 12.5,
  },
  fieldGroup: {
    gap: 6,
  },
  sectionHeaderInline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  countMeta: {
    fontFamily: FontFamily.monoMedium,
    fontSize: 11.5,
    fontVariant: ['tabular-nums'],
  },
  label: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 12,
  },
  input: {
    height: 44,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    fontFamily: FontFamily.sansRegular,
    fontSize: 13.5,
  },
  searchBox: {
    height: 40,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontFamily: FontFamily.sansRegular,
    fontSize: 13,
  },
  checklistScroll: {
    maxHeight: 160,
    borderWidth: 1,
    borderRadius: 12,
  },
  checklistContent: {
    padding: 6,
    gap: 6,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkInfo: {
    flex: 1,
    gap: 1,
  },
  checkName: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 13,
  },
  checkMeta: {
    fontFamily: FontFamily.monoMedium,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  helperNote: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 12,
    lineHeight: 17,
  },
  labChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  labChip: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  labChipText: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 12.5,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  cancelBtn: {
    flex: 1,
    height: 46,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 13.5,
  },
  submitBtn: {
    flex: 1.4,
    height: 46,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtnText: {
    color: '#FCFCFA',
    fontFamily: FontFamily.sansBold,
    fontSize: 13.5,
  },
  deleteBtn: {
    height: 42,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteBtnText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 12.5,
  },
  pressed: {
    opacity: 0.78,
  },
});
