/** Parsing and validation of the markup field (DS-04 section 7.3). Pure. */
import type { MessageKey } from '../../lib/i18n';
import { formatNumberInput, parseNumberInput } from '../../lib/number';

export const MARKUP_MAX_PERCENT = 10_000;

export type MarkupParse = { ok: true; bps: number } | { ok: false; error: MessageKey };

export function parseMarkup(text: string, locale: string): MarkupParse {
  const parsed = parseNumberInput(text, locale);
  if (!parsed.ok) {
    return { ok: false, error: parsed.reason === 'empty' ? 'val.markup.empty' : 'val.markup.nan' };
  }
  if (parsed.value < 0) return { ok: false, error: 'val.markup.negative' };
  if (parsed.decimals > 1) return { ok: false, error: 'val.markup.decimals' };
  if (parsed.value > MARKUP_MAX_PERCENT) return { ok: false, error: 'val.markup.max' };
  return { ok: true, bps: Math.round(parsed.value * 100) };
}

/** The editable text for a stored value: "200", "12.5". */
export const markupFieldText = (bps: number, locale: string): string =>
  formatNumberInput(bps / 100, locale, 1);
