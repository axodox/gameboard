/*
 * Formatting of numbers and times. Numbers follow the language (3,040 in English, 3 040 in Hungarian); clocks and
 * times of day are the same in both (24 hour clock).
 */

/** The minus sign of negative numbers and differences (U+2212, as wide as the plus sign). */
export const minus = '−';

/** Whole numbers with thousands separators, also for 4 digit numbers (CLDR leaves them out in Hungarian). */
export function formatNumber(value: number, locale: string): string {
  const rounded = Math.round(value);
  const digits = new Intl.NumberFormat(locale, { useGrouping: 'always' }).format(Math.abs(rounded));
  return (rounded < 0 ? minus : '') + digits;
}

/** A difference: "+100", "−35", "0". */
export function formatSigned(value: number, locale: string): string {
  return (Math.round(value) > 0 ? '+' : '') + formatNumber(value, locale);
}

/**
 * A countdown or duration: "m:ss", or "h:mm:ss" from an hour. Partial seconds are rounded up, so a countdown shows
 * 0:01 until it is really over; negative values show 0:00.
 */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** A time of day on the device's clock, "18:30". */
export function formatTimeOfDay(time: string | Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(time));
}

/** A day on the device's calendar, "Dec 5, 2026" / "2026. dec. 5.". */
export function formatDate(time: string | Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(time));
}
