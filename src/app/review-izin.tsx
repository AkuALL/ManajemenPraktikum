import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { ChevronRight } from 'lucide-react-native';

import { AccordionGroup } from '@/components/ui/accordion-group';
import { AppHeader, getFirstName } from '@/components/ui/app-header';
import { PickerBottomSheet, type PickerOption } from '@/components/ui/picker-bottom-sheet';
import { SearchFilterBar } from '@/components/ui/search-filter-bar';
import { CardListSkeleton } from '@/components/ui/skeleton';
import { Colors, FontFamily, MaxContentWidth, Radius } from '@/constants/theme';
import { useAuth } from '@/features/auth';
import {
  LeaveAttachmentPreview,
  resolveLeaveAttachment,
  useAssistantLeaveRequests,
  useLeave,
} from '@/features/leave';
import { AI_RECOMMENDATION_LABELS, AI_SENTIMENT_LABELS } from '@/features/leave/ai-analysis';
import { formatLeaveSentiment } from '@/features/leave/sentiment';
import { useRoleTabBarBottomPadding } from '@/features/navigation';
import {
  formatSessionTime,
  type StudentCandidate,
  usePracticum,
} from '@/features/practicum';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { confirmAction, showAlert } from '@/lib/cross-platform-alert';
import type { LeaveRequest } from '@/types';

type ReviewFilterMode = 'pending' | 'all' | 'done';

const FILTER_OPTIONS: PickerOption[] = [
  { value: 'pending', label: 'Pending', subtitle: 'Pengajuan izin yang menunggu konfirmasi' },
  { value: 'done', label: 'Selesai', subtitle: 'Riwayat izin yang sudah disetujui / ditolak' },
];

export default function LeaveReviewScreen() {
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;
  const dockBottomPadding = useRoleTabBarBottomPadding();
  const { user } = useAuth();
  const { classes, sessions, loadingClasses, getRegisteredStudents } = usePracticum();
  const classIds = useMemo(() => classes.map((item) => item.id), [classes]);
  const sessionById = useMemo(() => new Map(sessions.map((item) => [item.id, item])), [sessions]);
  const classById = useMemo(() => new Map(classes.map((item) => [item.id, item])), [classes]);

  const { requests, loading, error, retry } = useAssistantLeaveRequests(
    classIds,
    undefined,
    !loadingClasses,
  );
  const { analyzeLeave, reviewLeave } = useLeave();

  const [students, setStudents] = useState<StudentCandidate[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<ReviewFilterMode>('all');
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const [focusedRequestId, setFocusedRequestId] = useState<string | null>(null);
  const [doneExpanded, setDoneExpanded] = useState(false);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [sentimentStates, setSentimentStates] = useState<
    Partial<Record<string, 'analyzing' | 'saved' | 'failed'>>
  >({});
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (user?.role !== 'assistant') return;
    let cancelled = false;
    getRegisteredStudents()
      .then((list) => {
        if (!cancelled) setStudents(list);
      })
      .catch(() => {
        if (!cancelled) setStudents([]);
      });
    return () => {
      cancelled = true;
    };
  }, [getRegisteredStudents, user?.role]);

  const studentById = useMemo(() => {
    const map = new Map<string, StudentCandidate>();
    students.forEach((s) => {
      if (s.authUid) map.set(s.authUid, s);
      map.set(s.userId, s);
      map.set(s.identifier.trim().toLowerCase(), s);
    });
    return map;
  }, [students]);

  const pendingRequests = useMemo(
    () => requests.filter((r) => r.status === 'pending'),
    [requests],
  );
  const processedRequests = useMemo(
    () => requests.filter((r) => r.status !== 'pending'),
    [requests],
  );

  const matchesSearch = (req: LeaveRequest) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    const student = studentById.get(req.studentId);
    const session = sessionById.get(req.sessionId);
    return (
      (student?.displayName.toLowerCase().includes(q) ?? false) ||
      (student?.identifier.toLowerCase().includes(q) ?? false) ||
      (session?.courseName?.toLowerCase().includes(q) ?? false) ||
      req.reason.toLowerCase().includes(q)
    );
  };

  const filteredPending = useMemo(
    () => (filterMode === 'done' ? [] : pendingRequests.filter(matchesSearch)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filterMode, pendingRequests, searchQuery, studentById, sessionById],
  );

  const filteredProcessed = useMemo(
    () => (filterMode === 'pending' ? [] : processedRequests.filter(matchesSearch)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filterMode, processedRequests, searchQuery, studentById, sessionById],
  );

  const spotlightRequest = useMemo(() => {
    const pool = filteredPending.length > 0 ? filteredPending : filteredProcessed;
    return pool.find((r) => r.id === focusedRequestId) ?? pool[0] ?? null;
  }, [filteredPending, filteredProcessed, focusedRequestId]);

  const runSentimentAnalysis = useCallback((id: string) => {
    setSentimentStates((current) => ({ ...current, [id]: 'analyzing' }));
    const finish = (state: 'saved' | 'failed') => {
      if (isMountedRef.current) {
        setSentimentStates((current) => ({ ...current, [id]: state }));
      }
    };
    void analyzeLeave(id).then(
      (analysis) => finish(analysis.status === 'completed' ? 'saved' : 'failed'),
      () => finish('failed'),
    );
  }, [analyzeLeave]);

  const remainingPending = filteredPending.filter((r) => r.id !== spotlightRequest?.id);

  const decide = (request: LeaveRequest, decision: 'approved' | 'rejected') => {
    const verb = decision === 'approved' ? 'menyetujui' : 'menolak';
    const trimmedNote = reviewNotes[request.id]?.trim() || undefined;
    confirmAction({
      title: 'Konfirmasi Keputusan',
      message: decision === 'approved'
        ? 'Persetujuan akan mencatat izin pada presensi sesi.'
        : `Anda akan ${verb} pengajuan izin ini.`,
      confirmText: decision === 'approved' ? 'Setujui' : 'Tolak',
      destructive: decision === 'rejected',
      onConfirm: () => {
        void (async () => {
          setSubmittingId(request.id);
          try {
            const session = sessionById.get(request.sessionId);
            await reviewLeave(request.id, decision, trimmedNote, {
              studentId: request.studentId,
              sessionId: request.sessionId,
              classId: request.classId,
              sessionTitle: session?.courseName ?? session?.title,
            });
            setReviewNotes((prev) => {
              if (!(request.id in prev)) return prev;
              const { [request.id]: _cleared, ...rest } = prev;
              return rest;
            });
          } catch (decisionError) {
            showAlert(
              'Keputusan gagal disimpan',
              decisionError instanceof Error ? decisionError.message : 'Silakan coba lagi.',
            );
          } finally {
            setSubmittingId(null);
          }
        })();
      },
    });
  };

  const primaryLab = classes[0]?.lab ?? 'Asisten Praktikum';
  const filterLabel =
    FILTER_OPTIONS.find((opt) => opt.value === filterMode)?.label ?? 'Semua';

  const renderSpotlightCard = (request: LeaveRequest) => {
    const session = sessionById.get(request.sessionId);
    const cls = classById.get(request.classId);
    const student = studentById.get(request.studentId);
    const attachment = resolveLeaveAttachment(request);
    const busy = submittingId === request.id;

    const studentHeading = student
      ? `${student.displayName} · ${student.identifier}`
      : request.studentName ?? session?.title ?? request.studentId;
    const courseSub = [
      session?.courseName ?? cls?.courseName ?? request.classId,
      session ? formatSessionTime(session.startsAt) : undefined,
    ]
      .filter(Boolean)
      .join(' · ');

    const sentimentState = sentimentStates[request.id];
    const analysis = request.aiAnalysis;
    const needsAnalysis = analysis?.status !== 'completed';
    const isAnalyzing = sentimentState === 'analyzing' && needsAnalysis;
    const canRetryAnalysis = request.status === 'pending' && needsAnalysis && !isAnalyzing;
    const sentimentLabel = isAnalyzing
      ? 'Menganalisis…'
      : analysis?.status === 'completed' && analysis.sentiment
        ? AI_SENTIMENT_LABELS[analysis.sentiment]
        : 'Tinjauan manual';

    return (
      <View
        style={[
          styles.spotlightCard,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <View style={styles.spotlightHeader}>
          <View style={styles.spotlightTitleGroup}>
            <Text style={[styles.spotlightTitle, { color: colors.textPrimary }]} numberOfLines={1}>
              {studentHeading}
            </Text>
            <Text style={[styles.spotlightMeta, { color: colors.textSecondary }]} numberOfLines={1}>
              {courseSub}
            </Text>
          </View>

          <View
            style={[
              styles.statusBadge,
              {
                backgroundColor:
                  request.status === 'approved'
                    ? colors.pacificSoft
                    : colors.rosySoft,
              },
            ]}
          >
            {request.status === 'pending' ? (
              <View style={[styles.statusDot, { backgroundColor: colors.rosy }]} />
            ) : null}
            <Text
              style={[
                styles.statusBadgeText,
                {
                  color:
                    request.status === 'approved'
                      ? colors.pacificDark
                      : colors.rosyDark,
                },
              ]}
            >
              {request.status === 'pending'
                ? 'Menunggu Konfirmasi'
                : request.status === 'approved'
                  ? 'Disetujui · Izin'
                  : 'Ditolak'}
            </Text>
          </View>
        </View>

        <View style={[styles.aiBanner, { backgroundColor: colors.pacificSoft }]}>
          <Text style={[styles.aiBannerLeft, { color: colors.pacificDark }]}>
            Analisis AI: {sentimentLabel}
          </Text>
          {isAnalyzing ? (
            <ActivityIndicator size="small" color={colors.pacificDark} />
          ) : canRetryAnalysis ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => runSentimentAnalysis(request.id)}
              style={({ pressed }) => [
                styles.aiRetryBtn,
                { borderColor: colors.pacificDark },
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.aiRetryText, { color: colors.pacificDark }]}>
                {sentimentState === 'failed' ? 'Coba lagi' : 'Analisis'}
              </Text>
            </Pressable>
          ) : null}
        </View>
        {analysis?.status === 'completed' ? (
          <View style={styles.spotlightTitleGroup}>
            <Text style={[styles.spotlightMeta, { color: colors.textPrimary }]}>
              {analysis.summary}
            </Text>
            <Text style={[styles.spotlightMeta, { color: colors.textSecondary }]}>
              {AI_RECOMMENDATION_LABELS[analysis.recommendation]} · Keyakinan {Math.round((analysis.confidenceScore ?? 0) * 100)}%
            </Text>
            <Text style={[styles.spotlightMeta, { color: colors.textSecondary }]}>
              Baca alasan dan lampiran sebelum mengambil keputusan.
            </Text>
          </View>
        ) : (
          <View style={styles.spotlightTitleGroup}>
            <Text style={[styles.spotlightMeta, { color: colors.textSecondary }]}>
              {analysis?.summary ?? 'Analisis AI belum tersedia. Tinjau alasan izin secara manual.'}
            </Text>
            {request.sentimentAnalysis?.label ? (
              <Text style={[styles.spotlightMeta, { color: colors.textSecondary }]}>
                Sentimen lokal (EDOM): {formatLeaveSentiment(request.sentimentAnalysis)}
              </Text>
            ) : null}
          </View>
        )}

        <View style={[styles.reasonBox, { backgroundColor: colors.background }]}>
          <Text style={[styles.reasonText, { color: colors.textPrimary }]}>
            &ldquo;{request.reason}&rdquo;
          </Text>
          {attachment ? (
            <LeaveAttachmentPreview attachment={attachment} />
          ) : null}
        </View>

        {request.status === 'pending' ? (
          <>
            <View style={styles.noteFieldGroup}>
              <Text style={[styles.noteFieldLabel, { color: colors.textSecondary }]}>
                Catatan Asisten (opsional)
              </Text>
              <TextInput
                value={reviewNotes[request.id] ?? ''}
                onChangeText={(value) =>
                  setReviewNotes((prev) => ({ ...prev, [request.id]: value }))
                }
                editable={!busy}
                multiline
                maxLength={300}
                placeholder="Tambahkan catatan keputusan untuk praktikan..."
                placeholderTextColor={colors.textSubtle}
                style={[
                  styles.noteInput,
                  {
                    backgroundColor: colors.background,
                    borderColor: colors.border,
                    color: colors.textPrimary,
                  },
                ]}
              />
            </View>
            <View style={styles.decisionRow}>
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() => decide(request, 'rejected')}
                style={({ pressed }) => [
                  styles.rejectBtn,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.rejectText, { color: colors.textPrimary }]}>Tolak</Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() => decide(request, 'approved')}
                style={({ pressed }) => [
                  styles.approveBtn,
                  { backgroundColor: colors.rosy },
                  pressed && styles.pressed,
                ]}
              >
                {busy ? (
                  <ActivityIndicator size="small" color="#FCFCFA" />
                ) : (
                  <Text style={styles.approveText}>Setujui</Text>
                )}
              </Pressable>
            </View>
          </>
        ) : request.reviewNote ? (
          <View
            style={[
              styles.reviewedNoteBox,
              { backgroundColor: colors.background, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.reviewedNoteLabel, { color: colors.textSubtle }]}>
              Catatan Asisten
            </Text>
            <Text style={[styles.reviewedNoteText, { color: colors.textPrimary }]}>
              {request.reviewNote}
            </Text>
          </View>
        ) : null}
      </View>
    );
  };

  if (user?.role !== 'assistant') {
    return null;
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: dockBottomPadding }]}
        showsVerticalScrollIndicator={false}
      >
        <AppHeader
          eyebrow={`Review Izin · ${primaryLab}`}
          title={`Hai, ${getFirstName(user?.displayName)}`}
          monoBadge={user?.identifier ?? 'AST-LAB'}
          statusBadge={`${pendingRequests.length} Menunggu`}
        />

        <View style={styles.bodyContainer}>
          <SearchFilterBar
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder="Cari nama atau NIM..."
            filterLabel={filterLabel}
            onPressFilter={() => setFilterSheetVisible(true)}
            isFilterActive={filterMode !== 'all'}
            onResetFilter={() => setFilterMode('all')}
          />

          {loading || loadingClasses ? (
            <CardListSkeleton count={3} showActions label="Memuat pengajuan izin" />
          ) : error ? (
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
                Izin belum dapat dimuat
              </Text>
              <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>{error}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={retry}
                style={({ pressed }) => [
                  styles.retryBtn,
                  { backgroundColor: colors.balticSoft },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.retryText, { color: colors.baltic }]}>Coba lagi</Text>
              </Pressable>
            </View>
          ) : !spotlightRequest ? (
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
                Tidak ada pengajuan izin
              </Text>
              <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
                Pengajuan izin dari praktikan di kelas Anda akan muncul secara real-time di sini.
              </Text>
            </View>
          ) : (
            <>
              {renderSpotlightCard(spotlightRequest)}

              {remainingPending.map((item) => {
                const student = studentById.get(item.studentId);
                const name = student?.displayName ?? item.studentId;
                const hasAttachment = Boolean(resolveLeaveAttachment(item));

                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    onPress={() => setFocusedRequestId(item.id)}
                    style={({ pressed }) => [
                      styles.queueRow,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.queueLeft}>
                      <Text style={[styles.queueTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                        {name}
                      </Text>
                      <Text style={[styles.spotlightMeta, { color: colors.textSecondary }]}>
                        {item.aiAnalysis?.sentiment ? AI_SENTIMENT_LABELS[item.aiAnalysis.sentiment] : 'Tinjauan manual'}
                        {hasAttachment ? ' · Lampiran' : ''}
                      </Text>
                      <View style={[styles.pendingPill, { backgroundColor: colors.rosySoft }]}>
                        <Text style={[styles.pendingPillText, { color: colors.rosyDark }]}>
                          Pending
                        </Text>
                      </View>
                    </View>
                    <ChevronRight size={17} color={colors.textSubtle} strokeWidth={2.2} />
                  </Pressable>
                );
              })}

              {(filterMode !== 'pending' || filteredProcessed.length > 0) ? (
                <AccordionGroup
                  title="Sudah Diproses"
                  badgeText={`${filteredProcessed.length} selesai`}
                  badgeTone="pacific"
                  expanded={doneExpanded || filterMode === 'done'}
                  onToggle={() => setDoneExpanded((v) => !v)}
                >
                  {filteredProcessed.length === 0 ? (
                    <Text style={[styles.emptyDone, { color: colors.textSecondary }]}>
                      {searchQuery.trim()
                        ? 'Tidak ada izin selesai yang cocok dengan pencarian.'
                        : 'Belum ada pengajuan izin yang diproses.'}
                    </Text>
                  ) : (
                    filteredProcessed.map((item) => {
                      const student = studentById.get(item.studentId);
                      const approved = item.status === 'approved';
                      return (
                        <View
                          key={item.id}
                          style={[styles.doneRow, { backgroundColor: colors.background }]}
                        >
                          <View style={styles.doneLeft}>
                            <Text style={[styles.doneName, { color: colors.textPrimary }]} numberOfLines={1}>
                              {student?.displayName ?? item.studentId}
                            </Text>
                            <Text style={[styles.doneSub, { color: colors.textSecondary }]} numberOfLines={1}>
                              {sessionById.get(item.sessionId)?.courseName ??
                                sessionById.get(item.sessionId)?.title ??
                                item.sessionId}
                              {student?.identifier ? ` · ${student.identifier}` : ''}
                            </Text>
                          </View>
                          <View
                            style={[
                              styles.donePill,
                              { backgroundColor: approved ? colors.pacificSoft : colors.rosySoft },
                            ]}
                          >
                            <Text
                              style={[
                                styles.donePillText,
                                { color: approved ? colors.pacificDark : colors.rosyDark },
                              ]}
                            >
                              {approved ? 'Disetujui' : 'Ditolak'}
                            </Text>
                          </View>
                        </View>
                      );
                    })
                  )}
                </AccordionGroup>
              ) : null}
            </>
          )}
        </View>
      </ScrollView>

      <PickerBottomSheet
        visible={filterSheetVisible}
        onClose={() => setFilterSheetVisible(false)}
        title="Filter Status Izin"
        searchable={false}
        options={FILTER_OPTIONS}
        selectedValue={filterMode}
        onSelect={(val) => setFilterMode(val as ReviewFilterMode)}
      />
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
  spotlightCard: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  spotlightHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  spotlightTitleGroup: {
    flex: 1,
    gap: 2,
  },
  spotlightTitle: {
    fontFamily: FontFamily.displayBold,
    fontSize: 15.5,
    fontVariant: ['tabular-nums'],
  },
  spotlightMeta: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 12,
  },
  statusBadge: {
    borderRadius: Radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    maxWidth: '44%',
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusBadgeText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 10.5,
  },
  aiBanner: {
    borderRadius: Radius.lg,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  aiBannerLeft: {
    fontFamily: FontFamily.sansBold,
    fontSize: 12.5,
    flexShrink: 1,
  },
  aiRetryBtn: {
    borderRadius: Radius.sm,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  aiRetryText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 11,
  },
  reasonBox: {
    borderRadius: Radius.lg,
    padding: 12,
    gap: 8,
  },
  reasonText: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 13,
    lineHeight: 19,
  },
  noteFieldGroup: {
    gap: 6,
  },
  noteFieldLabel: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 12,
  },
  noteInput: {
    minHeight: 72,
    borderRadius: Radius.md,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    textAlignVertical: 'top',
    fontFamily: FontFamily.sansRegular,
    fontSize: 13,
    lineHeight: 18,
  },
  reviewedNoteBox: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 3,
  },
  reviewedNoteLabel: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 11,
  },
  reviewedNoteText: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 12.5,
    lineHeight: 18,
  },
  decisionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  rejectBtn: {
    flex: 1,
    height: 44,
    borderRadius: Radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rejectText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 13.5,
  },
  approveBtn: {
    flex: 1,
    height: 44,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  approveText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 13.5,
    color: '#FCFCFA',
  },
  queueRow: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    paddingHorizontal: 15,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  queueLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  queueTitle: {
    fontFamily: FontFamily.displayBold,
    fontSize: 14,
    flexShrink: 1,
  },
  pendingPill: {
    borderRadius: Radius.sm,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  pendingPillText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 11,
  },
  doneRow: {
    borderRadius: Radius.lg,
    paddingHorizontal: 13,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  doneLeft: {
    flex: 1,
    gap: 2,
  },
  doneName: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 13,
  },
  doneSub: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 11.5,
  },
  donePill: {
    borderRadius: Radius.sm,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  donePillText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 11,
  },
  emptyDone: {
    fontFamily: FontFamily.sansRegular,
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
  retryBtn: {
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginTop: 4,
  },
  retryText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 12.5,
  },
  pressed: {
    opacity: 0.78,
  },
});
