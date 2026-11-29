/**
 * Cleaning and capping of user-typed text (SEC-01 M4): names, tags and stores lose control and
 * bidi-override characters and are capped; notes keep line breaks.
 */
/*
 * An allowlist (SEC-RN09-08, ADR 0012): letters, marks, numbers, punctuation, symbols and space
 * separators stay. Everything else is removed: format characters (zero-width space, word joiner,
 * soft hyphen, BOM, bidi controls, Unicode tag characters), private-use characters, unassigned
 * code points and lone surrogates. U+200C and U+200D are kept on purpose: emoji ZWJ sequences
 * (a woman cook) and Persian words need them.
 *
 * Controls, line and paragraph separators and the bidi marks and overrides become a space in a
 * single-line value, so text on either side does not run together. The rest is dropped, so a
 * zero-width space inside a word does not split it.
 */
// Built with `new RegExp` on purpose: a regex literal with the `u` flag is rewritten by some Babel
// presets (and then mishandles lone surrogates), while Hermes runs the pattern natively.
/* eslint-disable no-control-regex -- removing control characters is the point */
const SPACE_LIKE = new RegExp(
  '[\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029\\u061c\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069]',
  'gu',
);
/* eslint-enable no-control-regex */
const ALLOWED = '\\p{L}\\p{M}\\p{N}\\p{P}\\p{S}\\p{Zs}\\u200c\\u200d';
// U+200D (ZWJ) in the class is deliberate: emoji sequences must survive.
/* eslint-disable no-misleading-character-class */
const NOT_ALLOWED_INLINE = new RegExp(`[^${ALLOWED}]`, 'gu');
// Notes also keep tab, line feed and carriage return.
const NOT_ALLOWED_NOTES = new RegExp(`[^${ALLOWED}\\t\\n\\r]`, 'gu');
/* eslint-enable no-misleading-character-class */

export const LIMITS = {
  pantryName: 60,
  recipeName: 80,
  lineName: 60,
  stepName: 60,
  store: 60,
  nameImport: 200,
  recipeNotes: 10_000,
  stepNotes: 2_000,
  tags: 20,
  tagLength: 40,
} as const;

const cap = (value: string, max: number): string => Array.from(value).slice(0, max).join('');

/** Single-line text: unsafe characters out, whitespace collapsed, trimmed, capped. */
export function cleanName(value: string, max: number): string {
  return cap(
    value.replace(SPACE_LIKE, ' ').replace(NOT_ALLOWED_INLINE, '').replace(/\s+/g, ' ').trim(),
    max,
  );
}

/** Cuts to `max` UTF-16 units without leaving half of a surrogate pair. */
function capUnits(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

/**
 * Multi-line text: unsafe characters out, line breaks kept, capped. Notes are capped in UTF-16
 * units, the unit the text input's `maxLength` and the backup schema both count, so a note the
 * editor accepts always exports (RN-09 follow-up; names stay in code points, well under the
 * schema's 200).
 */
export function cleanNotes(value: string, max: number): string {
  return capUnits(value.replace(NOT_ALLOWED_NOTES, ''), max);
}
