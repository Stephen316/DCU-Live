import { performance } from 'node:perf_hooks';
import { TeachingWeek, TimetableEvent } from '../src/core/timetableEvent';
import { createServices } from '../src/data/services';
import { MemoryKV } from '../src/data/storage';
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
  internals.rawOthersByWeekNumber.set(1, [first![0]]);
  internals.applyFilter();
  expect(model.ghostsByWeekNumber.get(1)).toEqual([first![0]]);
  model.services.titleCache.store([{ moduleKey: 'EEG1000', title: 'New heading' }]);
  model.reloadTitles();
  expect(model.eventsByWeekNumber.get(1)![0].heading).toBe('New heading');
  internals.rawByWeekNumber.clear();
  internals.applyFilter();
  expect(internals.derivedWeeks.size).toBe(0);
  expect(model.loadedModuleKeys).toEqual([]);
  model.dispose();
});

test('benchmark repeated filtering of 30 loaded weeks (900 events)', async () => {
  const { model, internals } = await fixture();
  const run = (reuse: boolean) => {
    const start = performance.now();
    for (let i = 0; i < 2000; i++) {
      if (!reuse) internals.derivedWeeks.clear();
      internals.applyFilter();
    }
    return performance.now() - start;
  };
  run(true);
  const full = run(false);
  const cached = run(true);
  console.info(`Week filtering: full=${full.toFixed(1)}ms cached=${cached.toFixed(1)}ms speedup=${(full / cached).toFixed(1)}x`);
  expect(model.eventsByWeekNumber.size).toBe(30);
  model.dispose();
});
