import { router, useFocusEffect } from 'expo-router';
import { useIsFocused } from 'expo-router/react-navigation';
import { ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, Image, Platform, StyleSheet, View } from 'react-native';
import { addDays, daysBetween, formatDayMonth, formatWeekdayDayMonth, isSameDay, isToday, isTomorrow, startOfDay, startOfWeek, weekdayName, WeekHeading } from '../../core/time';
import { WeekdayIndex } from '../../core/misc';
import { TimetableEvent } from '../../core/timetableEvent';
import { uuid } from '../../core/uuid';
import { listenForMacAlertTaps } from '../../data/macShell';
import { DeadlinesWidget } from './DeadlinesWidget';
import { useWeekFirst, useWeekSidebar } from '../../ui/floatingBar';
import { listenForAlertTaps } from '../../data/notifications';
import { useAppEvent, useModel, useNow } from '../../state/hooks';
import { useRoot, useWeekModel } from '../../state/root';
import { StatusMessage } from '../../ui/accessibility';
import { ActionSheet, EmptyState, IconButton, Label, PillButton, PrimaryButton, ScreenHeader, Txt } from '../../ui/components';
import { errorMessage } from '../../data/rest';
import { useReadRetry } from '../../ui/useReadRetry';
import { LoadingScreen } from '../../ui/LoadingScreen';
import { Space, useTheme } from '../../ui/theme';
import { useTutorial } from '../tutorial/Tutorial';
import { DayPage } from './DayPage';
import { AddClassCard, EditKind, EditSheets, EditStep } from './editing';
import { ContributionCard } from './ContributionCard';
import { SubgroupCard } from './SubgroupCard';
import { Pager, PagerControl } from './Pager';
import { WeekGridView } from './WeekGrid';

/**
 * The timetable: the day or the week, each its own tab, both drawn on the same grid. Both are
 * this screen; `owner` marks the one the app opens on, which alone listens for what happens to
 * the timetable (alerts tapped, changes arriving) so nothing is handled twice.
 */
export function TimetableScreen({ mode, owner = false }: { mode: 'day' | 'week'; owner?: boolean }) {
  const theme = useTheme();
  const focused = useIsFocused();
  const { subgroupQuestion, shell } = useRoot();
  const sidebar = useWeekSidebar() && mode === 'week';
  const model = useModel(useWeekModel());
  const now = useNow();
  // Said relative to today, so it moves on by itself when Monday comes.
  const shownWeek = model.weeks[model.weekIndex];
  const heading = shownWeek ? WeekHeading.of(shownWeek.firstDay, shownWeek.label, now) : null;
  const showsCalendar = mode === 'week';
  const desktopWeek = useWeekFirst() && showsCalendar;
  const pager = useRef<PagerControl>(null);
  const screen = useRef<View>(null);
  const classTrigger = useRef<string | null>(null);
  const focusDay = useRef(false);
  const pageIndex = showsCalendar ? model.weekIndex : WeekdayIndex.flat(model.weekIndex, model.dayIndex);
  const pageCount = showsCalendar ? model.weeks.length : model.weeks.length * WeekdayIndex.daysPerWeek;

  useFocusEffect(useCallback(() => {
    const id = classTrigger.current;
    if (id === null) return;
    const deadline = Date.now() + 500;
    let frame: number;
    const restore = () => {
      const element = screen.current as unknown as HTMLElement | null;
      if (element?.contains(document.activeElement)) {
        classTrigger.current = null;
        return;
      }
      const trigger = element?.querySelector<HTMLElement>(`[data-class-id="${CSS.escape(id)}"]:not([inert] *)`);
      // The tab can restore before the pager has measured and drawn its class buttons.
      if (!trigger && Date.now() < deadline) {
        frame = requestAnimationFrame(restore);
        return;
      }
      classTrigger.current = null;
      (trigger ?? element?.querySelector<HTMLElement>('[data-screen-heading]'))?.focus({ preventScroll: true });
    };
    frame = requestAnimationFrame(restore);
    return () => cancelAnimationFrame(frame);
  }, []));

  // A date tab belongs to the pager's old page. Transfer its focus to the selected tab
  // in the new page, even if both pages are kept mounted for the animation.
  useLayoutEffect(() => {
    if (!focusDay.current) return;
    focusDay.current = false;
    (screen.current as unknown as HTMLElement | null)
      ?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]:not([inert] *)')?.focus({ preventScroll: true });
  }, [pageIndex]);
  /** Edit timetable: the course's other classes show as ghosts, and a tap adds or removes. */
  const [editing, setEditing] = useState(false);
  const [editStep, setEditStep] = useState<EditStep | null>(null);
  const [addingClass, setAddingClass] = useState(false);
  /** Said when sharing a class, or taking one down, didn't reach the server. */
  const [notice, setNotice] = useState<{ title: string; message: string } | null>(null);
  const tutorial = useTutorial();

  useEffect(() => {
    void model.start();
  }, [model]);

  // The tutorial waits for a week to point at.
  const hasWeek = !model.isLoading && model.weeks.length > 0;
  useEffect(() => {
    if (hasWeek) tutorial?.markReady();
  }, [hasWeek, tutorial]);

  // Coming back to the app is a fresh look at the timetable, so start again from today (or
  // tomorrow evening) — but only after a real trip to the background, not Control Centre.
  const lastAppState = useRef(AppState.currentState);
  useEffect(() => {
    if (!owner) return;
    const sub = AppState.addEventListener('change', (next) => {
      if (lastAppState.current === 'background' && next === 'active') model.resetToDefaultDay();
      // Alerts that have fired make room for later ones under iOS's limit.
      if (next === 'active') {
        model.scheduleAlerts();
        void model.reopen();
      }
      lastAppState.current = next;
    });
    return () => sub.remove();
  }, [model, owner]);

  // A tapped class alert opens that class, as a Calendar alert opens its event.
  useEffect(() => (owner ? listenForAlertTaps((id) => router.push({ pathname: '/class/[id]', params: { id } })) : undefined), [owner]);
  useEffect(() => (owner ? listenForMacAlertTaps((id) => router.push({ pathname: '/class/[id]', params: { id } })) : undefined), [owner]);

  useAppEvent('moduleSplitsChanged', () => owner && model.reloadSplits());
  useAppEvent('moduleTitlesChanged', () => owner && model.reloadTitles());
  useAppEvent('moduleAbbreviationsChanged', () => owner && model.reloadAbbreviations());
  useAppEvent('labRotationChanged', () => owner && void model.reloadAll());

  const open = (event: TimetableEvent) => {
    if (Platform.OS === 'web') classTrigger.current = event.id;
    router.push({ pathname: '/class/[id]', params: { id: event.id } });
  };
  // One of theirs can also be swapped for another session of its module — a cancelled one, most often.
  const askToEdit = (event: TimetableEvent, kind: EditKind) => setEditStep({
    step: 'choose',
    edit: { event, kind },
    cancelled: kind === 'remove' && model.status(event).isFlagged,
    replacements: kind === 'remove' ? model.replacementsFor(event) : [],
    sharedByMe: kind === 'remove' && model.sharedByMe(event),
  });

  const { retry, busy, countdown } = useReadRetry(
    !!model.errorText && !model.isLoading && model.events.length === 0,
    useCallback(() => model.start(), [model]),
  );

  let body: ReactNode;
  if (model.errorText && model.events.length === 0) {
    body = (
      <EmptyState
        icon="offline"
        title="Couldn't load this week"
        message={model.errorText + countdown}
        action={<PrimaryButton title={busy ? "Retrying…" : "Try again"} disabled={busy || model.isLoading} onPress={retry} />}
      />
    );
  } else if (showsCalendar) {
    // Same pager as the day view — weeks instead of days, stopping at the ends of the year.
    body = (
      <Pager
        count={Math.max(model.weeks.length, 1)}
        index={model.weekIndex}
        onIndexChange={(i) => model.setWeekIndex(i)}
        controlRef={pager}
        locked={tutorial ? !tutorial.swipeAllowed : false}
        onDragChange={tutorial?.setDragging}
        renderPage={(i) => (
          <WeekGridView
            eventsByDay={model.eventsByDayForWeekIndex(i)}
            ghostsByDay={editing ? model.ghostsByDayForWeekIndex(i) : []}
            editing={editing}
            isLoaded={model.isLoadedWeekIndex(i)}
            weekStart={model.weeks[i]?.firstDay ?? null}
            clashingIDs={model.clashingIDs}
            highlight={(e) => model.highlight(e)}
            dueAt={(e) => model.dueAt(e)}
            onSelect={open}
            onEdit={askToEdit}
            now={now}
          />
        )}
      />
    );
  } else {
    body = (
      // Every weekday of the year in one run, so Friday swipes on to the next week's Monday.
      <Pager
        count={Math.max(model.weeks.length * WeekdayIndex.daysPerWeek, 1)}
        index={WeekdayIndex.flat(model.weekIndex, model.dayIndex)}
        controlRef={pager}
        swipe="easy"
        locked={tutorial ? !tutorial.swipeAllowed : false}
        onDragChange={tutorial?.setDragging}
        onIndexChange={(i) => {
          const { week, day } = WeekdayIndex.split(i);
          model.setDay(week, day);
          if (i > pageIndex) tutorial?.signal('daySwiped');
        }}
        renderPage={(i) => {
          const { week, day: offset } = WeekdayIndex.split(i);
          const firstDay = model.weeks[week]?.firstDay;
          const day = firstDay ? addDays(startOfDay(firstDay), offset) : null;
          return (
            <DayPage
              day={day}
              events={day ? model.eventsByDayForWeekIndex(week).find((d) => isSameDay(d.day, day))?.events ?? [] : []}
              ghosts={day && editing ? model.ghostsByDayForWeekIndex(week).find((d) => isSameDay(d.day, day))?.events ?? [] : []}
              editing={editing}
              now={now}
              clashingIDs={model.clashingIDs}
              highlight={(e) => model.highlight(e)}
              dueAt={(e) => model.dueAt(e)}
              isLoading={model.isLoading}
              onSelect={open}
              onEdit={askToEdit}
              onPick={(picked) => {
                const offset = firstDay ? daysBetween(startOfDay(firstDay), startOfDay(picked)) : 0;
                const destination = WeekdayIndex.flat(week, offset);
                if (offset < 0 || offset >= WeekdayIndex.daysPerWeek || destination === pageIndex) return;
                if (Platform.OS === 'web') {
                  const element = screen.current as unknown as HTMLElement | null;
                  focusDay.current = !!element?.contains(document.activeElement) &&
                    document.activeElement?.getAttribute('role') === 'tab';
                }
                model.setDay(week, offset);
                if (destination > pageIndex) tutorial?.signal('daySwiped');
              }}
            />
          );
        }}
      />
    );
  }

  // The Day tab is titled by its day; the Week tab by its week ("This week", "Next week").
  const shownDay = shownWeek ? addDays(startOfDay(shownWeek.firstDay), model.dayIndex) : null;
  const dayLine = shownDay ? (isToday(shownDay, now) ? 'Today' : isTomorrow(shownDay, now) ? 'Tomorrow' : formatDayMonth(shownDay)) : '';
  // With the arrows, the week's number sits between them, so the middle doesn't say it again:
  // "This week" alone, or the month for a week further off (whose heading would be its number).
  const numbered = desktopWeek && !!shownWeek && heading?.title === `Week ${shownWeek.label}`;
  const weekTitle = desktopWeek ? (numbered ? heading?.detail : heading?.title) ?? '' : heading?.title ?? '';
  const weekDetail = desktopWeek ? '' : heading?.detail ?? '';
  const title = editing ? 'Edit timetable' : showsCalendar ? weekTitle : shownDay ? weekdayName(shownDay) : '';
  const detail = editing
    ? (showsCalendar ? weekTitle : shownDay ? `${weekdayName(shownDay)} ${formatDayMonth(shownDay)}` : '') ?? ''
    : showsCalendar ? weekDetail : [dayLine, heading?.detail].filter(Boolean).join(' · ');

  const period = showsCalendar ? 'week' : 'day';
  const weekStart = shownWeek ? startOfWeek(shownWeek.firstDay) : null;
  const weekEnd = weekStart ? addDays(weekStart, 4) : null;
  const dateStatus = showsCalendar && weekStart && weekEnd && heading
    ? `${heading.title}, ${formatDayMonth(weekStart)}${weekStart.getFullYear() !== weekEnd.getFullYear() ? ` ${weekStart.getFullYear()}` : ''} to ${formatDayMonth(weekEnd)} ${weekEnd.getFullYear()}`
    : shownDay ? formatWeekdayDayMonth(shownDay) : '';

  return (
    <View ref={screen} collapsable={false} style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <StatusMessage message={focused ? dateStatus : ""} />
      <ScreenHeader
        title={sidebar && shownWeek ? `Week ${shownWeek.label}` : title}
        subtitle={sidebar && shownWeek ? formatDayMonth(shownWeek.firstDay) :
          <View style={styles.subtitle}>
            {detail ? <Txt type="footnote" color={theme.inkSecondary} numberOfLines={1}>{detail}</Txt> : null}
            {model.campusName && !editing ? <Label icon="place" text={model.campusName} type="footnote" color={theme.inkSecondary} /> : null}
          </View>
        }
        left={sidebar && shownWeek ? (
          <>
            <Image source={require('../../../assets/splash-icon.png')} style={{ width: 64, height: 40 }} resizeMode="contain" />
            <View style={{ flex: 1, paddingHorizontal: Space.s }}>
              <Txt type="headline" numberOfLines={1}>{editing ? 'Edit timetable' : shell?.programme.name}</Txt>
              {model.campusName ? <Txt type="caption" numberOfLines={1} color={theme.inkSecondary}>{model.campusName}</Txt> : null}
            </View>
            <IconButton icon="back" label="Previous week" disabled={pageIndex === 0} onPress={() => pager.current?.turn(-1)} />
          </>
        ) : shownWeek ? (
          <>
            <IconButton icon="back" label={`Previous ${period}`} disabled={pageIndex === 0} onPress={() => pager.current?.turn(-1)} />
            {/* Which week the arrows are on, so turning them reads as counting through the term. */}
            {desktopWeek ? (
              <Txt type="subheadline" style={styles.weekNumber} numberOfLines={1}>Week {shownWeek.label}</Txt>
            ) : null}
            <IconButton icon="forward" label={`Next ${period}`} disabled={pageIndex >= pageCount - 1} onPress={() => pager.current?.turn(1)} />
          </>
        ) : undefined}
        right={
          // Editing lives here and only here: on the day and the week, the two places a class can be added or dropped.
          <>
            {sidebar && shownWeek ? (
              <>
                <IconButton icon="forward" label="Next week" disabled={pageIndex >= pageCount - 1} onPress={() => pager.current?.turn(1)} />
                <View style={styles.fill} />
              </>
            ) : null}
            {desktopWeek && !editing ? <PillButton title="Today" onPress={() => model.showCurrentWeek()} /> : null}
            {editing ? <PillButton title="Add class" icon="add" onPress={() => setAddingClass(true)} /> : null}
            {editing
              ? <PillButton title="Done" filled onPress={() => setEditing(false)} />
              : <PillButton title="Edit" icon="edit" label="Edit timetable" onPress={() => setEditing(true)} />}
          </>
        }
      />

      {model.lastSynced || model.stale ? (
        <Txt type="caption" color={model.stale ? theme.destructive : theme.inkSecondary} style={{ textAlign: 'center' }} accessibilityLiveRegion="polite">
          {model.stale ? 'May be out of date. ' : ''}
          {model.lastSynced ? `Last synced ${model.lastSynced.toLocaleString('en-IE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}
        </Txt>
      ) : null}
      <View style={[styles.fill, { flexDirection: 'row' }]}>
        {sidebar ? (
          <View style={{ width: '26%', minWidth: 260, maxWidth: 340 }}>
            <DeadlinesWidget onSelect={open} />
          </View>
        ) : null}
        <View style={styles.fill}>{body}</View>
        {model.waitingForFirstWeek ? (
          <LoadingScreen caption="Loading your timetable…" slowCaption="Still waiting on DCU's timetable server…" />
        ) : null}
      </View>

      {/* The subgroup question first: it changes the timetable itself, so it waits on nothing else. */}
      {owner ? <SubgroupCard ready={hasWeek && !editing} /> : null}
      {owner ? <ContributionCard ready={hasWeek && !editing && !subgroupQuestion} /> : null}
      <EditSheets
        step={editStep}
        onStep={setEditStep}
        actions={{
          edit: ({ event, kind }, repeat) => model.edit(kind, repeat, event),
          replace: (cancelled, replacement, repeat) => model.replace(cancelled, replacement, repeat),
          addOwnClass: (draft, repeat, shared) => {
            if (!shared) {
              model.addCustomClass({ ...draft, id: uuid(), repeat });
              return;
            }
            // Kept for them alone if it can't be shared, rather than lost.
            model.shareClass(draft, repeat).catch((error: unknown) => {
              model.addCustomClass({ ...draft, id: uuid(), repeat });
              setNotice({
                title: "Couldn't share it",
                message: `${errorMessage(error, 'The server did not answer.')} It's on your timetable only.`,
              });
            });
          },
          withdrawShared: (event) => {
            model.withdrawShared(event).catch((error: unknown) => setNotice({
              title: "Couldn't remove it",
              message: `${errorMessage(error, 'The server did not answer.')} It's still on everyone's timetable.`,
            }));
          },
        }}
      />
      <AddClassCard
        visible={addingClass}
        modules={addingClass ? model.moduleChoices() : []}
        shareCourse={model.shareCourse}
        weekStart={shownWeek?.firstDay ?? null}
        onSetOwn={(draft, shared) => setEditStep({ step: 'ownRepeat', draft, shared })}
        onClose={() => setAddingClass(false)}
      />
      <ActionSheet
        visible={notice !== null}
        title={notice?.title}
        message={notice?.message}
        actions={[{ label: 'OK', onPress: () => {} }]}
        onClose={() => setNotice(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  subtitle: { flexDirection: 'row', alignItems: 'center', gap: Space.xs },
  weekNumber: { fontWeight: '600', fontVariant: ['tabular-nums'], minWidth: 64, textAlign: 'center' },
});
