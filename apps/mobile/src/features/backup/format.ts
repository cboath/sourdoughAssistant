/** Display formatting for dates and file sizes (DS-04 section 0.2). */
import { hourCycleOption } from '../../lib/hourCycle';

export function formatFileDate(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
      ...hourCycleOption(),
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

/** `12.4 MB`, `640 KB`. Falls back to plain text where `Intl` has no unit support. */
export function formatBytes(bytes: number, locale: string): string {
  const mega = bytes >= 1024 * 1024;
  const value = mega ? bytes / (1024 * 1024) : bytes / 1024;
  try {
    return new Intl.NumberFormat(locale, {
      style: 'unit',
      unit: mega ? 'megabyte' : 'kilobyte',
      maximumFractionDigits: 1,
    }).format(value);
  } catch {
    return `${value.toFixed(1)} ${mega ? 'MB' : 'KB'}`;
  }
}
