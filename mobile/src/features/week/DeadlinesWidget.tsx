import { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { displayTitle } from '../../core/deadline';
import {
  addDays, formatTime, formatWeekdayDayMonthTime,
  isToday, isTomorrow, startOfDay, startOfWeek,
} from '../../core/time';
import { PrefKey } from '../../data/storage';
import { useModel, useNow, usePrefJSON } from '../../state/hooks';
import { useWeekModel } from '../../state/root';
import { Txt } from '../../ui/components';
import { deadlineTint } from '../../ui/meaning';
import { Radius, Space, useTheme } from '../../ui/theme';
import { buildJournalEntries, JournalDeadlineEntry, StoredJournalItem } from '../journal/journalData';

/** Deadlines for the selected week, displayed inline as a content-sized list. */
export function DeadlinesWidget() {
  const theme = useTheme();
  const now = useNow();
  const week = useModel(useWeekModel());
  const [storedItems] = usePrefJSON<StoredJournalItem[]>(PrefKey.journalEntries, []);

  const allEntries = useMemo(
    () => buildJournalEntries(week.deadlines, storedItems),
    [week.deadlines, storedItems],
  );

  const todayEntries = useMemo(
    () => allEntries.filter((e) => isToday(e.deadline.due, now)),
    [allEntries, now],
  );

  const tomorrowEntries = useMemo(
    () => allEntries.filter((e) => isTomorrow(e.deadline.due, now)),
    [allEntries, now],
  );

  const weekWindow = useMemo(() => {
    const start = startOfDay(week.weekStart ?? startOfWeek(now));
    const end = addDays(start, 7);
    return { start, end };
  }, [week.weekStart, now]);

  const thisWeekEntries = useMemo(
    () =>
      allEntries.filter((e) => {
        const t = e.deadline.due.getTime();
        return t >= weekWindow.start.getTime() && t < weekWindow.end.getTime() && !isToday(e.deadline.due, now) && !isTomorrow(e.deadline.due, now);
      }),
    [allEntries, weekWindow, now],
  );

  const moduleNameOf = (key: string) => (key === 'Personal' ? 'Personal' : week.moduleName(key));

  return (
    <ScrollView
      style={styles.railScroll}
      contentContainerStyle={styles.railContent}
      showsVerticalScrollIndicator={false}
    >
      {/* CARD 1: Deadlines (Today, Tomorrow, This Week) */}
      <View style={styles.group}>
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.separator }]}>
          {/* Section 1: Today */}
          <View style={[styles.sectionBox, { borderBottomColor: theme.separator }]}>
            <View style={styles.sectionHeaderRow}>
              <Txt type="subheadline" style={styles.semibold}>Today</Txt>
              <Txt type="caption" color={todayEntries.length > 0 ? theme.tint.due : theme.inkSecondary} style={styles.semibold}>
                {todayEntries.length === 0 ? 'None' : String(todayEntries.length)}
              </Txt>
            </View>
            {todayEntries.length > 0 ? (
              <View style={styles.compactList}>
                {todayEntries.map((entry) => (
                  <CompactDeadlineItem
                    key={entry.deadline.id}
                    entry={entry}
                    moduleName={moduleNameOf(entry.deadline.moduleKey)}
                    timeText={formatTime(entry.deadline.due)}
                  />
                ))}
              </View>
            ) : null}
          </View>

          {/* Section 2: Tomorrow */}
          <View style={[styles.sectionBox, { borderBottomColor: theme.separator }]}>
            <View style={styles.sectionHeaderRow}>
              <Txt type="subheadline" style={styles.semibold}>Tomorrow</Txt>
              <Txt type="caption" color={tomorrowEntries.length > 0 ? theme.accent : theme.inkSecondary} style={styles.semibold}>
                {tomorrowEntries.length === 0 ? 'None' : String(tomorrowEntries.length)}
              </Txt>
            </View>
            {tomorrowEntries.length > 0 ? (
              <View style={styles.compactList}>
                {tomorrowEntries.map((entry) => (
                  <CompactDeadlineItem
                    key={entry.deadline.id}
                    entry={entry}
                    moduleName={moduleNameOf(entry.deadline.moduleKey)}
                    timeText={formatTime(entry.deadline.due)}
                  />
                ))}
              </View>
            ) : null}
          </View>

          <View style={[styles.sectionBox, styles.thisWeekBox]}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.thisWeekTitleRow}>
                <Txt type="subheadline" style={styles.semibold}>This Week</Txt>
                {week.weekLabel ? (
                  <Txt type="caption" color={theme.inkSecondary}>({week.weekLabel})</Txt>
                ) : null}
              </View>
              <View style={styles.thisWeekRight}>
                <Txt type="caption" color={thisWeekEntries.length > 0 ? theme.accent : theme.inkSecondary} style={styles.semibold}>
                  {thisWeekEntries.length === 0 ? 'None' : String(thisWeekEntries.length)}
                </Txt>
              </View>
            </View>
            <View style={styles.compactList}>
              {thisWeekEntries.map((entry) => (
                <CompactDeadlineItem key={entry.deadline.id} entry={entry} moduleName={moduleNameOf(entry.deadline.moduleKey)} timeText={formatTime(entry.deadline.due)} dateText={formatWeekdayDayMonthTime(entry.deadline.due)} />
              ))}
            </View>
          </View>
        </View>
      </View>

    </ScrollView>
  );
}

function CompactDeadlineItem({
  entry,
  moduleName,
  timeText,
  dateText,
}: {
  entry: JournalDeadlineEntry;
  moduleName: string;
  timeText: string;
  dateText?: string;
}) {
  const theme = useTheme();
  const tint = deadlineTint(entry.deadline.kind, theme);
  return (
    <View style={[styles.compactItem, { backgroundColor: theme.canvas, borderColor: theme.separator }]}>
      <View style={[styles.compactAccentBar, { backgroundColor: tint }]} />
      <View style={styles.compactBody}>
        <View style={styles.compactTopRow}>
          <Txt type="footnote" style={[styles.semibold, styles.compactTitle]} numberOfLines={2}>
            {displayTitle(entry.deadline)}
          </Txt>
          <Txt type="caption2" color={theme.inkSecondary} style={styles.tabular}>
            {timeText}
          </Txt>
        </View>
        <Txt type="caption2" color={theme.inkSecondary} numberOfLines={2}>
          {moduleName} · {entry.typeLabel}
        </Txt>
        {dateText ? <Txt type="caption2" color={theme.inkSecondary}>{dateText}</Txt> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  railScroll: { flex: 1 },
  railContent: {
    paddingHorizontal: Space.l,
    paddingBottom: Space.l,
    paddingTop: Space.l,
    gap: Space.xl,
  },
  group: {
    gap: Space.xs,
    flexShrink: 0,
  },
  card: {
    flexShrink: 0,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.card,
    overflow: 'hidden',
  },
  sectionBox: {
    paddingHorizontal: Space.m,
    paddingVertical: Space.m,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Space.xs,
  },
  thisWeekBox: {
    borderBottomWidth: 0,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 24,
  },
  thisWeekTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  thisWeekRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  compactList: {
    gap: Space.xs,
    marginTop: 2,
  },
  compactItem: {
    flexDirection: 'row',
    borderRadius: Radius.control,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  compactAccentBar: {
    width: 3,
  },
  compactBody: {
    flex: 1,
    paddingHorizontal: Space.s,
    paddingVertical: 5,
    gap: 2,
  },
  compactTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.xs,
  },
  compactTitle: {
    flex: 1,
  },
  semibold: { fontWeight: '600' },
  tabular: { fontVariant: ['tabular-nums'] },
});
