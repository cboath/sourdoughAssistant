/**
 * Intl helpers that work on Hermes (the phone's JS engine). Hermes on iOS ships Intl.NumberFormat
 * and Intl.DateTimeFormat without `formatToParts`, so every caller that needs parts goes through
 * here: use `formatToParts` when the engine has it, otherwise read the plain `format()` output.
 * This is the only file allowed to call `formatToParts` (eslint no-restricted-syntax).
 */

type Part = { type: string; value: string };

function partsOf(fmt: { format(v: never): string }, value: unknown): Part[] | null {
  const fn = (fmt as { formatToParts?: (v: unknown) => Part[] }).formatToParts;
  if (typeof fn !== 'function') return null;
  try {
    return fn.call(fmt, value);
  } catch {
    return null;
  }
}

const DIGITS = /[0-9\u0660-\u0669\u06f0-\u06f9\u0966-\u096f\u09e6-\u09ef]/;
const SPACES = /[\s\u00a0\u202f]/g;

/** First code point of each supported digit block: Arabic-Indic, Persian, Devanagari, Bengali. */
const DIGIT_BLOCKS = [0x660, 0x6f0, 0x966, 0x9e6] as const;

/**
 * Turns Arabic-Indic, Extended Arabic-Indic (Persian), Devanagari and Bengali digits into ASCII,
 * so text typed or formatted in those digits can be parsed. Everything else is left alone.
 */
export function normalizeDigits(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    const block = DIGIT_BLOCKS.find((start) => code >= start && code <= start + 9);
    out += block === undefined ? ch : String(code - block);
  }
  return out;
}

/** The locale's decimal separator ("." in en-US, "," in de-DE). */
export function decimalSeparator(
  locale: string,
  force: 'parts' | 'format' | 'auto' = 'auto',
): string {
  const nf = new Intl.NumberFormat(locale, { useGrouping: false, minimumFractionDigits: 1 });
  const parts = force === 'format' ? null : partsOf(nf, 1.5);
  if (parts) return parts.find((p) => p.type === 'decimal')?.value ?? '.';
  // "1.5" / "1,5" / "\u0661\u066b\u0665": the first non-digit between two digits.
  const s = nf.format(1.5);
  const m = /\d(\D+)\d/u.exec(s.replace(new RegExp(DIGITS.source, 'g'), '0'));
  return m?.[1] ?? '.';
}

/** The locale's grouping separator ("," in en-US, "." in de-DE, a narrow space in fr-FR). */
export function groupSeparator(
  locale: string,
  force: 'parts' | 'format' | 'auto' = 'auto',
): string {
  const nf = new Intl.NumberFormat(locale, { useGrouping: true, maximumFractionDigits: 0 });
  const parts = force === 'format' ? null : partsOf(nf, 1234567);
  if (parts) return parts.find((p) => p.type === 'group')?.value ?? '';
  const s = nf.format(1234567).replace(new RegExp(DIGITS.source, 'g'), '0');
  const m = /0(\D+)0/u.exec(s);
  return m?.[1] ?? '';
}

/**
 * The currency's display text in this locale ("$", "\u20ac", "US$", "USD"), or the ISO code when the
 * engine can't tell us.
 */
export function currencyDisplayText(
  currency: string,
  locale: string,
  display: 'symbol' | 'narrowSymbol' | 'code' = 'symbol',
  force: 'parts' | 'format' | 'auto' = 'auto',
): string {
  const nf = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    currencyDisplay: display,
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
  const parts = force === 'format' ? null : partsOf(nf, 0);
  if (parts) return parts.find((p) => p.type === 'currency')?.value ?? currency;
  // "$0" / "0 \u20ac" / "US$0": drop the digit, the spaces and any sign; what's left is the currency.
  const rest = nf
    .format(0)
    .replace(new RegExp(DIGITS.source, 'g'), '')
    .replace(SPACES, '')
    .replace(/[-\u2212+\u200e\u200f\u061c]/g, '');
  return rest || currency;
}

/**
 * Wall-clock fields from an `en-US` DateTimeFormat built with numeric/2-digit year, month, day
 * and (optionally) `hourCycle: 'h23'` hour, minute, second. Only for formatters built that way:
 * the fallback parses the fixed en-US shape "MM/DD/YYYY, HH:MM:SS".
 */
export function enUsDateTimeParts(
  dtf: Intl.DateTimeFormat,
  at: Date,
  force: 'parts' | 'format' | 'auto' = 'auto',
): Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second', string | undefined> {
  const out: Record<string, string | undefined> = {};
  const parts = force === 'format' ? null : partsOf(dtf, at);
  if (parts) {
    for (const p of parts) out[p.type] = p.value;
  } else {
    const s = dtf.format(at).replace(/[\u200e\u200f\u202f\u00a0]/g, ' ');
    const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\D+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
    if (m) {
      out.month = m[1]!.padStart(2, '0');
      out.day = m[2]!.padStart(2, '0');
      out.year = m[3];
      if (m[4] !== undefined) out.hour = m[4].padStart(2, '0');
      out.minute = m[5];
      out.second = m[6];
    }
  }
  return out as Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second', string | undefined>;
}

/** ISO 4217 minor digits (USD 2, JPY 0, KWD 3), without relying on resolvedOptions. */
export function currencyMinorDigits(currency: string): number {
  const nf = new Intl.NumberFormat('en-US', { style: 'currency', currency });
  const resolved = (nf.resolvedOptions() as { maximumFractionDigits?: unknown })
    .maximumFractionDigits;
  if (typeof resolved === 'number' && Number.isInteger(resolved)) return resolved;
  // "$1.00" -> 2, "\u00a51" -> 0, "KWD 1.000" -> 3.
  const m = /1\.(\d+)/.exec(nf.format(1));
  return m ? m[1]!.length : 0;
}
