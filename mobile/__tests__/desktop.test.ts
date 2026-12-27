import { GridHours } from '../src/core/schedule';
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
