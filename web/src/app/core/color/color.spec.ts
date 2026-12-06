import { lighten, sameColor, teamColors, withAlpha } from './color';

describe('team colors', () => {
  it('offers six different colors', () => {
    expect(new Set(teamColors.map((color) => color.hex.toLowerCase())).size).toBe(6);
  });

  it('compares colors ignoring case', () => {
    expect(sameColor('#ff8a3d', '#FF8A3D')).toBe(true);
    expect(sameColor('#ff8a3d', '#3DA5FF')).toBe(false);
  });

  it('derives the shades of a color', () => {
    expect(lighten('#FF8A3D', 0)).toBe('rgb(255, 138, 61)');
    expect(lighten('#FF8A3D', 0.6)).toBe('rgb(255, 208, 177)');
    expect(lighten('#000000', 1)).toBe('rgb(255, 255, 255)');
    expect(withAlpha('#3DA5FF', 0.2)).toBe('rgba(61, 165, 255, 0.2)');
  });
});
