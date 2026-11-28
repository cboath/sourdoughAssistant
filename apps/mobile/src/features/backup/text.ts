/**
 * Plain-text recipe card: export, and a best-effort import of OUR OWN grammar only (ADR 0012).
 * Free-form text from the web is not supported in v1.
 *
 * ```
 * Country loaf
 * Yield: 2 loaves
 * Dough weight: 900 g per loaf
 * Tags: sourdough, weekend
 *
 * Ingredients
 * 450 g Bread flour (flour)
 * 100 g Starter (levain 100%)
 *
 * Steps
 * 1. Feed starter: 8 h (6 h–10 h)
 *
 * Notes
 * Free text.
 * ```
 *
 * ReDoS: the parser works line by line, after the 64 KB / 500 line / 500 character caps. Every
 * regex is anchored with no nested or overlapping quantifiers, and the rest is hand-rolled
 * tokenizing, so time is linear in the input (unit tests run pathological lines under a limit).
 */
import { GRAMS_PER_UNIT } from '@sourdough/core';
import type { IngredientRole, StepKind } from '../../db/types';
import { cleanName as cleanCodePoints, cleanNotes } from '../../lib/sanitize';
import { MAX_BYTES, TEXT_LIMITS, utf8ByteLength } from './limits';
import type { ParsedIngredient, ParsedRecipe, ParsedStep } from './recipeFile';

export interface SkippedLine {
  /** 1-based line number in the file. */
  line: number;
  /** The line, sanitized and cut to 80 characters. Shown to the user only, never logged. */
  text: string;
}

export interface TextParseResult {
  recipe: ParsedRecipe | null;
  skipped: SkippedLine[];
}

/** True when the text is within the caps (checked before any parsing). */
export function textWithinCaps(text: string): boolean {
  if (utf8ByteLength(text) > MAX_BYTES.text) return false;
  // A final line break ends the last line; it does not start another.
  const lines = text.replace(/(?:\r\n|\n|\r)$/, '').split(/\r\n|\n|\r/);
  if (lines.length > TEXT_LIMITS.lines) return false;
  return lines.every((line) => line.length <= TEXT_LIMITS.lineChars);
}

// Export ---------------------------------------------------------------------------------------

const trimNumber = (n: number) => String(Math.round(n * 100) / 100);

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export function renderRecipeText(recipe: ParsedRecipe): string {
  const out: string[] = [recipe.name];
  out.push(`Yield: ${recipe.yieldLoaves} ${recipe.yieldLoaves === 1 ? 'loaf' : 'loaves'}`);
  if (recipe.doughWeightG !== null) out.push(`Dough weight: ${recipe.doughWeightG} g per loaf`);
  if (recipe.tags.length > 0) out.push(`Tags: ${recipe.tags.join(', ')}`);
  out.push('', 'Ingredients');
  for (const line of recipe.ingredients) {
    const role =
      line.role === 'levain' ? `levain ${trimNumber(line.levainHydrationPct ?? 100)}%` : line.role;
    out.push(`${trimNumber(line.amountG)} g ${line.name} (${role})`);
  }
  out.push('', 'Steps');
  recipe.steps.forEach((step, i) => {
    const range =
      step.minMin === step.durationMin && step.maxMin === step.durationMin
        ? ''
        : ` (${formatDuration(step.minMin)}–${formatDuration(step.maxMin)})`;
    out.push(`${i + 1}. ${step.name}: ${formatDuration(step.durationMin)}${range}`);
  });
  if (recipe.notes.trim() !== '') out.push('', 'Notes', ...recipe.notes.split('\n'));
  return `${out.join('\n')}\n`;
}

// Import ---------------------------------------------------------------------------------------

const NUMBER = /^\d{1,7}(?:[.,]\d{1,3})?$/;
const WHOLE = /^\d{1,5}$/;
const NUMBER_WITH_UNIT = /^(\d{1,5})([a-z]{1,8})$/;
const STEP_NUMBER = /^\d{1,3}[.)]\s/;
const ROLES: readonly IngredientRole[] = ['flour', 'water', 'salt', 'inclusion', 'other'];
const MASS_UNITS = ['g', 'kg', 'oz', 'lb'] as const;
type MassUnit = (typeof MASS_UNITS)[number];

const asNumber = (token: string): number => Number(token.replace(',', '.'));
const words = (value: string): string[] => value.split(/\s+/).filter((w) => w !== '');

/** `8 h`, `45 min`, `1 h 30 min`, `8h`: whole hours and minutes only. Null when it isn't one. */
export function parseDuration(value: string): number | null {
  const tokens = words(value.toLowerCase());
  if (tokens.length === 0 || tokens.length > 4) return null;
  let minutes = 0;
  let seen = 0;
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i] as string;
    let amount: number;
    let unit: string;
    const glued = NUMBER_WITH_UNIT.exec(token);
    if (glued) {
      amount = Number(glued[1]);
      unit = glued[2] as string;
    } else if (WHOLE.test(token) && i + 1 < tokens.length) {
      amount = Number(token);
      unit = tokens[(i += 1)] as string;
    } else return null;
    if (unit === 'h' || unit === 'hr' || unit === 'hrs' || unit === 'hour' || unit === 'hours')
      minutes += amount * 60;
    else if (
      unit === 'm' ||
      unit === 'min' ||
      unit === 'mins' ||
      unit === 'minute' ||
      unit === 'minutes'
    )
      minutes += amount;
    else return null;
    seen += 1;
  }
  return seen > 0 && minutes >= 1 && minutes <= 10080 ? minutes : null;
}

function inferRole(name: string): IngredientRole {
  const lower = name.toLowerCase();
  if (lower.includes('flour')) return 'flour';
  if (lower === 'water') return 'water';
  if (lower.includes('salt')) return 'salt';
  if (lower.includes('starter') || lower.includes('levain')) return 'levain';
  return 'other';
}

function inferKind(name: string): StepKind {
  const lower = name.toLowerCase();
  if (lower.includes('preheat')) return 'preheat';
  if (lower.includes('fold')) return 'fold';
  if (lower.includes('feed')) return 'feed';
  if (lower.includes('cold') || lower.includes('fridge') || lower.includes('retard'))
    return 'coldProof';
  if (lower.includes('proof')) return 'proof';
  if (lower.includes('bulk')) return 'bulk';
  if (lower.includes('shape')) return 'shape';
  if (lower.includes('mix') || lower.includes('autolyse')) return 'mix';
  if (lower.includes('bake')) return 'bake';
  if (lower.includes('cool')) return 'cool';
  return 'other';
}

/** Single-line text capped in the unit the schema counts (UTF-16 units), not code points. */
const cleanName = (value: string, max: number): string =>
  capUnits(cleanCodePoints(value, max), max).trim();

/** Cuts to `max` UTF-16 units without leaving half of a surrogate pair. */
function capUnits(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

function parseIngredient(line: string): ParsedIngredient | null {
  const tokens = words(line);
  const amountToken = tokens[0];
  const unitToken = tokens[1]?.toLowerCase();
  if (!amountToken || !unitToken || !NUMBER.test(amountToken)) return null;
  if (!(MASS_UNITS as readonly string[]).includes(unitToken)) return null;
  const unit = unitToken as MassUnit;
  const amount = asNumber(amountToken);
  let rest = tokens.slice(2).join(' ');
  let role: IngredientRole | null = null;
  let hydration: number | null = null;
  if (rest.endsWith(')')) {
    const open = rest.lastIndexOf('(');
    if (open < 0) return null;
    const inner = words(rest.slice(open + 1, -1).toLowerCase());
    rest = rest.slice(0, open).trim();
    const word = inner[0];
    if (word === 'levain') {
      role = 'levain';
      const pct = inner[1];
      if (inner.length > 2) return null;
      if (pct !== undefined) {
        if (!pct.endsWith('%') || !NUMBER.test(pct.slice(0, -1))) return null;
        hydration = asNumber(pct.slice(0, -1));
      }
    } else if (inner.length === 1 && word && (ROLES as readonly string[]).includes(word)) {
      role = word as IngredientRole;
    } else return null;
  }
  const name = cleanName(rest, 200);
  if (name === '') return null;
  const finalRole = role ?? inferRole(name);
  if (finalRole === 'levain' && (hydration === null || hydration < 20 || hydration > 300)) {
    if (hydration !== null) return null;
    hydration = 100;
  }
  const grams = amount * GRAMS_PER_UNIT[unit];
  if (!Number.isFinite(grams) || grams > 50_000) return null;
  return {
    name,
    role: finalRole,
    amountG: Math.round(grams * 1000) / 1000,
    entryAmount: amount,
    entryUnit: unit,
    levainHydrationPct: finalRole === 'levain' ? hydration : null,
    pantry: null,
  };
}

function parseStep(line: string, ref: string): ParsedStep | null {
  const body = STEP_NUMBER.test(line) ? line.replace(/^\d{1,3}[.)]\s+/, '') : line;
  const colon = body.lastIndexOf(':');
  if (colon < 1) return null;
  const name = cleanName(body.slice(0, colon), 200);
  let rest = body.slice(colon + 1).trim();
  if (name === '' || rest === '') return null;
  let range: [number, number] | null = null;
  if (rest.endsWith(')')) {
    const open = rest.lastIndexOf('(');
    if (open < 0) return null;
    const inner = rest.slice(open + 1, -1);
    rest = rest.slice(0, open).trim();
    const dash = inner.search(/[–—-]/);
    if (dash < 1) return null;
    const lo = parseDuration(inner.slice(0, dash));
    const hi = parseDuration(inner.slice(dash + 1));
    if (lo === null || hi === null) return null;
    range = [lo, hi];
  }
  const duration = parseDuration(rest);
  if (duration === null) return null;
  const [min, max] = range ?? [duration, duration];
  if (!(min <= duration && duration <= max)) return null;
  return {
    ref,
    name,
    kind: inferKind(name),
    durationMin: duration,
    minMin: min,
    maxMin: max,
    tempSensitive: false,
    anchor: { type: 'sequential' },
    folds: null,
    notify: true,
    notes: '',
  };
}

type Section = 'head' | 'ingredients' | 'steps' | 'notes';

function headerOf(line: string): Section | null {
  const word = line.toLowerCase().replace(/:$/, '');
  if (word === 'ingredients') return 'ingredients';
  if (word === 'steps') return 'steps';
  if (word === 'notes') return 'notes';
  return null;
}

/** Caller checks `textWithinCaps` first. A recipe needs a name and at least one parsed line. */
export function parseRecipeText(text: string): TextParseResult {
  const rawLines = text.split(/\r\n|\n|\r/);
  const skipped: SkippedLine[] = [];
  const noteLines: string[] = [];
  const recipe: ParsedRecipe = {
    name: '',
    notes: '',
    yieldLoaves: 1,
    doughWeightG: null,
    tags: [],
    ingredients: [],
    steps: [],
  };
  let section: Section = 'head';

  rawLines.forEach((raw, index) => {
    const line = cleanName(raw, TEXT_LIMITS.lineChars);
    if (section === 'notes') {
      noteLines.push(cleanNotes(raw, TEXT_LIMITS.lineChars).trimEnd());
      return;
    }
    if (line === '') return;
    const header = headerOf(line);
    if (header) {
      section = header;
      return;
    }
    const skip = () =>
      skipped.push({ line: index + 1, text: Array.from(line).slice(0, 80).join('') });
    if (section === 'head') {
      const lower = line.toLowerCase();
      if (recipe.name === '') {
        recipe.name = cleanName(line, 200);
      } else if (lower.startsWith('yield:')) {
        const n = words(line.slice(6))[0];
        if (n && WHOLE.test(n) && Number(n) >= 1 && Number(n) <= 50) recipe.yieldLoaves = Number(n);
      } else if (lower.startsWith('dough weight:')) {
        const n = words(line.slice(13))[0];
        if (n && NUMBER.test(n) && asNumber(n) >= 50 && asNumber(n) <= 20_000)
          recipe.doughWeightG = Math.round(asNumber(n));
      } else if (lower.startsWith('tags:')) {
        recipe.tags = line
          .slice(5)
          .split(',')
          .map((tag) => cleanName(tag, 40))
          .filter((tag) => tag !== '')
          .slice(0, 20);
      }
      return;
    }
    if (section === 'ingredients') {
      const parsed = parseIngredient(line);
      if (parsed) recipe.ingredients.push(parsed);
      else skip();
      return;
    }
    const parsedStep = parseStep(line, `s${recipe.steps.length + 1}`);
    if (parsedStep) recipe.steps.push(parsedStep);
    else skip();
  });

  // The schema counts UTF-16 units, so the notes are cut in the same unit (SEC-RN09-02c).
  recipe.notes = capUnits(cleanNotes(noteLines.join('\n').trim(), 10_000), 10_000);
  const usable = recipe.name !== '' && (recipe.ingredients.length > 0 || recipe.steps.length > 0);
  return { recipe: usable ? recipe : null, skipped };
}
