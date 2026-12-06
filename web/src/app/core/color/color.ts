/*
 * Team colors: the preset list teams pick from (all different and vibrant, for the effects of the big screen), and
 * the shades the screens derive from a team color.
 */

/** A color of the preset list; `key` names it in the translations (`colors.<key>`). */
export interface TeamColor {
  readonly key: 'orange' | 'blue' | 'green' | 'yellow' | 'violet' | 'pink';
  readonly hex: string;
}

export const teamColors: readonly TeamColor[] = [
  { key: 'orange', hex: '#FF8A3D' },
  { key: 'blue', hex: '#3DA5FF' },
  { key: 'green', hex: '#36D399' },
  { key: 'yellow', hex: '#F5C542' },
  { key: 'violet', hex: '#8B7CFF' },
  { key: 'pink', hex: '#E05AD8' },
];

/** Whether two `#RRGGBB` colors are the same (the server compares them ignoring case). */
export function sameColor(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

function channels(hex: string): [number, number, number] {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** The color mixed with white: `amount` 0 keeps it, 1 is white (the pale rings of the avatars use 0.6). */
export function lighten(hex: string, amount: number): string {
  const [r, g, b] = channels(hex).map((c) => Math.round(c + (255 - c) * amount));
  return `rgb(${r}, ${g}, ${b})`;
}

/** The color with an opacity, for glows and tints. */
export function withAlpha(hex: string, alpha: number): string {
  return `rgba(${channels(hex).join(', ')}, ${alpha})`;
}
