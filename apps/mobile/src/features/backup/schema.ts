/**
 * Strict Zod schemas for the backup and single-recipe files (ADR 0012 step 4, SEC-01 M4).
 *
 * Rules, all enforced here and never relaxed by the importer:
 * - Every object is `strictObject`, fully specified. No `z.any`, `z.unknown`, `z.record`,
 *   `.passthrough()` or `.loose()`, so an unknown key is an error and nothing is carried through.
 * - Numbers are finite; integers are safe integers. Ranges and enums mirror the DB CHECKs
 *   (migration 0001); package prices and sizes reuse the SEC-M3-01 pantry bounds.
 * - Text is capped at the DB limit, then cleaned with the shared sanitizer (control, bidi and
 *   invisible characters out) and must still be non-empty where the DB requires it.
 * - The app only ever uses the parsed OUTPUT. The raw object is never spread or assigned.
 * - Custom issues carry a static code as the message (`issueCode` maps them); nothing the file
 *   said is ever echoed into an error.
 */
import { GRAMS_PER_UNIT, ML_PER_UNIT, unitDimension, type Unit } from '@sourdough/core';
import { z } from 'zod';
import { cleanName, cleanNotes } from '../../lib/sanitize';
import {
  FORMAT,
  MAX_PRICE_CENTS,
  MAX_SIZE_BASE,
  MAX_SIZE_COUNT,
  MAX_SIZE_DECIMALS,
  MIN_SIZE_BASE,
  PARENT_CAPS,
  ROW_CAPS,
} from './limits';

// Primitives -----------------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;
const CURRENCY = /^[A-Z]{3}$/;
const IANA_ZONE = /^[A-Za-z0-9_+\-/]{1,64}$/;

// Lower-cased on the way in, so two ids that differ only by case are caught as duplicates (QA06-02).
const id = z
  .string()
  .regex(UUID)
  .transform((value) => value.toLowerCase());
const iso = z.iso.datetime();
const localDate = z.string().regex(LOCAL_DATE);
const bool = z.boolean();
const int = (min: number, max: number) => z.number().int().min(min).max(max);
const real = (min: number, max: number) => z.number().min(min).max(max);
const currency = z.string().regex(CURRENCY);

/** Single-line text: capped, cleaned, and still non-empty. */
const name = (max = 200) =>
  z
    .string()
    .max(max)
    .transform((value) => cleanName(value, max))
    .pipe(z.string().min(1));
/** Optional single-line text (a store, a tag): may end up empty. */
const text = (max: number) =>
  z
    .string()
    .max(max)
    .transform((value) => cleanName(value, max));
const notes = (max: number) =>
  z
    .string()
    .max(max)
    .transform((value) => cleanNotes(value, max));
const seedKey = z.string().min(1).max(100);
/** Step keys end up in notification ids, so only the characters the planner itself produces (SEC-RN09-06). */
const stepKey = z.string().regex(/^[A-Za-z0-9:_-]{1,200}$/);

export const UNITS = [
  'g',
  'kg',
  'oz',
  'lb',
  'ml',
  'l',
  'tsp',
  'tbsp',
  'cup',
  'floz',
  'qt',
  'gal',
  'each',
] as const satisfies readonly Unit[];
const unit = z.enum(UNITS);
const role = z.enum(['flour', 'water', 'salt', 'levain', 'inclusion', 'other']);
const category = z.enum([
  'flour',
  'water',
  'salt',
  'starter',
  'sweetener',
  'fat',
  'dairy',
  'yeast',
  'inclusion',
  'other',
]);
const stepKind = z.enum([
  'feed',
  'mix',
  'fold',
  'bulk',
  'shape',
  'proof',
  'coldProof',
  'preheat',
  'bake',
  'cool',
  'other',
]);
const align = z.enum(['endsAtStart', 'startsAtStart', 'endsAtEnd']);

/** A custom issue with a static code (never file content). */
const custom = (ctx: z.RefinementCtx, code: string, path: Array<string | number> = []) =>
  ctx.addIssue({ code: 'custom', message: code, path });

// Price bounds (SEC-M3-01) ---------------------------------------------------------------------

function sizeInBase(size: number, unitName: Unit): number {
  const dim = unitDimension(unitName);
  if (dim === 'mass') return size * GRAMS_PER_UNIT[unitName as keyof typeof GRAMS_PER_UNIT];
  if (dim === 'volume') return size * ML_PER_UNIT[unitName as keyof typeof ML_PER_UNIT];
  return size;
}

/** True when the size is between the smallest and largest package the pantry editor accepts. */
export function packageSizeOk(size: number, unitName: Unit): boolean {
  if (!Number.isFinite(size) || size <= 0) return false;
  const scaled = size * 10 ** MAX_SIZE_DECIMALS;
  if (Math.abs(scaled - Math.round(scaled)) > 1e-6) return false;
  const base = sizeInBase(size, unitName);
  if (base < MIN_SIZE_BASE) return false;
  return unitDimension(unitName) === 'count' ? size <= MAX_SIZE_COUNT : base <= MAX_SIZE_BASE;
}

const packagePrice = int(0, MAX_PRICE_CENTS);
const packageSize = z.number().positive();

function refinePackage(
  value: {
    packagePriceCents: number | null;
    packageSize: number | null;
    packageUnit: Unit | null;
  },
  ctx: z.RefinementCtx,
): void {
  const set = [value.packagePriceCents, value.packageSize, value.packageUnit].filter(
    (v) => v !== null,
  ).length;
  if (set !== 0 && set !== 3) custom(ctx, 'price_incomplete');
  else if (set === 3 && !packageSizeOk(value.packageSize as number, value.packageUnit as Unit)) {
    custom(ctx, 'package_size_out_of_range', ['packageSize']);
  }
}

const gramsPerCup = real(0.001, 100_000);
const gramsPerEach = real(0.001, 100_000);

// Steps ----------------------------------------------------------------------------------------

const anchor = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('sequential') }),
  z.strictObject({
    type: z.literal('alongside'),
    stepId: id,
    align,
    offsetMin: int(-1440, 1440).optional(),
  }),
]);
const folds = z.strictObject({ count: int(1, 12), intervalMin: int(5, 180) }).nullable();

const stepShape = {
  id,
  name: name(),
  kind: stepKind,
  durationMin: int(1, 10080),
  minMin: int(1, 10080),
  maxMin: int(1, 10080),
  tempSensitive: bool,
  anchor,
  folds,
  notify: bool,
};

interface StepTimingFields {
  durationMin: number;
  minMin: number;
  maxMin: number;
  folds: { count: number; intervalMin: number } | null;
}

/** DB CHECKs on `step`: 0 < min <= duration <= max, and a fold step's duration is derived (ADR 0010). */
function refineStepTiming(value: StepTimingFields, ctx: z.RefinementCtx): void {
  if (!(value.minMin <= value.durationMin && value.durationMin <= value.maxMin)) {
    custom(ctx, 'range_invalid');
  }
  if (value.folds) {
    const derived = value.folds.count * value.folds.intervalMin;
    if (value.durationMin !== derived || value.minMin !== derived || value.maxMin !== derived) {
      custom(ctx, 'fold_duration_mismatch');
    }
  }
}

export const stepTemplateSchema = z.strictObject(stepShape).superRefine(refineStepTiming);

const recipeStepSchema = z
  .strictObject({
    ...stepShape,
    recipeId: id,
    position: int(0, ROW_CAPS.steps),
    notes: notes(2_000),
    createdAt: iso,
    updatedAt: iso,
  })
  .superRefine(refineStepTiming);

// Settings -------------------------------------------------------------------------------------

export const settingsSchema = z.strictObject({
  id: z.literal('settings'),
  unitSystem: z.enum(['metric', 'us']),
  temperatureUnit: z.enum(['C', 'F']),
  quietHoursEnabled: bool,
  quietStartMin: int(0, 1439),
  quietEndMin: int(0, 1439),
  ovenCapacity: int(1, 12),
  reheatGapMin: int(0, 120),
  markupBps: int(0, 1_000_000),
  sellRoundingCents: int(0, 10_000),
  headsUpMin: int(0, 120),
  keepAwakeDefault: bool,
  currencyOverride: currency.nullable(),
  onboardingCompletedAt: iso.nullable(),
  createdAt: iso,
  updatedAt: iso,
});

// Pantry ---------------------------------------------------------------------------------------

const pantryItemSchema = z
  .strictObject({
    id,
    name: name(),
    category,
    packagePriceCents: packagePrice.nullable(),
    packageSize: packageSize.nullable(),
    packageUnit: unit.nullable(),
    gramsPerCup: gramsPerCup.nullable(),
    gramsPerEach: gramsPerEach.nullable(),
    store: text(200).nullable(),
    pricedAt: localDate.nullable(),
    seedKey: seedKey.nullable(),
    createdAt: iso,
    updatedAt: iso,
    /** Archived items stay in a backup only while a live recipe line points at them. */
    deletedAt: iso.nullable(),
  })
  .superRefine(refinePackage);

const priceHistorySchema = z
  .strictObject({
    id,
    pantryItemId: id,
    packagePriceCents: packagePrice,
    packageSize,
    packageUnit: unit,
    store: text(200).nullable(),
    pricedAt: localDate,
    createdAt: iso,
    updatedAt: iso,
  })
  .superRefine(refinePackage);

// Recipes --------------------------------------------------------------------------------------

const tags = z.array(name(40)).max(20);
const yieldLoaves = int(1, 50);
const doughWeightG = int(1, 1_000_000).nullable();
/** The editor's bounds (SEC-RN09-10): 50 g to 20 kg per loaf. */
const recipeDoughWeightG = int(50, 20_000).nullable();
/** The editor's largest ingredient line (`ingredientForm.ts`). */
const MAX_LINE_G = 50_000;

const recipeSchema = z.strictObject({
  id,
  name: name(),
  notes: notes(10_000),
  yieldLoaves,
  doughWeightG: recipeDoughWeightG,
  tags,
  favorite: bool,
  seedKey: seedKey.nullable(),
  createdAt: iso,
  updatedAt: iso,
});

const ingredientFields = {
  name: name(),
  role,
  amountG: real(0, MAX_LINE_G),
  entryAmount: real(0, 10_000_000).nullable(),
  entryUnit: unit.nullable(),
  levainHydrationPct: real(20, 300).nullable(),
};

/** DB CHECK: a levain line has a hydration and no other line does (ADR 0007). */
function refineLevain(
  value: { role: string; levainHydrationPct: number | null },
  ctx: z.RefinementCtx,
): void {
  if ((value.role === 'levain') !== (value.levainHydrationPct !== null)) {
    custom(ctx, 'levain_hydration_mismatch');
  }
}

const recipeIngredientSchema = z
  .strictObject({
    id,
    recipeId: id,
    pantryItemId: id.nullable(),
    position: int(0, ROW_CAPS.recipeIngredients),
    ...ingredientFields,
    createdAt: iso,
    updatedAt: iso,
  })
  .superRefine(refineLevain);

// Bakes ----------------------------------------------------------------------------------------

const recipeSnapshotSchema = z.strictObject({
  snapshotVersion: z.literal(1),
  recipe: z.strictObject({
    id,
    name: name(),
    yieldLoaves,
    doughWeightG,
    notes: notes(10_000),
  }),
  ingredients: z
    .array(
      z.strictObject({
        id,
        name: name(),
        role,
        amountG: real(0, 10_000_000),
        levainHydrationPct: real(20, 300).nullable(),
        pantry: z
          .strictObject({
            id,
            name: name(),
            packagePriceCents: packagePrice.nullable(),
            packageSize: packageSize.nullable(),
            packageUnit: unit.nullable(),
            gramsPerCup: gramsPerCup.nullable(),
            gramsPerEach: gramsPerEach.nullable(),
          })
          .superRefine(refinePackage)
          .nullable(),
      }),
    )
    .max(PARENT_CAPS.ingredientsPerRecipe),
  steps: z.array(stepTemplateSchema).max(PARENT_CAPS.stepsPerRecipe),
});

const conversionError = z.discriminatedUnion('code', [
  z.strictObject({ code: z.literal('missingDensity'), unit }),
  z.strictObject({ code: z.literal('missingEachWeight'), unit }),
  // `JSON.stringify` turns a non-finite amount into null.
  z.strictObject({ code: z.literal('invalidAmount'), amount: z.number().nullable() }),
]);

const cents = int(0, Number.MAX_SAFE_INTEGER);
const costSnapshotSchema = z.strictObject({
  snapshotVersion: z.literal(1),
  currencyCode: currency,
  computedAt: iso,
  breakdown: z.strictObject({
    lines: z
      .array(
        z.strictObject({
          lineId: id,
          name: name(),
          billedG: real(0, 1e12),
          costCents: cents.nullable(),
          belowOneCent: bool,
          sharePct: real(-1e9, 1e9).nullable(),
          status: z.enum(['priced', 'free', 'unpriced', 'conversionError']),
          conversionError: conversionError.optional(),
        }),
      )
      .max(PARENT_CAPS.breakdownLines),
    batchCents: cents,
    loaves: real(0, 1e6),
    perLoafCents: cents,
    complete: bool,
    incompleteLineIds: z.array(id).max(PARENT_CAPS.breakdownLines),
  }),
  sellPriceCents: cents.nullable(),
  markupBps: int(0, 1_000_000),
});

const bakeSchema = z.strictObject({
  id,
  status: z.enum(['scheduled', 'active', 'completed', 'cancelled']),
  mode: z.enum(['backward', 'forward']),
  requestedReadyAt: iso.nullable(),
  originalReadyAt: iso,
  plannedReadyAt: iso,
  timeZone: z.string().regex(IANA_ZONE),
  kitchenTempC: real(10, 40).nullable(),
  ovenCapacity: int(1, 12),
  reheatGapMin: int(0, 120),
  headsUpMin: int(0, 120),
  currencyCode: currency,
  ovenSlots: z
    .array(
      z.strictObject({
        index: int(1, 1000),
        startAt: iso,
        endAt: iso,
        loaves: z
          .array(z.strictObject({ bakeItemId: id, loaves: int(1, 50) }))
          .max(PARENT_CAPS.itemsPerBake),
      }),
    )
    .max(PARENT_CAPS.ovenSlots),
  notes: notes(10_000),
  startedAt: iso.nullable(),
  completedAt: iso.nullable(),
  cancelledAt: iso.nullable(),
  createdAt: iso,
  updatedAt: iso,
});

const bakeItemSchema = z.strictObject({
  id,
  bakeId: id,
  recipeId: id.nullable(),
  position: int(0, 1000),
  loaves: int(1, 50),
  scaleFactor: real(1e-6, 1e6),
  recipeSnapshot: recipeSnapshotSchema,
  costSnapshot: costSnapshotSchema.nullable(),
  createdAt: iso,
  updatedAt: iso,
});

const bakeStepSchema = z.strictObject({
  id,
  bakeId: id,
  bakeItemId: id.nullable(),
  stepKey,
  sourceStepId: stepKey.nullable(),
  slotIndex: int(1, 1000).nullable(),
  position: int(0, 1_000_000),
  name: name(),
  kind: stepKind,
  isAlongside: bool,
  durationMin: int(0, 525_600),
  durationSource: z.enum(['default', 'temperature', 'user', 'derived']),
  minMin: int(0, 525_600),
  maxMin: int(0, 525_600),
  originalPlannedStartAt: iso,
  plannedStartAt: iso,
  plannedEndAt: iso,
  actualStartAt: iso.nullable(),
  actualEndAt: iso.nullable(),
  status: z.enum(['pending', 'active', 'done', 'skipped']),
  inferredDone: bool,
  foldCount: int(0, 100).nullable(),
  foldIntervalMin: int(0, 1440).nullable(),
  foldsDone: int(0, 100),
  foldTimes: z.array(iso).max(100),
  notify: bool,
  createdAt: iso,
  updatedAt: iso,
});

// Full backup ----------------------------------------------------------------------------------

const countsSchema = z.strictObject({
  pantryItems: int(0, ROW_CAPS.pantryItems),
  priceHistory: int(0, ROW_CAPS.priceHistory),
  recipes: int(0, ROW_CAPS.recipes),
  recipeIngredients: int(0, ROW_CAPS.recipeIngredients),
  steps: int(0, ROW_CAPS.steps),
  bakes: int(0, ROW_CAPS.bakes),
  bakeItems: int(0, ROW_CAPS.bakeItems),
  bakeSteps: int(0, ROW_CAPS.bakeSteps),
});

/** One schema per table, so a file can be checked row by row and stop early (SEC-RN09-01). */
export const backupTableSchemas = {
  pantryItems: pantryItemSchema,
  priceHistory: priceHistorySchema,
  recipes: recipeSchema,
  recipeIngredients: recipeIngredientSchema,
  steps: recipeStepSchema,
  bakes: bakeSchema,
  bakeItems: bakeItemSchema,
  bakeSteps: bakeStepSchema,
} as const;
export type BackupTable = keyof typeof backupTableSchemas;

export const backupDataSchema = z.strictObject({
  settings: settingsSchema,
  pantryItems: z.array(pantryItemSchema).max(ROW_CAPS.pantryItems),
  priceHistory: z.array(priceHistorySchema).max(ROW_CAPS.priceHistory),
  recipes: z.array(recipeSchema).max(ROW_CAPS.recipes),
  recipeIngredients: z.array(recipeIngredientSchema).max(ROW_CAPS.recipeIngredients),
  steps: z.array(recipeStepSchema).max(ROW_CAPS.steps),
  bakes: z.array(bakeSchema).max(ROW_CAPS.bakes),
  bakeItems: z.array(bakeItemSchema).max(ROW_CAPS.bakeItems),
  bakeSteps: z.array(bakeStepSchema).max(ROW_CAPS.bakeSteps),
});

export const backupFileSchema = z.strictObject({
  format: z.literal(FORMAT.backup),
  formatVersion: z.literal(1),
  dbSchemaVersion: int(1, 10_000),
  exportedAt: iso,
  app: z.strictObject({
    version: z.string().min(1).max(32),
    build: z.string().max(32),
    platform: z.enum(['ios', 'android']),
  }),
  locale: z.strictObject({ currency, tag: z.string().min(2).max(35) }),
  counts: countsSchema,
  data: backupDataSchema,
  checksum: z.strictObject({ alg: z.literal('sha256'), value: z.string().regex(/^[0-9a-f]{64}$/) }),
});

/** The envelope without `data`, which `parseBackupFile` checks table by table. */
export const backupEnvelopeSchema = backupFileSchema.omit({ data: true });

export type BackupFile = z.output<typeof backupFileSchema>;
export type BackupData = z.output<typeof backupDataSchema>;
export type BackupCounts = z.output<typeof countsSchema>;

// Single recipe file ---------------------------------------------------------------------------

const ref = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);

const recipeFileStep = z
  .strictObject({
    ref,
    position: int(0, PARENT_CAPS.stepsPerRecipe),
    name: name(),
    kind: stepKind,
    durationMin: int(1, 10080),
    minMin: int(1, 10080),
    maxMin: int(1, 10080),
    tempSensitive: bool,
    anchor: z.discriminatedUnion('type', [
      z.strictObject({ type: z.literal('sequential') }),
      z.strictObject({
        type: z.literal('alongside'),
        ref,
        align,
        offsetMin: int(-1440, 1440).optional(),
      }),
    ]),
    folds,
    notify: bool,
    notes: notes(2_000).optional(),
  })
  .superRefine(refineStepTiming);

const recipeFileIngredient = z
  .strictObject({
    position: int(0, PARENT_CAPS.ingredientsPerRecipe),
    ...ingredientFields,
    pantry: z
      .strictObject({
        name: name(),
        category,
        gramsPerCup: gramsPerCup.nullable(),
        gramsPerEach: gramsPerEach.nullable(),
        /** Omitted unless the exporter's "Include prices" was on. */
        price: z
          .strictObject({
            packagePriceCents: packagePrice,
            packageSize,
            packageUnit: unit,
            currency,
          })
          .superRefine(refinePackage)
          .optional(),
      })
      .nullable()
      .optional(),
  })
  .superRefine(refineLevain);

export const recipeFileSchema = z.strictObject({
  format: z.literal(FORMAT.recipe),
  formatVersion: z.literal(1),
  recipe: z.strictObject({
    name: name(),
    notes: notes(10_000),
    yieldLoaves,
    doughWeightG: recipeDoughWeightG,
    tags,
  }),
  ingredients: z.array(recipeFileIngredient).max(PARENT_CAPS.ingredientsPerRecipe),
  steps: z.array(recipeFileStep).max(PARENT_CAPS.stepsPerRecipe),
});

export type RecipeFile = z.output<typeof recipeFileSchema>;

// Error codes ----------------------------------------------------------------------------------

export interface IssueDetail {
  /** Dotted path with array indexes, for example `data.recipes[3].name`. */
  path: string;
  /** A static code, for example `too_big` or `levain_hydration_mismatch`. Never file content. */
  code: string;
}

export function formatPath(path: ReadonlyArray<PropertyKey>): string {
  let out = '';
  for (const part of path) {
    if (typeof part === 'number') out += `[${part}]`;
    else if (typeof part === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(part))
      out += out ? `.${part}` : part;
    else out += out ? '.?' : '?';
  }
  return out || '(file)';
}

/** Maps Zod issues to path and code only. Custom issues already carry a static code. */
export function issueDetails(error: z.ZodError): IssueDetail[] {
  return error.issues.map((issue) => ({
    path: formatPath(issue.path),
    code: issue.code === 'custom' ? issue.message : issue.code,
  }));
}
