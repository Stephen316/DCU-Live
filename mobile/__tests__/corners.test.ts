import { concentric, Radius, screenCorner, Space } from '../src/ui/theme';

describe('Corner concentricity', () => {
  test("an inner corner's radius is the outer one's less the gap, so both curve round one centre", () => {
    expect(concentric(47, Space.l)).toBe(31);
    // A dialog drawn round its buttons: their radius plus the inset gives the dialog's.
    expect(concentric(Radius.control + Space.xl, Space.xl)).toBe(Radius.control);
    expect(concentric(Radius.block, 1)).toBe(3);
  });

  test("an inset at or beyond the outer curve gives a square inner corner", () => {
    expect(concentric(16, Space.xl)).toBe(0);
    expect(concentric(10, 10)).toBe(0);
  });

  test("only a phone with a home indicator has rounded screen corners to follow", () => {
    expect(screenCorner(34)).toBe(47);
    expect(screenCorner(0)).toBe(0);
  });
});
