import glyphs from '../assets/fonts/IoniconsSubset.json';
import { ICONS } from '../src/ui/iconNames';

test('the web icon font has every icon the app names', () => {
  // Failing? An icon was added or removed: run `npm run build:icons`.
  expect(Object.keys(glyphs).sort()).toEqual([...new Set<string>(Object.values(ICONS))].sort());
});
