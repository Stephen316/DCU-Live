import { makeDeadline } from '../src/core/deadline';
import { GridHours } from '../src/core/schedule';
import { buildJournalEntries, StoredJournalItem } from '../src/features/journal/journalData';
import { at, event } from './helpers';

test('desktop keeps 8–6 visible and expands to include early and late classes', () => {
  expect(GridHours.desktop([])).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
  const hours = GridHours.desktop([
    event('Early', at(2026, 9, 23, 7), at(2026, 9, 23, 8)),
    event('Late', at(2026, 9, 23, 21), at(2026, 9, 23, 22, 30)),
  ]);
  expect(hours[0]).toBe(7);
  expect(hours[hours.length - 1]).toBe(23);
});

test('journal sorts private and shared tasks together and keeps custom types distinct from titles', () => {
  const personal: StoredJournalItem = {
    id: 'my-task', title: 'Chapter 1', kind: 'other', taskType: 'other', customType: 'Reading',
    moduleKey: 'Personal', due: at(2026, 9, 23, 9).toISOString(), createdAt: at(2026, 9, 20).toISOString(), gradeWeight: 0,
  };
  const shared = makeDeadline({ title: 'Quiz', moduleKey: 'CA116', due: at(2026, 9, 24), submitterID: 'x' });
  const entries = buildJournalEntries([shared], [personal, { ...personal, due: 'invalid' }]);
  expect(entries).toHaveLength(2);
  expect(entries[0]).toMatchObject({ typeLabel: 'Reading', deadline: { title: 'Chapter 1', isPrivate: true } });
  expect(entries[1].deadline).toBe(shared);
});
