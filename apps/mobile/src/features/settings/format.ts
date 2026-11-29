/** Display text for the Settings rows (DS-04 section 0.2). Pure, so it is tested without UI. */
import { currencyMinorDigits, formatMoney } from '@sourdough/core';
import type { Settings } from '../../db/types';
import { t, tp } from '../../lib/i18n';
import { formatTimeOfDay, isOvernight, spokenTimeOfDay, windowMinutes } from '../../lib/timeOfDay';
import { formatDuration, spokenDuration } from '../recipes/format';

/** `bps / 100` as a percent with up to 1 decimal ("200%", "12.5%"). */
export function formatMarkup(bps: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(
    bps / 10_000,
  );
}

export function unitsSummary(
  settings: Pick<Settings, 'unitSystem' | 'temperatureUnit'>,
  spoken = false,
): string {
  const system = t(
    settings.unitSystem === 'us' ? 'settings.units.usShort' : 'settings.units.metricShort',
  );
  const temp = spoken
    ? t(settings.temperatureUnit === 'F' ? 'settings.units.fahrenheit' : 'settings.units.celsius')
    : settings.temperatureUnit === 'F'
      ? '°F'
      : '°C';
  return t(spoken ? 'settings.units.summary.spoken' : 'settings.units.summary', { system, temp });
}

type Quiet = Pick<Settings, 'quietHoursEnabled' | 'quietStartMin' | 'quietEndMin'>;

/** "10:00 PM–6:00 AM", or "Off". */
export function quietSummary(s: Quiet, locale: string): string {
  if (!s.quietHoursEnabled) return t('settings.off');
  return t('settings.quiet.summary', {
    from: formatTimeOfDay(s.quietStartMin, locale),
    to: formatTimeOfDay(s.quietEndMin, locale),
  });
}

/** "10 PM to 6 AM, overnight", or "off". */
export function quietSpoken(s: Quiet, locale: string): string {
  if (!s.quietHoursEnabled) return t('settings.off');
  const vars = {
    from: spokenTimeOfDay(s.quietStartMin, locale),
    to: spokenTimeOfDay(s.quietEndMin, locale),
  };
  return t(
    isOvernight(s.quietStartMin, s.quietEndMin)
      ? 'settings.quiet.range.spoken'
      : 'settings.quiet.rangeSameDay.spoken',
    vars,
  );
}

/** "8 h, overnight" or "3 h" (the live summary line under the fields). */
export function quietWindowText(startMin: number, endMin: number, locale: string): string {
  const duration = formatDuration(windowMinutes(startMin, endMin), locale);
  return t(
    isOvernight(startMin, endMin) ? 'settings.quiet.window' : 'settings.quiet.windowSameDay',
    {
      duration,
    },
  );
}

export function quietWindowSpoken(startMin: number, endMin: number, locale: string): string {
  const duration = spokenDuration(windowMinutes(startMin, endMin), locale);
  return t(
    isOvernight(startMin, endMin) ? 'settings.quiet.window' : 'settings.quiet.windowSameDay',
    {
      duration,
    },
  );
}

export const loafCountText = (count: number): string => tp('settings.oven.loafCount', count);

/** "2 loaves at a time", plus " · 10 min between loads" when there is a gap. */
export function ovenSummary(
  s: Pick<Settings, 'ovenCapacity' | 'reheatGapMin'>,
  locale: string,
): string {
  if (s.reheatGapMin > 0) {
    return tp('settings.oven.summaryGap', s.ovenCapacity, {
      gap: formatDuration(s.reheatGapMin, locale),
    });
  }
  return tp('settings.oven.summary', s.ovenCapacity);
}

/** Spoken form of `ovenSummary`: "2 loaves at a time, 10 minutes between loads". */
export function ovenSpoken(
  s: Pick<Settings, 'ovenCapacity' | 'reheatGapMin'>,
  locale: string,
): string {
  if (s.reheatGapMin > 0) {
    return tp('settings.oven.summaryGap.spoken', s.ovenCapacity, {
      gap: spokenDuration(s.reheatGapMin, locale),
    });
  }
  return tp('settings.oven.summary', s.ovenCapacity);
}

/** The live example line under the oven steppers (DS-04 section 6.1 item 4). */
export function ovenExample(capacity: number, gapMin: number, locale: string): string {
  if (capacity >= 3) return tp('settings.oven.together', capacity);
  const total = capacity + 1;
  const vars = {
    total,
    first: loafCountText(capacity),
    rest: loafCountText(total - capacity),
  };
  return gapMin > 0
    ? t('settings.oven.example', { ...vars, gap: formatDuration(gapMin, locale) })
    : t('settings.oven.exampleNoGap', vars);
}

/** Spoken form of `ovenExample`, with the gap in words ("10 minutes"). */
export function ovenExampleSpoken(capacity: number, gapMin: number, locale: string): string {
  if (capacity >= 3) return tp('settings.oven.together', capacity);
  const total = capacity + 1;
  const vars = { total, first: loafCountText(capacity), rest: loafCountText(total - capacity) };
  return gapMin > 0
    ? t('settings.oven.example', { ...vars, gap: spokenDuration(gapMin, locale) })
    : t('settings.oven.exampleNoGap', vars);
}

export function gapText(gapMin: number, locale: string): string {
  return gapMin === 0 ? t('settings.oven.gap.none') : formatDuration(gapMin, locale);
}

export function gapSpoken(gapMin: number, locale: string): string {
  return gapMin === 0 ? t('settings.oven.gap.none') : spokenDuration(gapMin, locale);
}

/** Round-up steps in minor units, by how many decimals the currency has (DS-04 section 7.1). */
export function roundingSteps(currency: string): number[] {
  const digits = currencyMinorDigits(currency);
  if (digits === 0) return [0, 10, 50, 100, 500];
  if (digits === 3) return [0, 50, 100, 250, 500, 1000];
  return [0, 5, 10, 25, 50, 100];
}

export function roundingLabel(cents: number, currency: string, locale: string): string {
  return cents === 0 ? t('settings.cost.rounding.none') : formatMoney(cents, currency, locale);
}

export function pricingSummary(
  s: Pick<Settings, 'markupBps' | 'sellRoundingCents'>,
  currency: string,
  locale: string,
): string {
  const markup = formatMarkup(s.markupBps, locale);
  return s.sellRoundingCents > 0
    ? t('settings.pricing.summaryRound', {
        markup,
        step: formatMoney(s.sellRoundingCents, currency, locale),
      })
    : t('settings.pricing.summary', { markup });
}

/** Heads-up choices in minutes; 0 is "Off" (DS-04 section 8.1 item 4). */
export const HEADS_UP_OPTIONS = [0, 5, 10, 15, 30, 60] as const;

export function headsUpLabel(min: number): string {
  return min === 0 ? t('rem.headsUp.off') : t('rem.headsUp.option', { min });
}
export function headsUpSpoken(min: number): string {
  return min === 0 ? t('rem.headsUp.off') : t('rem.headsUp.option.spoken', { min });
}
