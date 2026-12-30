import { CancellationRules, CancellationTally, makeReport } from '../src/core/cancellation';
import { makeChange , TimetableAudience } from '../src/core/profile';
import { TeachingWeek, TimetableCategory, TimetableEvent, WeekCalendar } from '../src/core/timetableEvent';
import { TimetableSource } from '../src/data/dcuApi';
import { createServices } from '../src/data/services';
import { MemoryKV } from '../src/data/storage';
import { WeekModel } from '../src/features/week/WeekModel';
import { at, event } from './helpers';

/** Weeks 1–3 of September 2026: Mondays the 14th, 21st and 28th. */
const weeks: TeachingWeek[] = [
  { number: 1, label: '1', firstDay: at(2026, 9, 14) },
  { number: 2, label: '2', firstDay: at(2026, 9, 21) },
  { number: 3, label: '3', firstDay: at(2026, 9, 28) },
];

class FakeSource implements TimetableSource {
  calls: number[] = [];
  constructor(private readonly all: TimetableEvent[]) {}
  async searchProgrammes() { return []; }
  async weekCalendar() { return new WeekCalendar(weeks, []); }
  async events(_c: TimetableCategory, requested: TeachingWeek[]) {
    this.calls.push(...requested.map((w) => w.number));
    return this.all.filter((e) => requested.some((w) => e.start >= w.firstDay && e.start.getTime() < w.firstDay.getTime() + 7 * 864e5));
  }
}

const programme: TimetableCategory = { identity: 'p', name: 'ECE1 (Electronic Eng)', categoryTypeIdentity: 't' };

async function setup(events: TimetableEvent[], audience: TimetableAudience | null = null) {
  const services = await createServices({ kv: new MemoryKV(), secrets: { get: async () => null, set: async () => {}, remove: async () => {} }, env: {} });
  const source = new FakeSource(events);
  return { services, source, model: (s = services) => new WeekModel(s, programme, source, audience) };
}

async function settle() {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
}

afterEach(() => jest.useRealTimers());

describe('Week model', () => {
  const lectureWed = event('EEG1001[1]OC/L1/01', at(2026, 9, 23, 9), at(2026, 9, 23, 11), { id: 'lec' });
  const labA = event('EEG1001[1]OC/P1/01', at(2026, 9, 23, 10), at(2026, 9, 23, 12), { id: 'labA' });
  const labB = event('EEG1001[1]OC/P2/01', at(2026, 9, 24, 14), at(2026, 9, 24, 17), { id: 'labB' });
  const nextWeek = event('EEG1004[1]OC/L1/01', at(2026, 9, 28, 9), at(2026, 9, 28, 10), { id: 'next' });

  test('opens on the current week, loads it and its neighbours, and finds clashes', async () => {
    jest.useFakeTimers({ now: at(2026, 9, 23, 8), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
    const { source, model } = await setup([lectureWed, labA, labB, nextWeek]);
    const m = model();
    await m.start();
    await settle();
    expect(m.weekLabel).toBe('Week 2');
    expect(m.events.map((e) => e.id)).toEqual(['lec', 'labA', 'labB']);
    expect(m.clashingIDs).toEqual(new Set(['lec', 'labA']));
    expect(source.calls.sort()).toEqual([1, 2, 3]);
    // Wednesday, during the day.
    expect(m.dayIndex).toBe(2);
    expect(m.eventWithID('next')?.id).toBe('next');
    expect(m.loadedModuleKeys).toEqual(['EEG1001', 'EEG1004']);
  });

  test('reopening updates rooms, retains a cancellation through an outage and clears it on recovery', async () => {
    jest.useFakeTimers({ now: at(2026, 9, 23, 8), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
    const data = [lectureWed];
    const { services, source, model } = await setup(data);
    const m = model();
    await m.start();
    data[0] = { ...lectureWed, locations: ['GLA.S205'] };
    await m.reopen();
    expect(m.events[0].locations).toEqual(['GLA.S205']);
    const eventKey = CancellationRules.eventKey(lectureWed);
    services.verdicts.verdicts = async () => [{ eventKey, state: 'cancelled' }];
    await m.reopen();
    expect(m.status(lectureWed).isFlagged).toBe(true);
    const last = m.lastSynced;
    jest.setSystemTime(at(2026, 9, 23, 9));
    const fetch = source.events.bind(source);
    services.verdicts.verdicts = async () => { throw new Error('offline'); };
    source.events = async () => { throw new Error('offline'); };
    await m.reopen();
    expect(m.stale).toBe(true);
    expect(m.lastSynced).toEqual(last);
    const cold = model();
    await cold.start();
    expect(cold.stale).toBe(true);
    expect(cold.status(lectureWed).isFlagged).toBe(true);
    expect(m.status(lectureWed).isFlagged).toBe(true);
    source.events = fetch;
    services.verdicts.verdicts = async () => [];
    await m.reopen();
    expect(m.stale).toBe(false);
    expect(m.lastSynced).toEqual(new Date());
    expect(m.status(lectureWed).isFlagged).toBe(false);
  });

  test('export waits for the calendar even when opened before the timetable', async () => {
    jest.useFakeTimers({ now: at(2026, 9, 23, 8), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
    const { model } = await setup([lectureWed]);
    const m = model();
    expect(m.cachedRemainingEvents()).toBeNull();
    const starting = m.start();
    expect((await m.remainingEvents()).map((e) => e.id)).toEqual(['lec']);
    await starting;
  });

  test('a later week is checked for a new room and cancellations on each export', async () => {
    jest.useFakeTimers({ now: at(2026, 9, 23, 8), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
    const { services, model } = await setup([lectureWed, nextWeek]);
    const m = model();
    await m.start();
    const eventKey = CancellationRules.eventKey(nextWeek);
    const before = await m.exportEvents();
    services.verdicts.verdicts = async () => [{ eventKey, state: 'moved', roomOverride: 'S205' }];
    const after = await m.exportEvents();
    expect(after.map((e) => e.id)).toEqual(before.map((e) => e.id));
    expect(after[1].locations).toEqual(['S205']);
    services.verdicts.verdicts = async () => [{ eventKey, state: 'cancelled' }];
    expect((await m.exportEvents()).map((e) => e.id)).toEqual(['lec']);
  });

  test('Friday evening opens on Monday of the next week', async () => {
    jest.useFakeTimers({ now: at(2026, 9, 25, 19), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
    const { model } = await setup([lectureWed, nextWeek]);
    const m = model();
    await m.start();
    await settle();
    expect(m.weekLabel).toBe('Week 3');
    expect(m.dayIndex).toBe(0);
  });

  test('at the weekend, paging back to this week stays there rather than bouncing on to the next', async () => {
    jest.useFakeTimers({ now: at(2026, 9, 26, 12), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
    const { model } = await setup([lectureWed, nextWeek]);
    const m = model();
    await m.start();
    await settle();
    expect(m.weekLabel).toBe('Week 3');
    m.stepIndex(-1);
    await settle();
    expect(m.weekLabel).toBe('Week 2');
    expect(m.dayIndex).toBe(0);
    m.stepIndex(-1);
    await settle();
    m.stepIndex(1);
    await settle();
    expect(m.weekLabel).toBe('Week 2');
    // Coming back to the app is a fresh look, so that still moves on to the coming week.
    m.resetToDefaultDay();
    await settle();
    expect(m.weekLabel).toBe('Week 3');
  });

  test('the week pager stops at both ends of the year', async () => {
    jest.useFakeTimers({ now: at(2026, 9, 15, 9), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
    const { model } = await setup([]);
    const m = model();
    await m.start();
    await settle();
    m.stepIndex(-1);
    expect(m.weekIndex).toBe(0);
    m.stepIndex(5);
    await settle();
    expect(m.weekIndex).toBe(2);
    m.stepIndex(1);
    expect(m.weekIndex).toBe(2);
  });

  test("the Mac app's Today goes back to this week from anywhere in the year", async () => {
    jest.useFakeTimers({ now: at(2026, 9, 23, 9), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
    const { model } = await setup([]);
    const m = model();
    await m.start();
    await settle();
    m.stepIndex(1);
    expect(m.weekIndex).toBe(2);
    m.showCurrentWeek();
    expect(m.weekIndex).toBe(1);
    m.stepIndex(-1);
    m.showCurrentWeek(at(2026, 9, 25, 19));
    // Friday evening: the week the app would open on, next week's Monday.
    expect(m.weekIndex).toBe(2);
    expect(m.dayIndex).toBe(0);
  });

  test('swiping the day view past Friday lands on next Monday, and back from Monday on last Friday', async () => {
    // Wednesday, so a week change that fell back to the default day would land there.
    jest.useFakeTimers({ now: at(2026, 9, 23, 9), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
    const { model } = await setup([lectureWed, nextWeek]);
    const m = model();
    await m.start();
    await settle();
    m.setDay(1, 4);
    expect([m.weekIndex, m.dayIndex]).toEqual([1, 4]);
    m.setDay(2, 0);
    await settle();
    // The chosen Monday, not the default day a new week would open on.
    expect([m.weekLabel, m.dayIndex]).toEqual(['Week 3', 0]);
    expect(m.eventsByDayForWeekIndex(2)[0].events.map((e) => e.id)).toEqual(['next']);
    m.setDay(1, 4);
    await settle();
    expect([m.weekLabel, m.dayIndex]).toEqual(['Week 2', 4]);
  });

  test("the audience's saved changes are applied to the week", async () => {
    jest.useFakeTimers({ now: at(2026, 9, 23, 8), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
    const { services, model } = await setup([lectureWed, labB], new TimetableAudience('EEG1', 'B'));
    services.changeCache.store([
      makeChange({ id: 'r', courseKey: 'EEG1', group: 'B', kind: 'remove', module: 'EEG1001', dates: ['2026-09-24'], start: '14:00' }),
      makeChange({ id: 'a', courseKey: 'EEG1', group: 'B', kind: 'add', module: 'EEG1004', title: 'Make-up lab', dates: ['2026-09-25'], start: '10:00', end: '12:00', room: 'S205' }),
    ], 'EEG1');
    const m = model();
    await m.start();
    await settle();
    expect(m.events.map((e) => e.id)).toEqual(['lec', 'change-a-2026-09-25']);
  });

  test("an answer for a week no longer on screen doesn't clear the current week's flags", async () => {
    jest.useFakeTimers({ now: at(2026, 9, 23, 8), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
    const { services, model } = await setup([lectureWed, nextWeek]);
    const m = model();
    await m.start();
    await settle();
    // Each tallies request waits until the test answers it.
    const waiting: ((t: CancellationTally[]) => void)[] = [];
    services.cancellations.tallies = () => new Promise((resolve) => waiting.push(resolve));
    const stale = m.refreshCancellations();
    m.setWeekIndex(2);
    await settle();
    expect(waiting).toHaveLength(2);
    const nextKey = CancellationRules.eventKey(nextWeek);
    waiting[1]([{ eventKey: nextKey, reportCount: 3, onCount: 0, myStance: null }]);
    await settle();
    waiting[0]([]);
    await stale;
    expect(m.highlight(nextWeek)).toEqual({ kind: 'cancelled', reportCount: 3, decidedBy: null });
  });

  test('three reports flag a class; the outline follows', async () => {
    jest.useFakeTimers({ now: at(2026, 9, 23, 8), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
    const { services, model } = await setup([lectureWed]);
    const key = CancellationRules.eventKey(lectureWed);
    for (const who of ['a', 'b', 'c']) await services.cancellations.submit(makeReport(key, who));
    const m = model();
    await m.start();
    await settle();
    expect(m.highlight(lectureWed)).toEqual({ kind: 'cancelled', reportCount: 3, decidedBy: null });
  });
  test('Export to Calendar fetches the rest of the year and gives every class from today on', async () => {
    jest.useFakeTimers({ now: at(2026, 9, 14, 12), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
    const earlierToday = event('EEG1002[1]OC/L1/01', at(2026, 9, 14, 9), undefined, { id: 'today' });
    const { source, model } = await setup([earlierToday, lectureWed, nextWeek]);
    const m = model();
    await m.start();
    await settle();
    expect(source.calls.sort()).toEqual([1, 2]);

    expect(m.cachedRemainingEvents(at(2026, 9, 14))).toBeNull();
    expect((await m.remainingEvents(at(2026, 9, 14, 12))).map((e) => e.id)).toEqual(['today', 'lec', 'next']);
    expect(source.calls.sort()).toEqual([1, 2, 3]);
    // Already loaded: nothing fetched again, and the past is left out.
    expect(m.cachedRemainingEvents(at(2026, 9, 24))?.map((e) => e.id)).toEqual(['next']);
    expect(m.cachedRemainingEvents(at(2026, 10, 31))).toEqual([]);
    expect((await m.remainingEvents(at(2026, 9, 24))).map((e) => e.id)).toEqual(['next']);
    expect(source.calls).toHaveLength(3);
  });

  test("offline, the saved copy of a week is shown, but never last year's week of the same number", async () => {
    jest.useFakeTimers({ now: at(2026, 9, 23, 8), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
    const lastYear = event('EEG1001[1]OC/L1/01', at(2025, 9, 24, 9), at(2025, 9, 24, 11), { id: 'old' });
    for (const [saved, shown] of [[lastYear, []], [lectureWed, ['lec']]] as const) {
      const { services, source, model } = await setup([]);
      source.events = async () => { throw new TypeError('Network request failed'); };
      await services.timetableCache.store({ categoryID: programme.identity, weekNumber: 2, events: [saved], fetchedAt: new Date() });
      const m = model();
      await m.start();
      await settle();
      expect(m.events.map((e) => e.id)).toEqual(shown);
      expect(m.stale).toBe(true);
      expect(m.lastSynced).toEqual(shown.length ? new Date() : undefined);
    }
  });
});

describe('Campus labels', () => {
  test.each([
    [['SPC.D101'], "St Patrick's"],
    [['AHC.A101'], 'All Hallows'],
    [['GLA.CG86', 'SPD.D101', 'AHC.A101'], "All Hallows · Glasnevin · St Patrick's"],
    [[], null],
  ])('shows known campuses for %j', async (locations, expected) => {
    jest.useFakeTimers({ now: at(2026, 9, 23, 8), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
    const { model } = await setup([event('EEG1001[1]OC/L1/01', at(2026, 9, 23, 9), undefined, { locations })]);
    const m = model();
    await m.start();
    await settle();
    expect(m.campusName).toBe(expected);
  });
});

describe('Refreshing a saved week', () => {
  const lecture = event('EEG1001[1]OC/L1/01', at(2026, 9, 23, 9), at(2026, 9, 23, 11), { id: 'lec' });
  beforeEach(() => jest.useFakeTimers({ now: at(2026, 9, 23, 8), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] }));

  test('never warns while a launch or reopen is going well, and does once one fails', async () => {
    const { source, model } = await setup([lecture]);
    const first = model();
    await first.start();
    await settle();
    first.dispose();

    const m = model();
    const warned: boolean[] = [];
    m.subscribe(() => warned.push(m.stale));
    await m.start();
    await m.reopen();
    await settle();
    expect(warned).not.toContain(true);

    source.events = async () => { throw new Error('offline'); };
    await m.reopen();
    expect(m.stale).toBe(true);
    m.dispose();
  });

  test('an edit outdates a prepared export, and preparing one does not', async () => {
    const { model } = await setup([lecture]);
    const m = model();
    await m.start();
    await settle();
    const before = m.exportRevision;
    await m.exportEvents();
    expect(m.exportRevision).toBe(before);
    m.edit('remove', 'once', lecture);
    expect(m.exportRevision).toBeGreaterThan(before);
    expect(await m.exportEvents()).toEqual([]);
    m.dispose();
  });
});
