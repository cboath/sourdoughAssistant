/**
 * The single-recipe model shared by the JSON file, the plain-text card and the import preview
 * (ADR 0012). Everything here is pure: aggregates in, `RecipeFile`/`ParsedRecipe` out, and a
 * write plan with fresh ids for the import. Imports never reuse a file's ids (there are none).
 */
import { hydrationPct, validateSteps, type StepTemplate } from '@sourdough/core';
import type {
  AlongsideAlign,
  IngredientRole,
  NewPantryItem,
  NewRecipeAggregate,
  PantryCategory,
  PantryItem,
  RecipeAggregate,
  StepKind,
  Unit,
} from '../../db/types';
import { FORMAT, CURRENT_RECIPE_VERSION, PARENT_CAPS } from './limits';
import type { IssueDetail, RecipeFile } from './schema';

export interface ParsedPrice {
  packagePriceCents: number;
  packageSize: number;
  packageUnit: Unit;
  currency: string;
}

export interface ParsedPantry {
  name: string;
  category: PantryCategory;
  gramsPerCup: number | null;
  gramsPerEach: number | null;
  price: ParsedPrice | null;
}

export interface ParsedIngredient {
  name: string;
  role: IngredientRole;
  amountG: number;
  entryAmount: number | null;
  entryUnit: Unit | null;
  levainHydrationPct: number | null;
  /** Null for a line with no pantry detail (plain-text import, or an unlinked line). */
  pantry: ParsedPantry | null;
}

export type ParsedAnchor =
  | { type: 'sequential' }
  | { type: 'alongside'; ref: string; align: AlongsideAlign; offsetMin: number };

export interface ParsedStep {
  /** File-local reference, used by `alongside` anchors. */
  ref: string;
  name: string;
  kind: StepKind;
  durationMin: number;
  minMin: number;
  maxMin: number;
  tempSensitive: boolean;
  anchor: ParsedAnchor;
  folds: { count: number; intervalMin: number } | null;
  notify: boolean;
  notes: string;
}

export interface ParsedRecipe {
  name: string;
  notes: string;
  yieldLoaves: number;
  doughWeightG: number | null;
  tags: string[];
  ingredients: ParsedIngredient[];
  steps: ParsedStep[];
}

// Export ---------------------------------------------------------------------------------------

export function parsedFromAggregate(
  aggregate: RecipeAggregate,
  pantryById: ReadonlyMap<string, PantryItem>,
  options: { includePrices: boolean; currency: string },
): ParsedRecipe {
  const { recipe } = aggregate;
  const steps = [...aggregate.steps].sort((a, b) => a.position - b.position);
  const refOf = new Map(steps.map((s, i) => [s.id, `s${i + 1}`]));
  const ingredients = [...aggregate.ingredients].sort((a, b) => a.position - b.position);
  return {
    name: recipe.name,
    notes: recipe.notes,
    yieldLoaves: recipe.yieldLoaves,
    doughWeightG: recipe.doughWeightG,
    tags: recipe.tags,
    ingredients: ingredients.map((line) => {
      const item = line.pantryItemId ? pantryById.get(line.pantryItemId) : undefined;
      const priced =
        item &&
        options.includePrices &&
        item.packagePriceCents !== null &&
        item.packageSize !== null &&
        item.packageUnit !== null;
      return {
        name: line.name,
        role: line.role,
        amountG: line.amountG,
        entryAmount: line.entryAmount,
        entryUnit: line.entryUnit,
        levainHydrationPct: line.levainHydrationPct,
        pantry: item
          ? {
              name: item.name,
              category: item.category,
              gramsPerCup: item.gramsPerCup,
              gramsPerEach: item.gramsPerEach,
              price: priced
                ? {
                    packagePriceCents: item.packagePriceCents as number,
                    packageSize: item.packageSize as number,
                    packageUnit: item.packageUnit as Unit,
                    currency: options.currency,
                  }
                : null,
            }
          : null,
      };
    }),
    steps: steps.map((step, index) => ({
      ref: `s${index + 1}`,
      name: step.name,
      kind: step.kind,
      durationMin: step.durationMin,
      minMin: step.minMin,
      maxMin: step.maxMin,
      tempSensitive: step.tempSensitive,
      anchor:
        step.anchor.type === 'alongside'
          ? {
              type: 'alongside',
              ref: refOf.get(step.anchor.stepId) ?? 's1',
              align: step.anchor.align,
              offsetMin: step.anchor.offsetMin ?? 0,
            }
          : { type: 'sequential' },
      folds: step.folds,
      notify: step.notify,
      notes: step.notes,
    })),
  };
}

export function recipeFileOf(parsed: ParsedRecipe): RecipeFile {
  return {
    format: FORMAT.recipe,
    formatVersion: CURRENT_RECIPE_VERSION as 1,
    recipe: {
      name: parsed.name,
      notes: parsed.notes,
      yieldLoaves: parsed.yieldLoaves,
      doughWeightG: parsed.doughWeightG,
      tags: parsed.tags,
    },
    ingredients: parsed.ingredients.map((line, position) => ({
      position,
      name: line.name,
      role: line.role,
      amountG: line.amountG,
      entryAmount: line.entryAmount,
      entryUnit: line.entryUnit,
      levainHydrationPct: line.levainHydrationPct,
      pantry: line.pantry
        ? {
            name: line.pantry.name,
            category: line.pantry.category,
            gramsPerCup: line.pantry.gramsPerCup,
            gramsPerEach: line.pantry.gramsPerEach,
            ...(line.pantry.price ? { price: line.pantry.price } : {}),
          }
        : null,
    })),
    steps: parsed.steps.map((step, position) => ({
      ref: step.ref,
      position,
      name: step.name,
      kind: step.kind,
      durationMin: step.durationMin,
      minMin: step.minMin,
      maxMin: step.maxMin,
      tempSensitive: step.tempSensitive,
      anchor: step.anchor,
      folds: step.folds,
      notify: step.notify,
      notes: step.notes,
    })),
  };
}

// Import ---------------------------------------------------------------------------------------

export function parsedFromFile(file: RecipeFile): ParsedRecipe {
  return {
    name: file.recipe.name,
    notes: file.recipe.notes,
    yieldLoaves: file.recipe.yieldLoaves,
    doughWeightG: file.recipe.doughWeightG,
    tags: file.recipe.tags,
    ingredients: [...file.ingredients]
      .sort((a, b) => a.position - b.position)
      .map((line) => ({
        name: line.name,
        role: line.role,
        amountG: line.amountG,
        entryAmount: line.entryAmount,
        entryUnit: line.entryUnit,
        levainHydrationPct: line.levainHydrationPct,
        pantry: line.pantry
          ? {
              name: line.pantry.name,
              category: line.pantry.category,
              gramsPerCup: line.pantry.gramsPerCup,
              gramsPerEach: line.pantry.gramsPerEach,
              price: line.pantry.price ?? null,
            }
          : null,
      })),
    steps: [...file.steps]
      .sort((a, b) => a.position - b.position)
      .map((step) => ({
        ref: step.ref,
        name: step.name,
        kind: step.kind,
        durationMin: step.durationMin,
        minMin: step.minMin,
        maxMin: step.maxMin,
        tempSensitive: step.tempSensitive,
        anchor:
          step.anchor.type === 'alongside'
            ? {
                type: 'alongside',
                ref: step.anchor.ref,
                align: step.anchor.align,
                offsetMin: step.anchor.offsetMin ?? 0,
              }
            : { type: 'sequential' },
        folds: step.folds,
        notify: step.notify,
        notes: step.notes ?? '',
      })),
  };
}

/** File-local refs are unique and the steps pass core `validateSteps` (anchors, ranges, oven phase). */
export function checkParsedRecipe(parsed: ParsedRecipe): IssueDetail[] {
  const issues: IssueDetail[] = [];
  // The same per-recipe caps as a backup, on every import path (SEC-RN09-02b).
  if (parsed.steps.length > PARENT_CAPS.stepsPerRecipe)
    issues.push({ path: 'steps', code: 'too_many_steps' });
  if (parsed.ingredients.length > PARENT_CAPS.ingredientsPerRecipe)
    issues.push({ path: 'ingredients', code: 'too_many_ingredients' });
  if (issues.length > 0) return issues;
  const refs = new Set<string>();
  parsed.steps.forEach((step, i) => {
    if (refs.has(step.ref)) issues.push({ path: `steps[${i}].ref`, code: 'duplicate_ref' });
    refs.add(step.ref);
  });
  parsed.steps.forEach((step, i) => {
    if (step.anchor.type === 'alongside' && !refs.has(step.anchor.ref))
      issues.push({ path: `steps[${i}].anchor`, code: 'missing_reference' });
  });
  if (issues.length === 0 && parsed.steps.length > 0) {
    const result = validateSteps(toTemplates(parsed.steps));
    if (!result.ok) {
      const first = result.error[0];
      issues.push({ path: 'steps', code: `steps_${first ? first.code : 'invalid'}` });
    }
  }
  return issues;
}

const toTemplates = (steps: readonly ParsedStep[]): StepTemplate[] =>
  steps.map((s) => ({
    id: s.ref,
    name: s.name,
    kind: s.kind,
    durationMin: s.durationMin,
    minMin: s.minMin,
    maxMin: s.maxMin,
    tempSensitive: s.tempSensitive,
    anchor:
      s.anchor.type === 'alongside'
        ? {
            type: 'alongside',
            stepId: s.anchor.ref,
            align: s.anchor.align,
            offsetMin: s.anchor.offsetMin,
          }
        : { type: 'sequential' },
    folds: s.folds,
    notify: s.notify,
  }));

export interface ImportContext {
  /** Names of this phone's live recipes. */
  recipeNames: readonly string[];
  /** This phone's live pantry items. */
  pantry: readonly PantryItem[];
  /** The currency this phone's prices are in (override, else device). */
  currency: string;
  newId: () => string;
}

export interface PlannedLine {
  name: string;
  role: IngredientRole;
  amountG: number;
  entryAmount: number | null;
  entryUnit: Unit | null;
  /** `existing`: matched a pantry item by name. `new`: will be created. */
  match: 'existing' | 'new';
  /** New and without a price, so the line costs nothing until the user prices it. */
  unpriced: boolean;
}

export interface RecipeImportPlan {
  recipeId: string;
  /** The name it will be saved under. */
  name: string;
  /** The file's own name when it had to be changed to avoid a clash. */
  renamedFrom: string | null;
  lines: PlannedLine[];
  steps: ParsedStep[];
  newPantryCount: number;
  unpricedNewCount: number;
  /** A currency other than this phone's, when prices in the file were left out for it. */
  droppedPriceCurrency: string | null;
  hydrationPct: number | null;
  hasFlour: boolean;
  loaves: number;
  /** Total of the sequential steps' default durations, in minutes. */
  spanMin: number;
  pantryWrites: Array<{ id: string; input: NewPantryItem }>;
  aggregate: NewRecipeAggregate;
}

const key = (value: string) => value.trim().toLowerCase();

const CATEGORY_BY_ROLE: Record<IngredientRole, PantryCategory> = {
  flour: 'flour',
  water: 'water',
  salt: 'salt',
  levain: 'starter',
  inclusion: 'inclusion',
  other: 'other',
};

/** A free name: "Name (2)", "Name (3)", ... (DS-04 decision 11). The base is trimmed to stay under 200. */
export function uniqueRecipeName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map(key));
  if (!used.has(key(name))) return name;
  const base = Array.from(name).slice(0, 190).join('');
  for (let n = 2; n < 10_000; n += 1) {
    const candidate = `${base} (${n})`;
    if (!used.has(key(candidate))) return candidate;
  }
  return `${base} (${used.size + 1})`;
}

export function planRecipeImport(parsed: ParsedRecipe, ctx: ImportContext): RecipeImportPlan {
  const existing = new Map<string, PantryItem>();
  for (const item of ctx.pantry)
    if (!existing.has(key(item.name))) existing.set(key(item.name), item);

  const created = new Map<string, { id: string; input: NewPantryItem }>();
  let dropped: string | null = null;

  const lines: PlannedLine[] = [];
  const ingredientInputs: NewRecipeAggregate['ingredients'] = [];
  for (const line of parsed.ingredients) {
    const pantryName = line.pantry?.name ?? line.name;
    const k = key(pantryName);
    const found = existing.get(k);
    let pantryItemId: string;
    let match: PlannedLine['match'] = 'existing';
    let unpriced = false;
    if (found) {
      pantryItemId = found.id;
    } else {
      match = 'new';
      const made = created.get(k);
      if (made) {
        pantryItemId = made.id;
        unpriced = made.input.packagePriceCents == null;
      } else {
        const price = line.pantry?.price ?? null;
        const useful = price && price.currency === ctx.currency ? price : null;
        if (price && !useful) dropped = price.currency;
        const input: NewPantryItem = {
          name: pantryName,
          category: line.pantry?.category ?? CATEGORY_BY_ROLE[line.role],
          gramsPerCup: line.pantry?.gramsPerCup ?? null,
          gramsPerEach: line.pantry?.gramsPerEach ?? null,
          ...(useful
            ? {
                packagePriceCents: useful.packagePriceCents,
                packageSize: useful.packageSize,
                packageUnit: useful.packageUnit,
              }
            : {}),
        };
        const entry = { id: ctx.newId(), input };
        created.set(k, entry);
        pantryItemId = entry.id;
        unpriced = !useful;
      }
    }
    lines.push({
      name: line.name,
      role: line.role,
      amountG: line.amountG,
      entryAmount: line.entryAmount,
      entryUnit: line.entryUnit,
      match,
      unpriced,
    });
    ingredientInputs.push({
      id: ctx.newId(),
      pantryItemId,
      name: line.name,
      role: line.role,
      amountG: line.amountG,
      entryAmount: line.entryAmount,
      entryUnit: line.entryUnit,
      levainHydrationPct: line.levainHydrationPct,
    });
  }

  const stepIds = new Map(parsed.steps.map((s) => [s.ref, ctx.newId()]));
  const name = uniqueRecipeName(parsed.name, ctx.recipeNames);
  const aggregate: NewRecipeAggregate = {
    recipe: {
      name,
      notes: parsed.notes,
      yieldLoaves: parsed.yieldLoaves,
      doughWeightG: parsed.doughWeightG,
      tags: parsed.tags,
      favorite: false,
    },
    ingredients: ingredientInputs,
    steps: parsed.steps.map((s) => ({
      id: stepIds.get(s.ref) as string,
      name: s.name,
      kind: s.kind,
      durationMin: s.durationMin,
      minMin: s.minMin,
      maxMin: s.maxMin,
      tempSensitive: s.tempSensitive,
      anchor:
        s.anchor.type === 'alongside'
          ? {
              type: 'alongside' as const,
              stepId: stepIds.get(s.anchor.ref) as string,
              align: s.anchor.align,
              offsetMin: s.anchor.offsetMin,
            }
          : { type: 'sequential' as const },
      folds: s.folds,
      notify: s.notify,
      notes: s.notes,
    })),
  };

  const hydration = hydrationPct(
    parsed.ingredients.map((l, i) => ({
      id: String(i),
      name: l.name,
      role: l.role,
      amountG: l.amountG,
      levainHydrationPct: l.levainHydrationPct,
    })),
  );
  const pantryWrites = [...created.values()];
  return {
    recipeId: ctx.newId(),
    name,
    renamedFrom: name === parsed.name ? null : parsed.name,
    lines,
    steps: parsed.steps,
    newPantryCount: pantryWrites.length,
    unpricedNewCount: pantryWrites.filter((w) => w.input.packagePriceCents == null).length,
    droppedPriceCurrency: dropped,
    hydrationPct: hydration,
    hasFlour: parsed.ingredients.some((l) => l.role === 'flour' && l.amountG > 0),
    loaves: parsed.yieldLoaves,
    spanMin: parsed.steps
      .filter((s) => s.anchor.type === 'sequential')
      .reduce((total, s) => total + s.durationMin, 0),
    pantryWrites,
    aggregate,
  };
}
