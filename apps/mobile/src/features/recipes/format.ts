/** Shared number formatting for recipe, cost and pantry screens (screens-recipes.md section 0.2). */
import { formatAmount, percent, type ConversionFactors, type UnitSystem } from '@sourdough/core';
import { t, tp, type MessageKey } from '../../lib/i18n';

/** `77.3` -> "77.3%" (de-DE "77,3 %"). `dp` decimals, default 1. */
export function formatPercent(value: number, locale: string, dp = 1): string {
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    minimumFractionDigits: dp,
    maximumFractionDigits: dp,
  }).format(value / 100);
}

/** A percentage of `num / den` to one decimal, or the en dash when it can't be computed. */
export function formatRatioPercent(num: number, den: number, locale: string): string {
  const pct = percent(num, den, 1);
  return pct === null ? '–' : formatPercent(pct, locale);
}

/** "1,001 g" (whole grams; 1 decimal under 10 g when not whole). */
export function formatGrams(grams: number, locale: string): string {
  return formatAmount(grams, { unitSystem: 'metric', locale }).primary;
}

export interface AmountDisplay {
  primary: string;
  /** "about 3¾ cups" or null. */
  secondary: string | null;
}

export function amountDisplay(
  grams: number,
  ctx: { locale: string; unitSystem: UnitSystem },
  factors?: ConversionFactors,
): AmountDisplay {
  const a = formatAmount(grams, { unitSystem: ctx.unitSystem, locale: ctx.locale, factors });
  return {
    primary: a.primary,
    secondary: a.secondary ? t('amount.about', { amount: a.secondary }) : null,
  };
}

/** `45 min`, `6 h`, `6 h 30 min`, `1 d 4 h` (unit words come from the i18n layer, DR1-32). */
export function formatDuration(minutes: number, locale: string): string {
  const total = Math.max(0, Math.round(minutes));
  const n = (v: number) => new Intl.NumberFormat(locale).format(v);
  const d = Math.floor(total / 1440);
  const h = Math.floor((total % 1440) / 60);
  const m = total % 60;
  const join = (first: string, second: string) => t('duration.fmt.join', { first, second });
  if (d > 0) {
    const days = t('duration.fmt.d', { n: n(d) });
    return h > 0 ? join(days, t('duration.fmt.h', { n: n(h) })) : days;
  }
  if (h > 0) {
    const hours = t('duration.fmt.h', { n: n(h) });
    return m > 0 ? join(hours, t('duration.fmt.min', { n: n(m) })) : hours;
  }
  return t('duration.fmt.min', { n: n(m) });
}

/** `30 min–2 h`; `5–8 h` when both are whole hours. */
export function formatRange(minMin: number, maxMin: number, locale: string): string {
  const wholeHours = minMin % 60 === 0 && maxMin % 60 === 0 && minMin >= 60;
  if (wholeHours && maxMin < 1440) {
    const n = (v: number) => new Intl.NumberFormat(locale).format(v / 60);
    return t('duration.fmt.rangeHours', { from: n(minMin), to: n(maxMin) });
  }
  return t('duration.fmt.rangeJoin', {
    from: formatDuration(minMin, locale),
    to: formatDuration(maxMin, locale),
  });
}

/** Spoken form of `formatDuration`, for accessibility labels. */
export function spokenDuration(minutes: number, locale: string): string {
  const total = Math.max(0, Math.round(minutes));
  const n = (v: number) => new Intl.NumberFormat(locale).format(v);
  const d = Math.floor(total / 1440);
  const h = Math.floor((total % 1440) / 60);
  const m = total % 60;
  const parts = [
    d > 0 ? tp('duration.spoken.day', d, { count: n(d) }) : '',
    h > 0 ? tp('duration.spoken.hour', h, { count: n(h) }) : '',
    m > 0 || total === 0 ? tp('duration.spoken.minute', m, { count: n(m) }) : '',
  ].filter(Boolean);
  return parts.join(' ');
}

export const loavesText = (count: number): string => {
  // Local import avoided: tp() lives in i18n.
  return count === 1
    ? t('recipes.row.loaves.one', { count })
    : t('recipes.row.loaves.other', { count });
};

const SPOKEN_UNITS: Record<string, MessageKey> = {
  kg: 'unit.kg',
  g: 'unit.g',
  oz: 'unit.oz',
  lb: 'unit.lb',
  ml: 'unit.ml',
  tbsp: 'unit.tbsp',
  tsp: 'unit.tsp',
  cup: 'unit.cup',
  cups: 'unit.cup',
  '%': 'unit.percent',
};
const FRACTIONS: Record<string, MessageKey> = {
  '¼': 'speak.quarter',
  '½': 'speak.half',
  '¾': 'speak.threeQuarters',
};

/**
 * Turns a display string into something a screen reader says well ("450 g · about 3¾ cups" ->
 * "450 grams, about 3 and three quarters cups", "–" -> "not available"). Display text stays as is.
 */
export function speakable(text: string): string {
  if (text.trim() === '–') return t('common.notAvailable');
  return text
    .replace(/([¼½¾])/g, (_m, f: string) => ` ${t(FRACTIONS[f] as MessageKey)}`)
    .replace(
      /(\d)\s?(kg|g|oz|lb|ml|tbsp|tsp|cups?|%)(?![\p{L}])/gu,
      (_m, n: string, unit: string) => `${n} ${t(SPOKEN_UNITS[unit] as MessageKey)}`,
    )
    .replace(/\s*·\s*/g, ', ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
