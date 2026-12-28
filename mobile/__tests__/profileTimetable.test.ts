import { makeProfile } from '../src/core/profile';
import { CategoryType, TimetableCategory } from '../src/core/timetableEvent';
import { LabRotationCache } from '../src/data/courseData';
import { DCUAPIClient } from '../src/data/dcuApi';
import { MemoryKV, Prefs } from '../src/data/storage';
import { ProfileTimetableSource } from '../src/data/timetable';
import { at, event } from './helpers';

const category = { identity: 'profile-A', name: 'Year 1 Engineering', categoryTypeIdentity: '' };
const ce1 = { identity: 'common-entry', name: 'CE1 (Engineering-1)', categoryTypeIdentity: CategoryType.programme };
const autumn = { number: 2, label: '2', firstDay: at(2026, 9, 14) };
const spring = { number: 22, label: '22', firstDay: at(2027, 2, 1) };

function timetable(programme: TimetableCategory | null = ce1) {
  const cache = new LabRotationCache(new Prefs(new MemoryKV()));
  const client = new DCUAPIClient();
  const fetchModules = jest.spyOn(client, 'eventsForModuleCodes').mockResolvedValue([]);
  const fetchProgramme = jest.spyOn(client, 'events').mockResolvedValue([]);
  const search = jest.spyOn(client, 'searchProgrammes').mockResolvedValue([]);
  const source = new ProfileTimetableSource(makeProfile({ name: 'Student', group: 'A' }), cache, client, programme);
  return { source, fetchModules, fetchProgramme, search, cache };
}

test('refresh picks up new classes from the selected programme without a module list update', async () => {
  const picked = { identity: 'mechatronics', name: 'ME1 (Engineering-1)', categoryTypeIdentity: '' };
  const { source, fetchProgramme, fetchModules, search } = timetable(picked);
  const maths = event('EEG1008[2]OC/L1/01', at(2027, 2, 1, 9));
  const newModule = event('MS121[2]OC/T1/01', at(2027, 2, 2, 11));
  fetchProgramme.mockResolvedValueOnce([maths]).mockResolvedValueOnce([maths, newModule]);
  expect(await source.events(category, [spring])).toEqual([maths]);
  expect(await source.events(category, [spring])).toEqual([maths, newModule]);
  expect(fetchProgramme).toHaveBeenCalledWith({ ...picked, categoryTypeIdentity: CategoryType.programme }, [spring]);
  expect(search).not.toHaveBeenCalled();
  expect(fetchModules).not.toHaveBeenCalled();
});

test('a profile without a selection finds exact CE1 once and respects empty weeks', async () => {
  const { source, fetchProgramme, search, fetchModules } = timetable(null);
  search.mockResolvedValue([{ ...ce1, identity: 'other', name: 'ECE1 (Engineering-1)' }, ce1]);
  const [, emptyWeek] = await Promise.all([source.events(category, [autumn]), source.events(category, [spring])]);
  expect(emptyWeek).toEqual([]);
  expect(search).toHaveBeenCalledTimes(1);
  expect(fetchProgramme).toHaveBeenCalledWith(ce1, [spring]);
  expect(fetchModules).not.toHaveBeenCalled();
});

test('a failed CE1 lookup falls back to the spring modules and retries on refresh', async () => {
  const { source, fetchModules, search, fetchProgramme } = timetable(null);
  search.mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValueOnce([ce1]);
  const practical = event('EEG1002[2]OC/P1/01', at(2027, 2, 4, 14));
  fetchModules.mockResolvedValue([practical]);
  expect(await source.events(category, [spring])).toEqual([practical]);
  expect(fetchModules).toHaveBeenCalledWith(
    expect.arrayContaining(['EEG1003', 'EEG1005', 'EEG1008']), [spring],
  );
  await source.events(category, [spring]);
  expect(fetchProgramme).toHaveBeenCalledWith(ce1, [spring]);
});

test('a mixed request replaces only covered weeks and respects alternating labs', async () => {
  const { source, fetchProgramme } = timetable();
  const lecture = event('EEG1002[1]OC/L1/01', at(2026, 9, 14, 9));
  const unrelated = event('EEG1006[1]OC/P1/01', at(2026, 9, 15, 10));
  const later = event('EEG1002[2]OC/P1/01', at(2027, 2, 4, 14));
  fetchProgramme.mockResolvedValue([
    later, lecture, unrelated,
    event('EEG1002[1]OC/P1/01', at(2026, 9, 16, 10)),
    event('EEG1004[1]OC/P1/01', at(2026, 9, 18, 9)),
  ]);
  expect(await source.events(category, [autumn, spring])).toEqual([
    lecture, unrelated, expect.objectContaining({ id: 'rotation-EEG1002-Lab-2026-09-17-14:00' }), later,
  ]);
});

test('a downloaded rotation covers only its dated weeks, even when week numbers repeat', async () => {
  const { source, fetchProgramme, cache } = timetable();
  const practical = event('EEG1002[2]OC/P1/01', at(2027, 2, 4, 14));
  fetchProgramme.mockResolvedValue([practical]);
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
