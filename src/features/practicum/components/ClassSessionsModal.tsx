import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CalendarClock, ChevronRight, Plus } from 'lucide-react-native';

import { FlyAwayBottomSheet } from '@/components/ui/fly-away-bottom-sheet';
import { Colors, FontFamily, Radius } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';

import { formatSessionDate, formatSessionTime } from '../port';
import type { PracticumClass, PracticumSession } from '../types';

interface ClassSessionsModalProps {
  visible: boolean;
  practicumClass: PracticumClass | null;
  sessions: PracticumSession[];
  onClose: () => void;
  onAddSession: (cls: PracticumClass) => void;
  onRescheduleSession: (session: PracticumSession) => void;
  onOpenSessionDetail: (session: PracticumSession) => void;
}

export function ClassSessionsModal({
  visible,
  practicumClass,
  sessions,
  onClose,
  onAddSession,
  onRescheduleSession,
  onOpenSessionDetail,
}: ClassSessionsModalProps) {
  const colors = useColorScheme() === 'dark' ? Colors.dark : Colors.light;

  const sortedSessions = useMemo(
    () =>
      [...sessions].sort((left, right) => {
        const leftMs = Date.parse(left.startsAt);
        const rightMs = Date.parse(right.startsAt);
        if (Number.isFinite(leftMs) && Number.isFinite(rightMs)) {
          return leftMs - rightMs;
        }
        return left.startsAt.localeCompare(right.startsAt);
      }),
    [sessions],
  );

  if (!practicumClass) return null;

  return (
    <FlyAwayBottomSheet
      visible={visible}
      onClose={onClose}
      title="Kelola Sesi Kelas"
      subtitle={`${practicumClass.courseName} · ${practicumClass.className}`}
      maxHeight="86%"
    >
      <View style={styles.container}>
        <View style={styles.topRow}>
          <Text style={[styles.countText, { color: colors.textSecondary }]}>
            {sortedSessions.length} sesi terdaftar
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => onAddSession(practicumClass)}
            style={({ pressed }) => [
              styles.addBtn,
              { backgroundColor: colors.rosy },
              pressed && styles.pressed,
            ]}
          >
            <Plus size={14} color="#FCFCFA" strokeWidth={2.4} />
            <Text style={styles.addBtnText}>Tambah Sesi</Text>
          </Pressable>
        </View>

        <ScrollView
          style={styles.listScroll}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
        >
          {sortedSessions.length === 0 ? (
            <View
              style={[
                styles.emptyCard,
                { backgroundColor: colors.background, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
                Belum ada sesi praktikum
              </Text>
              <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
                Tekan &quot;+ Tambah Sesi&quot; untuk menjadwalkan sesi pertama di kelas ini.
              </Text>
            </View>
          ) : (
            sortedSessions.map((session) => {
              const isOpen = session.status === 'open';
              const isScheduled = session.status === 'scheduled';
              const statusBg = isOpen
                ? colors.rosySoft
                : isScheduled
                  ? colors.pacificSoft
                  : colors.background;
              const statusColor = isOpen
                ? colors.rosyDark
                : isScheduled
                  ? colors.pacificDark
                  : colors.textSecondary;
              const statusLabel = isOpen
                ? 'Berlangsung'
                : isScheduled
                  ? 'Terjadwal'
                  : 'Selesai';

              return (
                <View
                  key={session.id}
                  style={[
                    styles.sessionCard,
                    { backgroundColor: colors.background, borderColor: colors.border },
                  ]}
                >
                  <View style={styles.sessionTopRow}>
                    <View style={[styles.statusBadge, { backgroundColor: statusBg }]}>
                      <Text style={[styles.statusText, { color: statusColor }]}>
                        {statusLabel}
                      </Text>
                    </View>
                    <Text style={[styles.timeText, { color: colors.textSecondary }]}>
                      {formatSessionDate(session.date, session.startsAt)} ·{' '}
                      {formatSessionTime(session.startsAt)}–{formatSessionTime(session.endsAt)}
                    </Text>
                  </View>

                  <Text style={[styles.sessionTitle, { color: colors.textPrimary }]}>
                    {session.title}
                  </Text>
                  <Text style={[styles.sessionMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                    {session.location}
                  </Text>

                  <View style={styles.sessionActions}>
                    {isScheduled ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => onRescheduleSession(session)}
                        style={({ pressed }) => [
                          styles.rescheduleBtn,
                          { backgroundColor: colors.balticSoft, borderColor: colors.border },
                          pressed && styles.pressed,
                        ]}
                      >
                        <CalendarClock size={14} color={colors.baltic} strokeWidth={2.1} />
                        <Text style={[styles.rescheduleBtnText, { color: colors.baltic }]}>
                          Reschedule
                        </Text>
                      </Pressable>
                    ) : null}

                    <Pressable
                      accessibilityRole="button"
                      onPress={() => onOpenSessionDetail(session)}
                      style={({ pressed }) => [
                        styles.detailBtn,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text style={[styles.detailBtnText, { color: colors.textPrimary }]}>
                        Detail
                      </Text>
                      <ChevronRight size={14} color={colors.textSubtle} strokeWidth={2} />
                    </Pressable>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      </View>
    </FlyAwayBottomSheet>
  );
}

const styles = StyleSheet.create({
  container: {
    flexShrink: 1,
    gap: 12,
    paddingBottom: 6,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  countText: {
    fontFamily: FontFamily.sansMedium,
    fontSize: 13,
  },
  addBtn: {
    height: 36,
    borderRadius: Radius.sm,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  addBtnText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 12.5,
    color: '#FCFCFA',
  },
  listScroll: {
    flexShrink: 1,
  },
  listContent: {
    gap: 10,
    paddingBottom: 8,
  },
  emptyCard: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: 20,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    fontFamily: FontFamily.displayBold,
    fontSize: 15,
    textAlign: 'center',
  },
  emptyBody: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 12.5,
    textAlign: 'center',
    lineHeight: 18,
  },
  sessionCard: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
  sessionTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  statusBadge: {
    borderRadius: Radius.sm,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  statusText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 11,
  },
  timeText: {
    fontFamily: FontFamily.monoMedium,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  sessionTitle: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 14,
    lineHeight: 19,
  },
  sessionMeta: {
    fontFamily: FontFamily.sansRegular,
    fontSize: 12,
  },
  sessionActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  rescheduleBtn: {
    flex: 1,
    minHeight: 36,
    borderRadius: Radius.md,
    borderWidth: 1,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  rescheduleBtnText: {
    fontFamily: FontFamily.sansBold,
    fontSize: 12,
  },
  detailBtn: {
    minHeight: 36,
    borderRadius: Radius.md,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  detailBtnText: {
    fontFamily: FontFamily.sansSemiBold,
    fontSize: 12,
  },
  pressed: {
    opacity: 0.78,
  },
});
