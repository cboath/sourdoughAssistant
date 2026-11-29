/**
 * Locale-aware parsing of typed numbers (grams, percentages, counts). Money goes through core
 * `parseMoneyInput` instead. Pure, so it runs in plain Node tests.
 */
import { decimalSeparator as coreDecimalSeparator, normalizeDigits } from '@sourdough/core';

export type NumberParse =
  { ok: true; value: number; decimals: number } | { ok: false; reason: 'empty' | 'nan' };

/** The locale's decimal separator ("." or ","). Hermes-safe (no formatToParts on iOS). */
export function decimalSeparator(locale: string): string {
  return coreDecimalSeparator(locale);
}

/**
 * Accepts digits with one decimal separator (the locale's, or "." as a fallback). Group
 * separators and spaces are not accepted. Never rounds: `decimals` reports what was typed.
 */
export function parseNumberInput(text: string, locale: string): NumberParse {
  // Digits typed or formatted in Arabic-Indic, Persian, Devanagari or Bengali read as ASCII, and
  // the Arabic decimal and group marks as "." and ",".
  const trimmed = normalizeDigits(text)
    .replace(/\u066b/g, '.')
    .replace(/\u066c/g, ',')
    .trim()
    .replace(/\s+/g, '');
  if (trimmed === '') return { ok: false, reason: 'empty' };
  const localeSep = decimalSeparator(locale);
  const sep = localeSep === '\u066b' ? '.' : localeSep;
  const group = sep === ',' ? '.' : ',';
  // Pasted "1,000" or "1.000,5": drop the group separator only when it forms valid thousands groups.
  const groupedPattern = new RegExp(`^-?\\d{1,3}(\\${group}\\d{3})+(\\${sep}\\d*)?$`);
  const ungrouped = groupedPattern.test(trimmed) ? trimmed.split(group).join('') : trimmed;
  const normalized = sep === ',' ? ungrouped.replace(',', '.') : ungrouped;
  // A sign is parsed (not rejected) so the caller can say "above 0" instead of "not a number".
  if (!/^-?\d*\.?\d*$/.test(normalized) || /^-?\.?$/.test(normalized)) {
    return { ok: false, reason: 'nan' };
  }
  const value = Number(normalized);
  if (!Number.isFinite(value)) return { ok: false, reason: 'nan' };
  const decimals = (normalized.split('.')[1] ?? '').length;
  return { ok: true, value, decimals };
}

/** Plain text for an editable field: no grouping, locale decimal separator, up to `maxDecimals`. */
export function formatNumberInput(value: number, locale: string, maxDecimals = 2): string {
  return new Intl.NumberFormat(locale, {
    useGrouping: false,
    maximumFractionDigits: maxDecimals,
  }).format(value);
}
