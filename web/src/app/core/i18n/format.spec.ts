import {
  formatClock,
  formatDate,
  formatNumber,
  formatSigned,
  formatTimeOfDay,
  minus,
} from './format';

describe('format', () => {
  it('groups thousands the way of the language, also in 4 digit numbers', () => {
    expect(formatNumber(3040, 'en-US')).toBe('3,040');
    expect(formatNumber(3040, 'hu-HU')).toBe('3 040');
    expect(formatNumber(1234567, 'hu-HU')).toBe('1 234 567');
    expect(formatNumber(485, 'en-US')).toBe('485');
  });

  it('writes negative numbers with a minus sign and rounds to whole numbers', () => {
    expect(formatNumber(-1240, 'en-US')).toBe(`${minus}1,240`);
    expect(formatNumber(12.6, 'en-US')).toBe('13');
    expect(formatNumber(-0.4, 'en-US')).toBe('0');
  });

  it('writes differences with their sign', () => {
    expect(formatSigned(100, 'en-US')).toBe('+100');
    expect(formatSigned(-35, 'en-US')).toBe(`${minus}35`);
    expect(formatSigned(0, 'en-US')).toBe('0');
    expect(formatSigned(0.2, 'en-US')).toBe('0');
    expect(formatSigned(1240, 'hu-HU')).toBe('+1 240');
  });

  it('counts down in minutes and seconds, rounding partial seconds up', () => {
    expect(formatClock(767)).toBe('12:47');
    expect(formatClock(59.2)).toBe('1:00');
    expect(formatClock(0.1)).toBe('0:01');
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(-5)).toBe('0:00');
    expect(formatClock(3600)).toBe('1:00:00');
    expect(formatClock(3905)).toBe('1:05:05');
  });

  it('writes times of day on a 24 hour clock', () => {
    const time = new Date(2026, 11, 6, 18, 5);
    expect(formatTimeOfDay(time, 'en-US')).toBe('18:05');
    expect(formatTimeOfDay(time.toISOString(), 'hu-HU')).toBe('18:05');
    expect(formatTimeOfDay(new Date(2026, 11, 6, 8, 30), 'en-US')).toBe('08:30');
  });

  it('writes days the way of the language', () => {
    const time = new Date(2026, 11, 5, 18, 5);
    expect(formatDate(time, 'en-US')).toBe('Dec 5, 2026');
    expect(formatDate(time.toISOString(), 'hu-HU')).toBe('2026. dec. 5.');
  });
});
