import { makeProfile } from '../src/core/profile';
import { LabRotationCache } from '../src/data/courseData';
import { DCUAPIClient } from '../src/data/dcuApi';
import { MemoryKV, Prefs } from '../src/data/storage';
import { ProfileTimetableSource } from '../src/data/timetable';
import { at, event } from './helpers';

const category = { identity: 'CE1', name: 'CE1', categoryTypeIdentity: '' };
const autumn = { number: 2, label: '2', firstDay: at(2026, 9, 14) };
const spring = { number: 22, label: '22', firstDay: at(2027, 2, 1) };

function timetable() {
  const cache = new LabRotationCache(new Prefs(new MemoryKV()));
  const client = new DCUAPIClient();
  const fetchModules = jest.spyOn(client, 'eventsForModuleCodes');
  const source = new ProfileTimetableSource(makeProfile({ name: 'Student', group: 'A' }), cache, client);
  return { source, fetchModules, cache };
}

test('matched profiles request the spring modules and keep practicals beyond the bundled rotation', async () => {
  const { source, fetchModules } = timetable();
  const practical = event('EEG1002[2]OC/P1/01', at(2027, 2, 4, 14));
  fetchModules.mockResolvedValue([practical]);
  expect(await source.events(category, [spring])).toEqual([practical]);
  expect(fetchModules).toHaveBeenCalledWith(
    expect.arrayContaining(['EEG1003', 'EEG1005', 'EEG1008']), [spring],
  );
});

test('a mixed request replaces only covered weeks and respects alternating labs', async () => {
  const { source, fetchModules } = timetable();
  const lecture = event('EEG1002[1]OC/L1/01', at(2026, 9, 14, 9));
  const unrelated = event('EEG1006[1]OC/P1/01', at(2026, 9, 15, 10));
  const later = event('EEG1002[2]OC/P1/01', at(2027, 2, 4, 14));
  fetchModules.mockResolvedValue([
    later, lecture, unrelated,
    event('EEG1002[1]OC/P1/01', at(2026, 9, 16, 10)),
    event('EEG1004[1]OC/P1/01', at(2026, 9, 18, 9)),
  ]);
  expect(await source.events(category, [autumn, spring])).toEqual([
    lecture, unrelated, expect.objectContaining({ id: 'rotation-EEG1002-Lab-2026-09-17-14:00' }), later,
  ]);
});

test('a downloaded rotation covers only its dated weeks, even when week numbers repeat', async () => {
  const { source, fetchModules, cache } = timetable();
  const practical = event('EEG1002[2]OC/P1/01', at(2027, 2, 4, 14));
  fetchModules.mockResolvedValue([practical]);
  const session = {
    week: spring.number, date: '2026-02-05', day: 'Thu', start: '13:00', end: '15:00',
    module: 'EEG1002', activity: 'Lab', groups: ['B'],
  };
  const rotation = { title: 'Spring', modules: { EEG1002: { name: 'Programming' } }, sessions: [session] };
  cache.store({ version: 1, rotation }, 'EEG1');
  expect(await source.events(category, [spring])).toEqual([practical]);
  expect(await source.otherEvents(category, [spring])).toEqual([]);

  cache.store({ version: 2, rotation: { ...rotation, sessions: [{ ...session, date: '2027-02-04' }] } }, 'EEG1');
  expect(await source.events(category, [spring])).toEqual([]);
  expect(await source.otherEvents(category, [spring])).toHaveLength(1);
});
