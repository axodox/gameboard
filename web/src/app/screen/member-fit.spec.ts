import { fitZoom, membersHeight, perRow } from './member-fit';

describe('member fit', () => {
  const layout = { height: 8, gap: 1 };

  it('counts the members which fit a row, at least one', () => {
    // 6.5 wide, 1 apart: 7 × 6.5 + 6 = 51.5
    expect(perRow(layout, 51.5, 1)).toBe(7);
    expect(perRow(layout, 51.4, 1)).toBe(6);
    // At half size nearly twice as many
    expect(perRow(layout, 51.5, 0.5)).toBe(13);
    expect(perRow(layout, 3, 1)).toBe(1);
  });

  it('measures the rows of the members', () => {
    expect(membersHeight(layout, 7, 51.5, 1)).toBe(8);
    // Two rows and the gap between them
    expect(membersHeight(layout, 8, 51.5, 1)).toBe(17);
    expect(membersHeight(layout, 8, 51.5, 0.5)).toBe(4);
  });

  it('picks the largest zoom at which the members fit, the smallest when none does', () => {
    expect(fitZoom(layout, 7, 51.5, 8)).toBe(1);
    expect(fitZoom(layout, 8, 51.5, 17)).toBe(1);
    // 8 × 5.2 + 7 × 0.8 fits one row at 80 %
    expect(fitZoom(layout, 8, 51.5, 10)).toBe(0.8);
    expect(fitZoom(layout, 40, 51.5, 5)).toBe(0.5);
  });
});
