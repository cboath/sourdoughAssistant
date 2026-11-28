/**
 * In-memory integrity checks on a schema-valid backup (ADR 0012 step 5, SEC-01 M4): unique ids,
 * references, step anchors, core `validateSteps` on every recipe and bake-item snapshot, and the
 * counts cross-check. Pure, so it runs in Node tests. Issues carry a path and a static code only.
 */
import { validateSteps, type StepTemplate } from '@sourdough/core';
import { PARENT_CAPS } from './limits';
import type { BackupData, BackupCounts, IssueDetail } from './schema';

const MAX_ISSUES = 50;

class Issues {
  readonly list: IssueDetail[] = [];
  add(path: string, code: string): void {
    if (this.list.length < MAX_ISSUES) this.list.push({ path, code });
  }
  get full(): boolean {
    return this.list.length >= MAX_ISSUES;
  }
}

function checkUnique(rows: ReadonlyArray<{ id: string }>, table: string, out: Issues) {
  const seen = new Set<string>();
  rows.forEach((row, index) => {
    if (seen.has(row.id)) out.add(`data.${table}[${index}].id`, 'duplicate_id');
    seen.add(row.id);
  });
}

function checkSeedKeys(
  rows: ReadonlyArray<{ seedKey: string | null }>,
  table: string,
  out: Issues,
) {
  const seen = new Set<string>();
  rows.forEach((row, index) => {
    if (row.seedKey === null) return;
    if (seen.has(row.seedKey)) out.add(`data.${table}[${index}].seedKey`, 'duplicate_seed_key');
    seen.add(row.seedKey);
  });
}

/** The counts the file claims, computed from the arrays it actually holds. */
export function countsOf(data: BackupData): BackupCounts {
  return {
    pantryItems: data.pantryItems.length,
    priceHistory: data.priceHistory.length,
    recipes: data.recipes.length,
    recipeIngredients: data.recipeIngredients.length,
    steps: data.steps.length,
    bakes: data.bakes.length,
    bakeItems: data.bakeItems.length,
    bakeSteps: data.bakeSteps.length,
  };
}

const toTemplate = (s: {
  id: string;
  name: string;
  kind: StepTemplate['kind'];
  durationMin: number;
  minMin: number;
  maxMin: number;
  tempSensitive: boolean;
  anchor: StepTemplate['anchor'];
  folds: StepTemplate['folds'];
  notify: boolean;
}): StepTemplate => ({
  id: s.id,
  name: s.name,
  kind: s.kind,
  durationMin: s.durationMin,
  minMin: s.minMin,
  maxMin: s.maxMin,
  tempSensitive: s.tempSensitive,
  anchor: s.anchor,
  folds: s.folds,
  notify: s.notify,
});

/** Returns every problem found, at most 50. An empty list means the file is consistent. */
export function checkBackupIntegrity(data: BackupData, claimedCounts: BackupCounts): IssueDetail[] {
  const out = new Issues();

  // Counts: the file's own claim is only cross-checked, never displayed (threat model M4).
  const actual = countsOf(data);
  for (const key of Object.keys(actual) as Array<keyof BackupCounts>) {
    if (actual[key] !== claimedCounts[key]) out.add(`counts.${key}`, 'counts_mismatch');
  }

  const tables = [
    'pantryItems',
    'priceHistory',
    'recipes',
    'recipeIngredients',
    'steps',
    'bakes',
    'bakeItems',
    'bakeSteps',
  ] as const;
  for (const table of tables) checkUnique(data[table], table, out);
  checkSeedKeys(data.pantryItems, 'pantryItems', out);
  checkSeedKeys(data.recipes, 'recipes', out);

  const pantryIds = new Set(data.pantryItems.map((p) => p.id));
  const recipeIds = new Set(data.recipes.map((r) => r.id));
  const stepById = new Map(data.steps.map((s) => [s.id, s]));
  const bakeIds = new Set(data.bakes.map((b) => b.id));
  const itemById = new Map(data.bakeItems.map((i) => [i.id, i]));

  data.priceHistory.forEach((row, i) => {
    if (!pantryIds.has(row.pantryItemId))
      out.add(`data.priceHistory[${i}].pantryItemId`, 'missing_reference');
  });

  const perRecipeIngredients = new Map<string, number>();
  data.recipeIngredients.forEach((row, i) => {
    if (!recipeIds.has(row.recipeId))
      out.add(`data.recipeIngredients[${i}].recipeId`, 'missing_reference');
    if (row.pantryItemId !== null && !pantryIds.has(row.pantryItemId))
      out.add(`data.recipeIngredients[${i}].pantryItemId`, 'missing_reference');
    const n = (perRecipeIngredients.get(row.recipeId) ?? 0) + 1;
    perRecipeIngredients.set(row.recipeId, n);
    if (n === PARENT_CAPS.ingredientsPerRecipe + 1)
      out.add(`data.recipeIngredients[${i}].recipeId`, 'too_many_ingredients');
  });

  // Steps: anchors stay inside one recipe; a step may not exceed the per-recipe cap (SEC-M45-09).
  const stepsByRecipe = new Map<string, typeof data.steps>();
  data.steps.forEach((row, i) => {
    if (!recipeIds.has(row.recipeId)) out.add(`data.steps[${i}].recipeId`, 'missing_reference');
    if (row.anchor.type === 'alongside') {
      const target = stepById.get(row.anchor.stepId);
      if (!target) out.add(`data.steps[${i}].anchor`, 'missing_reference');
      else if (target.recipeId !== row.recipeId)
        out.add(`data.steps[${i}].anchor`, 'anchor_cross_recipe');
    }
    const list = stepsByRecipe.get(row.recipeId) ?? [];
    list.push(row);
    stepsByRecipe.set(row.recipeId, list);
    if (list.length === PARENT_CAPS.stepsPerRecipe + 1)
      out.add(`data.steps[${i}].recipeId`, 'too_many_steps');
  });
  if (!out.full) {
    for (const [recipeId, list] of stepsByRecipe) {
      if (!recipeIds.has(recipeId)) continue;
      const ordered = [...list].sort((a, b) => a.position - b.position);
      const result = validateSteps(ordered.map(toTemplate));
      if (!result.ok) {
        const first = result.error[0];
        out.add('data.steps', `steps_${first ? first.code : 'invalid'}`);
      }
    }
  }

  // Bakes ---------------------------------------------------------------------------------------
  let open = 0;
  data.bakes.forEach((row) => {
    if (row.status === 'scheduled' || row.status === 'active') open += 1;
  });
  if (open > PARENT_CAPS.openBakes) out.add('data.bakes', 'too_many_open_bakes');

  const itemsPerBake = new Map<string, number>();
  data.bakeItems.forEach((row, i) => {
    if (!bakeIds.has(row.bakeId)) out.add(`data.bakeItems[${i}].bakeId`, 'missing_reference');
    if (row.recipeId !== null && !recipeIds.has(row.recipeId))
      out.add(`data.bakeItems[${i}].recipeId`, 'missing_reference');
    const n = (itemsPerBake.get(row.bakeId) ?? 0) + 1;
    itemsPerBake.set(row.bakeId, n);
    if (n === PARENT_CAPS.itemsPerBake + 1)
      out.add(`data.bakeItems[${i}].bakeId`, 'too_many_items');
    if (!out.full) {
      const snapshotSteps = row.recipeSnapshot.steps;
      if (snapshotSteps.length > 0) {
        const result = validateSteps(snapshotSteps.map(toTemplate));
        if (!result.ok) {
          const first = result.error[0];
          out.add(
            `data.bakeItems[${i}].recipeSnapshot.steps`,
            `steps_${first ? first.code : 'invalid'}`,
          );
        }
      }
    }
  });

  const stepsPerBake = new Map<string, number>();
  const stepKeys = new Set<string>();
  data.bakeSteps.forEach((row, i) => {
    if (!bakeIds.has(row.bakeId)) out.add(`data.bakeSteps[${i}].bakeId`, 'missing_reference');
    if (row.bakeItemId !== null) {
      const item = itemById.get(row.bakeItemId);
      if (!item) out.add(`data.bakeSteps[${i}].bakeItemId`, 'missing_reference');
      else if (item.bakeId !== row.bakeId) out.add(`data.bakeSteps[${i}].bakeItemId`, 'wrong_bake');
    }
    const key = `${row.bakeId}\u0000${row.stepKey}`;
    if (stepKeys.has(key)) out.add(`data.bakeSteps[${i}].stepKey`, 'duplicate_step_key');
    stepKeys.add(key);
    const n = (stepsPerBake.get(row.bakeId) ?? 0) + 1;
    stepsPerBake.set(row.bakeId, n);
    if (n === PARENT_CAPS.stepsPerBake + 1)
      out.add(`data.bakeSteps[${i}].bakeId`, 'too_many_steps');
  });

  return out.list;
}
