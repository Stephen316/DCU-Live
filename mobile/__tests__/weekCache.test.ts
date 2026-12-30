import { TeachingWeek, TimetableEvent } from '../src/core/timetableEvent';
import { createServices } from '../src/data/services';
import { MemoryKV, PrefKey } from '../src/data/storage';
import { WeekModel } from '../src/features/week/WeekModel';
import { at, event } from './helpers';

async function fixture() {
  const services = await createServices({ kv: new MemoryKV(), env: {},
    secrets: { get: async () => null, set: async () => {}, remove: async () => {} } });
  const model = new WeekModel(services, { identity: 'p', name: 'Programme', categoryTypeIdentity: 't' }, {
    searchProgrammes: async () => [], weekCalendar: async () => { throw new Error('unused'); }, events: async () => [],
  }, null);
  const internals = model as unknown as {
    rawByWeekNumber: Map<number, TimetableEvent[]>;
    rawOthersByWeekNumber: Map<number, TimetableEvent[]>;
    derivedWeeks: Map<number, unknown>;
    applyFilter(): void;
  };
  model.weeks = Array.from({ length: 30 }, (_, i): TeachingWeek => ({
    number: i + 1, label: String(i + 1), firstDay: at(2026, 9, 14 + i * 7),
  }));
  for (const w of model.weeks) internals.rawByWeekNumber.set(w.number, Array.from({ length: 30 }, (_, i) =>
    event(`EEG${1000 + i % 8}[1]OC/L1/01`, new Date(w.firstDay.getTime() + i * 3600000))));
  internals.applyFilter();
  return { model, internals };
}

test('reuses unchanged weeks and rebuilds fresh events, ghosts and rules', async () => {
  const { model, internals } = await fixture();
  const first = model.eventsByWeekNumber.get(1);
  const second = model.eventsByWeekNumber.get(2);
  internals.applyFilter();
  expect(model.eventsByWeekNumber.get(1)).toBe(first);
  internals.rawByWeekNumber.set(2, []);
  internals.applyFilter();
  expect(model.eventsByWeekNumber.get(1)).toBe(first);
  expect(model.eventsByWeekNumber.get(2)).not.toBe(second);
  expect(model.eventsByWeekNumber.get(2)).toEqual([]);
  const other = event('EEG1000[1]OC/L1/02', at(2026, 9, 15, 9));
  internals.rawOthersByWeekNumber.set(1, [other]);
  internals.applyFilter();
  expect(model.ghostsByWeekNumber.get(1)).toEqual([other]);
  model.services.titleCache.store([{ moduleKey: 'EEG1000', title: 'New heading' }]);
  model.reloadTitles();
  expect(model.eventsByWeekNumber.get(1)![0].heading).toBe('New heading');
  model.services.prefs.setJSON(PrefKey.customClasses, [{
    id: 'own', code: 'MS121', title: null, kind: 'L', date: '2026-09-15', start: '14:00', end: '15:00', repeat: 'once', room: null,
  }]);
  model.reloadCustomClasses();
  expect(model.eventsByWeekNumber.get(1)!.map((e) => e.id)).toContain('custom-own-2026-09-15');
  internals.rawByWeekNumber.clear();
  internals.applyFilter();
  expect(internals.derivedWeeks.size).toBe(0);
  expect(model.loadedModuleKeys).toEqual([]);
  model.dispose();
});
