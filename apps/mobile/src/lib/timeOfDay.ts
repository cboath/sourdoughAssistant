/**
 * Time of day as minutes after midnight (quiet hours, DS-04 section 0.2). Rendered in UTC on a
 * fixed date, so a daylight-saving change can never shift the text. Pure, no native imports.
 */
import { hourCycleOption } from './hourCycle';

export const MINUTES_PER_DAY = 1440;

const asDate = (minutes: number): number =>
  Date.UTC(2000, 0, 1, 0, ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY);

/** "10:00 PM" / "22:00" by locale and the device 12/24 hour setting. */
export function formatTimeOfDay(minutes: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    hour: 'numeric',
    minute: '2-digit',
    ...hourCycleOption(),
    timeZone: 'UTC',
  }).format(asDate(minutes));
}

/** "10 PM" on the hour in 12-hour locales, otherwise the same as `formatTimeOfDay`. */
export function spokenTimeOfDay(minutes: number, locale: string): string {
  if (minutes % 60 === 0) {
    const short = new Intl.DateTimeFormat(locale, {
      hour: 'numeric',
      ...hourCycleOption(),
      timeZone: 'UTC',
    }).format(asDate(minutes));
    // A bare "22" is ambiguous when spoken, so only 12-hour output (with an AM/PM marker) is used.
    if (/[^\d\s\u00a0\u202f]/.test(short)) return short;
  }
  return formatTimeOfDay(minutes, locale);
}

/** Whole minutes from `startMin` to `endMin`, wrapping past midnight. Equal times are not a window. */
export function windowMinutes(startMin: number, endMin: number): number {
  return endMin > startMin ? endMin - startMin : MINUTES_PER_DAY - startMin + endMin;
}

/** True when the window crosses midnight (`to <= from`). */
export const isOvernight = (startMin: number, endMin: number): boolean => endMin <= startMin;

/** A `Date` whose local clock reads `minutes`, for the native time picker. */
export function minutesToLocalDate(minutes: number): Date {
  const d = new Date(2000, 0, 1, 0, 0, 0, 0);
  d.setMinutes(minutes);
  return d;
}

export function localDateToMinutes(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}
