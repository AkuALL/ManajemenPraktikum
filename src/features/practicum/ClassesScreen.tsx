import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Plus } from 'lucide-react-native';

import { AppHeader, getFirstName } from '@/components/ui/app-header';
import { PickerBottomSheet, type PickerOption } from '@/components/ui/picker-bottom-sheet';
import { QrSessionBottomSheet } from '@/features/attendance/QrSessionBottomSheet';
import { SearchFilterBar } from '@/components/ui/search-filter-bar';
import { CardListSkeleton } from '@/components/ui/skeleton';
import { Colors, FontFamily, MaxContentWidth, Radius } from '@/constants/theme';
import { useIdentity } from '@/features/identity';
import { APP_ROUTES, useRoleTabBarBottomPadding } from '@/features/navigation';
import {
  ClassCard,
  ClassFormModal,
  ClassMembersModal,
  type CreateClassInput,
  type CreateSessionInput,
  formatSessionDate,
  formatSessionTime,
  type PracticumClass,
  type PracticumSession,
  SessionFormModal,
  usePracticum,
} from '@/features/practicum';
import { ClassSessionsModal } from '@/features/practicum/components/ClassSessionsModal';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { showAlert } from '@/lib/cross-platform-alert';

type ClassFilterMode = 'all' | 'active' | 'live';

const FILTER_OPTIONS: PickerOption[] = [
  { value: 'active', label: 'Aktif', subtitle: 'Tampilkan semua kelas aktif semester ini' },
  { value: 'live', label: 'Live', subtitle: 'Hanya kelas yang sedang memiliki sesi berlangsung' },
];

function matchesClassSearch(cls: Pick<PracticumClass, 'courseName' | 'className' | 'lab'>, query: string) {
  return [cls.courseName, cls.className, cls.lab].some((value) => value?.toLowerCase().includes(query));
}

export default function ClassesScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const router = useRouter();
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const dockBottomPadding = useRoleTabBarBottomPadding();
  const { activeIdentity } = useIdentity();
  const isAssistant = activeIdentity?.role === 'assistant';
  const isAslab = activeIdentity?.role === 'aslab';
  const canAccessClasses = isAssistant || isAslab;
  const canManageClasses = isAslab;

  const {
    classes,
    sessions,
    loadingClasses,
    classesError,
    error,
    retryClasses,
    createClass,
    updateClass,
    deleteClass,
    getRegisteredStudents,
    getRegisteredAssistants,
    getClassMembers,
    addMember,
    removeMember,
    createSession,
    updateSession,
    openSession,
  } = usePracticum();

  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<ClassFilterMode>('all');
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const [expandedMap, setExpandedMap] = useState<Record<string, boolean>>({});

  const [formModalVisible, setFormModalVisible] = useState(false);
  const [classFormVersion, setClassFormVersion] = useState(0);
  const [editingClass, setEditingClass] = useState<PracticumClass | null>(null);

  const [membersModalVisible, setMembersModalVisible] = useState(false);
  const [managingClass, setManagingClass] = useState<PracticumClass | null>(null);
  const [managingSessionsClass, setManagingSessionsClass] = useState<PracticumClass | null>(null);
  const [sessionFormVisible, setSessionFormVisible] = useState(false);
  const [editingSession, setEditingSession] = useState<PracticumSession | null>(null);
  const [qrTarget, setQrTarget] = useState<{
    sessionId: string;
    classId: string;
    title: string;
    subtitle: string;
    radiusMeters?: number;
    status: PracticumSession['status'];
  } | null>(null);

  const [deletingClassId, setDeletingClassId] = useState<string | null>(null);
  const deletingClassRef = useRef<string | null>(null);

  const sessionsByClassId = useMemo(() => {
    const map = new Map<string, PracticumSession[]>();
    sessions.forEach((sess) => {
      const list = map.get(sess.classId);
      if (list) {
        list.push(sess);
      } else {
        map.set(sess.classId, [sess]);
      }
    });
    return map;
  }, [sessions]);

  const sessionByClassId = useMemo(() => {
    const map = new Map<string, PracticumSession>();
    sessions.forEach((sess) => {
      const existing = map.get(sess.classId);
      if (!existing || (sess.status === 'open' && existing.status !== 'open')) {
        map.set(sess.classId, sess);
      }
    });
    return map;
  }, [sessions]);

  const filteredClasses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return classes.filter((cls) => {
      const linkedSession = sessionByClassId.get(cls.id);
      if (filterMode === 'live' && linkedSession?.status !== 'open') {
        return false;
      }
      if (!q) return true;
      return matchesClassSearch(cls, q);
    });
  }, [classes, filterMode, searchQuery, sessionByClassId]);

  const handleOpenCreate = useCallback(() => {
    setEditingClass(null);
    setClassFormVersion((current) => current + 1);
    setFormModalVisible(true);
  }, []);

  const handleOpenEdit = useCallback((cls: PracticumClass) => {
    setEditingClass(cls);
    setClassFormVersion((current) => current + 1);
    setFormModalVisible(true);
  }, []);

  const handleOpenMembers = useCallback((cls: PracticumClass) => {
    setManagingClass(cls);
    setMembersModalVisible(true);
  }, []);

  const handleOpenSessions = useCallback((cls: PracticumClass) => {
    setManagingSessionsClass(cls);
  }, []);

  const handleAddSessionForClass = useCallback((cls: PracticumClass) => {
    setManagingSessionsClass(cls);
    setEditingSession(null);
    setSessionFormVisible(true);
  }, []);

  const handleRescheduleSession = useCallback((sess: PracticumSession) => {
    setEditingSession(sess);
    setSessionFormVisible(true);
  }, []);

  const handleSessionFormSubmit = async (input: CreateSessionInput) => {
    if (!canManageClasses) {
      throw new Error('Hanya Asisten Laboratorium yang berwenang mengelola sesi praktikum.');
    }
    if (editingSession) {
      await updateSession(editingSession.id, input);
      return;
    }
    await createSession(input);
  };

  const handleShowQr = useCallback(
    (cls: PracticumClass) => {
      const sess = sessionByClassId.get(cls.id);
      if (!sess) {
        showAlert('Belum ada sesi', 'Buat sesi praktikum terlebih dahulu sebelum membuat QR presensi.');
        return;
      }
      setQrTarget({
        sessionId: sess.id,
        classId: cls.id,
        title: `${cls.courseName} · ${cls.className}`,
        subtitle: cls.lab ?? sess?.location ?? 'Ruang Lab',
        radiusMeters: sess.radiusMeters,
        status: sess.status,
      });
    },
    [sessionByClassId],
  );

  const handleFormSubmit = async (input: CreateClassInput) => {
    if (!canManageClasses) {
      throw new Error('Hanya Asisten Laboratorium yang berwenang menambah atau mengubah kelas.');
    }
    if (editingClass) {
      await updateClass(editingClass.id, input);
      setExpandedMap((current) => ({ ...current, [editingClass.id]: true }));
      setSearchQuery((current) => matchesClassSearch(input, current.trim().toLowerCase()) ? current : '');
      return;
    }

    await createClass({ ...input, assistantIds: [] });
  };

  const handleDeleteClass = useCallback(
    async (classId: string) => {
      if (deletingClassRef.current) return;
      deletingClassRef.current = classId;
      setDeletingClassId(classId);
      try {
        await deleteClass(classId);
      } catch (err: any) {
        showAlert('Gagal Menghapus Kelas', err.message ?? 'Terjadi kesalahan');
      } finally {
        deletingClassRef.current = null;
        setDeletingClassId(null);
      }
    },
    [deleteClass],
  );

  if (!canAccessClasses) {
    return (
      <View style={[styles.guard, { backgroundColor: colors.background }]}>
        <Text style={[styles.guardTitle, { color: colors.textPrimary }]}>
          Halaman tidak tersedia
        </Text>
        <Text style={[styles.guardBody, { color: colors.textSecondary }]}>
          Pengelolaan kelas dan anggota praktikum hanya tersedia untuk Asisten.
        </Text>
      </View>
    );
  }

  const primaryLab = classes[0]?.lab ?? (isAslab ? 'Manajemen Kelas' : 'Asisten Praktikum');
  const filterLabel =
    FILTER_OPTIONS.find((opt) => opt.value === filterMode)?.label ?? 'Semua';

  const bodyContent = (
    <View style={embedded ? styles.embeddedBody : styles.bodyContainer}>
      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
          Daftar kelas ({filteredClasses.length})
        </Text>

        {canManageClasses ? (
          <Pressable
            accessibilityRole="button"
            onPress={handleOpenCreate}
            style={({ pressed }) => [
              styles.createPill,
              { backgroundColor: colors.rosy },
              pressed && styles.pressed,
            ]}
          >
            <Plus size={14} color="#FCFCFA" strokeWidth={2.4} />
            <Text style={styles.createPillText}>Kelas Baru</Text>
          </Pressable>
        ) : null}
      </View>

      <SearchFilterBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Cari nama atau kode kelas..."
        filterLabel={filterLabel}
        onPressFilter={() => setFilterSheetVisible(true)}
        isFilterActive={filterMode !== 'all'}
        onResetFilter={() => setFilterMode('all')}
      />

      {error ? (
        <View
          style={[
            styles.errorBanner,
            { backgroundColor: colors.rosySoft, borderColor: colors.rosyBorder },
          ]}
        >
          <Text style={[styles.errorText, { color: colors.rosyDark }]}>{error}</Text>
          {classesError ? (
            <Pressable onPress={retryClasses} style={styles.retryBtn}>
              <Text style={[styles.retryText, { color: colors.rosy }]}>Coba lagi</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {loadingClasses ? (
        <CardListSkeleton count={3} showActions label="Memuat daftar kelas" />
      ) : filteredClasses.length === 0 ? (
        <View
          style={[
            styles.emptyCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
            {classes.length === 0 ? 'Belum ada kelas praktikum' : 'Kelas tidak ditemukan'}
          </Text>
          <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
            {classes.length === 0
              ? (canManageClasses
                ? 'Tekan "+ Kelas Baru" untuk membuat kelas praktikum pertama Anda.'
                : 'Belum ada kelas praktikum yang ditugaskan oleh Asisten Laboratorium.')
              : 'Coba ubah kata kunci pencarian atau filter status kelas.'}
          </Text>
        </View>
      ) : (
        <View style={styles.list}>
          {filteredClasses.map((cls, index) => {
            const classSessions = sessionsByClassId.get(cls.id) ?? [];
            const linkedSession = sessionByClassId.get(cls.id);
            const hasLiveSession = linkedSession?.status === 'open';
            const defaultExpanded = hasLiveSession || index === 0;
            const expanded =
              expandedMap[cls.id] !== undefined ? expandedMap[cls.id] : defaultExpanded;
            const baseScheduleSummary = linkedSession
              ? `${formatSessionDate(linkedSession.date, linkedSession.startsAt)} · ${formatSessionTime(linkedSession.startsAt)}–${formatSessionTime(linkedSession.endsAt)}`
              : undefined;
            const scheduleSummary = baseScheduleSummary
              ? classSessions.length > 1
                ? `${baseScheduleSummary} (+${classSessions.length - 1} sesi)`
                : baseScheduleSummary
              : undefined;

            return (
              <ClassCard
                key={cls.id}
                practicumClass={cls}
                isAssistant={isAssistant}
                canManageClass={canManageClasses}
                canManageMembers={canAccessClasses}
                canShowQr={isAssistant}
                expanded={expanded}
                onToggleExpand={() =>
                  setExpandedMap((prev) => ({ ...prev, [cls.id]: !expanded }))
                }
                hasLiveSession={hasLiveSession}
                scheduleSummary={scheduleSummary}
                sessionCount={classSessions.length}
                assistantCount={cls.assistantIds.length}
                onShowQr={handleShowQr}
                onManageSessions={canManageClasses ? handleOpenSessions : undefined}
                onManageMembers={handleOpenMembers}
                onEdit={handleOpenEdit}
                onDelete={handleDeleteClass}
                isDeleting={deletingClassId === cls.id}
              />
            );
          })}
        </View>
      )}
    </View>
  );

  const overlays = (
    <>
      <PickerBottomSheet
        visible={filterSheetVisible}
        onClose={() => setFilterSheetVisible(false)}
        title="Filter Daftar Kelas"
        searchable={false}
        options={FILTER_OPTIONS}
        selectedValue={filterMode}
        onSelect={(val) => setFilterMode(val as ClassFilterMode)}
      />

      <QrSessionBottomSheet
        visible={Boolean(qrTarget)}
        onClose={() => setQrTarget(null)}
        sessionId={qrTarget?.sessionId ?? 'cls'}
        classId={qrTarget?.classId}
        sessionTitle={qrTarget?.title ?? ''}
        subtitle={qrTarget?.subtitle ?? ''}
        radiusMeters={qrTarget?.radiusMeters}
        sessionStatus={qrTarget?.status}
        onOpenSession={qrTarget?.status === 'scheduled' ? () => openSession(qrTarget.sessionId) : undefined}
      />

      <ClassFormModal
        key={classFormVersion}
        visible={formModalVisible}
        initialClass={editingClass}
        onClose={() => setFormModalVisible(false)}
        fetchAssistantCandidates={canManageClasses ? getRegisteredAssistants : undefined}
        onSubmit={handleFormSubmit}
        onDelete={handleDeleteClass}
      />

      <ClassMembersModal
        visible={membersModalVisible}
        practicumClass={
          managingClass
            ? (classes.find((c) => c.id === managingClass.id) ?? managingClass)
            : null
        }
        allClasses={classes}
        canManageMembers={canManageClasses}
        onClose={() => setMembersModalVisible(false)}
        fetchMembers={getClassMembers}
        fetchStudentCandidates={canManageClasses ? getRegisteredStudents : undefined}
        fetchAssistantCandidates={canManageClasses ? getRegisteredAssistants : undefined}
        onAddMember={addMember}
        onRemoveMember={removeMember}
        onUpdateAssistants={(classId, assistantIds) =>
          updateClass(classId, { assistantIds })
        }
      />

      {canManageClasses ? (
        <>
          <ClassSessionsModal
            visible={Boolean(managingSessionsClass) && !sessionFormVisible}
            practicumClass={
              managingSessionsClass
                ? (classes.find((c) => c.id === managingSessionsClass.id) ?? managingSessionsClass)
                : null
            }
            sessions={
              managingSessionsClass
                ? (sessionsByClassId.get(managingSessionsClass.id) ?? [])
                : []
            }
            onClose={() => setManagingSessionsClass(null)}
            onAddSession={handleAddSessionForClass}
            onRescheduleSession={handleRescheduleSession}
            onOpenSessionDetail={(sess) => {
              setManagingSessionsClass(null);
              router.push({
                pathname: '/schedule/[sessionId]',
                params: { sessionId: sess.id },
              });
            }}
          />

          <SessionFormModal
            visible={sessionFormVisible}
            classes={managingSessionsClass ? [managingSessionsClass] : classes}
            defaultClassId={managingSessionsClass?.id}
            initialSession={editingSession}
            onClose={() => {
              setSessionFormVisible(false);
              setEditingSession(null);
            }}
            onSubmit={handleSessionFormSubmit}
          />
        </>
      ) : null}
    </>
  );

  if (embedded) {
    return (
      <>
        {bodyContent}
        {overlays}
      </>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: dockBottomPadding }]}
        showsVerticalScrollIndicator={false}
      >
        <AppHeader
          eyebrow={`${isAslab ? 'Asisten Laboratorium' : 'Asisten Praktikum'} · ${primaryLab}`}
          title={`Hai, ${getFirstName(activeIdentity?.displayName)}`}
          monoBadge={activeIdentity?.identifier ?? 'AST-LAB'}
          statusBadge={`${classes.length} Kelas Aktif`}
          backLabel={isAslab ? 'Dashboard' : undefined}
          onBack={
            isAslab
              ? () =>
                  router.canGoBack()
                    ? router.back()
                    : router.replace(APP_ROUTES.DASHBOARD as never)
              : undefined
          }
        />

        {bodyContent}
      </ScrollView>

      {overlays}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 112,
    gap: 14,
  },
  bodyContainer: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: 14,
    gap: 12,
  },
  embeddedBody: {
    width: '100%',
    gap: 12,
  },
  guard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 8,
  },
  guardTitle: {
    fontFamily: FontFamily.displayBold,
    fontSize: 18,
    textAlign: 'center',
  },
  guardBody: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 19,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  sectionTitle: {
    fontFamily: FontFamily.displayBold,
    fontSize: 16.5,
  },
  createPill: {
    height: 36,
    borderRadius: Radius.sm,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  createPillText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 12.5,
    color: '#FCFCFA',
  },
  list: {
    gap: 10,
  },
  errorBanner: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
  errorText: {
    fontFamily: FontFamily.sansMedium,
    fontSize: 12.5,
  },
  retryBtn: {
    alignSelf: 'flex-start',
  },
  retryText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 12.5,
  },
  emptyCard: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontFamily: FontFamily.displayBold,
    fontSize: 16,
    textAlign: 'center',
  },
  emptyBody: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  pressed: {
    opacity: 0.78,
  },
});
