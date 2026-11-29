import { describe, expect, it } from 'vitest';
import {
  currencyDisplayText,
  currencyMinorDigits,
  decimalSeparator,
  enUsDateTimeParts,
  groupSeparator,
} from './intl';

// Node has formatToParts; Hermes on iOS doesn't. The 'format' path is what the phone runs, so it
// must agree with the 'parts' path everywhere we care about.
const LOCALES = ['en-US', 'en-GB', 'de-DE', 'fr-FR', 'es-ES', 'it-IT', 'ja-JP', 'pt-BR', 'en-IN'];

describe('Hermes-safe Intl helpers: the format() fallback matches formatToParts', () => {
  it.each(LOCALES)('decimal and group separators in %s', (locale) => {
    expect(decimalSeparator(locale, 'format')).toBe(decimalSeparator(locale, 'parts'));
    expect(groupSeparator(locale, 'format')).toBe(groupSeparator(locale, 'parts'));
  });

  it.each(LOCALES.flatMap((l) => ['USD', 'EUR', 'GBP', 'JPY'].map((c) => [l, c] as const)))(
    'currency symbol in %s for %s',
    (locale, currency) => {
      for (const display of ['symbol', 'narrowSymbol', 'code'] as const) {
        expect(currencyDisplayText(currency, locale, display, 'format')).toBe(
          currencyDisplayText(currency, locale, display, 'parts'),
        );
      }
    },
  );

  it.each([
    'America/New_York',
    'Europe/Berlin',
    'Asia/Kolkata',
    'Australia/Lord_Howe',
    'Pacific/Chatham',
    'UTC',
  ])('wall-clock parts in %s, including midnight and DST edges', (timeZone) => {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const dateOnly = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const instants = [
      Date.UTC(2026, 2, 8, 6, 59, 59),
      Date.UTC(2026, 2, 8, 7, 0, 0),
      Date.UTC(2026, 9, 25, 0, 30, 0),
      Date.UTC(2026, 10, 1, 5, 30, 0),
      Date.UTC(2026, 11, 31, 23, 59, 59),
      Date.UTC(2027, 0, 1, 0, 0, 0),
    ];
    for (const ms of instants) {
      const at = new Date(ms);
      const fromParts = enUsDateTimeParts(dtf, at, 'parts');
      const fromFormat = enUsDateTimeParts(dtf, at, 'format');
      // Some engines print midnight as "24" in parts; callers normalize that, so compare that way.
      const norm = (h?: string) => (h === '24' ? '00' : h);
      expect({ ...fromFormat, hour: norm(fromFormat.hour) }).toEqual({
        ...pick(fromParts),
        hour: norm(fromParts.hour),
      });
      expect(pickDate(enUsDateTimeParts(dateOnly, at, 'format'))).toEqual(
        pickDate(enUsDateTimeParts(dateOnly, at, 'parts')),
      );
    }
  });

  it('currency minor digits', () => {
    expect(currencyMinorDigits('USD')).toBe(2);
    expect(currencyMinorDigits('JPY')).toBe(0);
    expect(currencyMinorDigits('KWD')).toBe(3);
  });

  it('auto uses formatToParts when the engine has it, and the fallback when it does not', () => {
    const nf = new Intl.NumberFormat('de-DE');
    const proto = Object.getPrototypeOf(nf) as { formatToParts?: unknown };
    const original = proto.formatToParts;
    try {
      delete proto.formatToParts;
      expect(decimalSeparator('de-DE')).toBe(',');
      expect(groupSeparator('de-DE')).toBe('.');
      expect(currencyDisplayText('EUR', 'de-DE')).toBe('€');
    } finally {
      proto.formatToParts = original;
    }
  });
});

function pick(p: ReturnType<typeof enUsDateTimeParts>) {
  const { year, month, day, hour, minute, second } = p;
  return { year, month, day, hour, minute, second };
}
function pickDate(p: ReturnType<typeof enUsDateTimeParts>) {
  return { year: p.year, month: p.month, day: p.day };
}

describe('normalizeDigits', () => {
  it('turns Arabic-Indic, Persian, Devanagari and Bengali digits into ASCII', async () => {
    const { normalizeDigits } = await import('./intl');
    expect(normalizeDigits('٢٠٠')).toBe('200');
    expect(normalizeDigits('۱۲۳٫۵')).toBe('123٫5');
    expect(normalizeDigits('२००')).toBe('200');
    expect(normalizeDigits('২০০.৫')).toBe('200.5');
    expect(normalizeDigits('12 abc €')).toBe('12 abc €');
  });
});
