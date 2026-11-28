/** SEC-RN09 fix loop: early stop on bad rows, nesting, key charset, caps on every path, the largest data the app can make. */
import { randomUUID } from 'node:crypto';
import { blankDraft, validateDraft } from '../../recipes/draft';
import type { TestDb } from '../../../db/test-utils';
import { createBackupFile } from '../export';
import { ImportError, validateBackupText, validateRecipeCard } from '../import';
import { PARENT_CAPS } from '../limits';
import { MAX_BAD_ROWS, MAX_ISSUES, parseBackupFile } from '../parse';
import { parseRecipeText, renderRecipeText } from '../text';
import { restoreBackup, safetyCopyOf, writeSafetyCopy, type AfterCommit } from '../restore';
import type { BackupFile } from '../schema';
import { createFakeEnv, makeBake, seededDb } from './support';

jest.setTimeout(60_000);

const noop: AfterCommit = {
  invalidate: () => undefined,
  reloadSettings: async () => undefined,
  reconcile: async () => undefined,
};

let goodText: string;
let env: ReturnType<typeof createFakeEnv>;
beforeAll(async () => {
  const db = await seededDb();
  await makeBake(db);
  env = createFakeEnv();
  goodText = (await createBackupFile(db.db, env)).text;
});

const withData = (mutate: (data: Record<string, unknown>) => void) => {
  const file = JSON.parse(goodText) as { data: Record<string, unknown> };
  mutate(file.data);
  return file as unknown as Record<string, unknown>;
};

describe('SEC-RN09-01: many bad rows stop early', () => {
  it('rejects 200k empty rows in bakeSteps in under 2 s with at most 50 issues', () => {
    const file = withData((d) => {
      d.bakeSteps = Array.from({ length: 200_000 }, () => ({}));
    });
    const started = Date.now();
    const result = parseBackupFile(file);
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.length).toBeLessThanOrEqual(MAX_ISSUES);
      expect(result.issues.length).toBeGreaterThan(0);
      expect(result.issues[0]?.path).toMatch(/^data\.bakeSteps\[0\]/);
    }
  });

  it('stops after 3 bad rows even when each row fails in many fields', () => {
    const file = withData((d) => {
      d.recipes = Array.from({ length: 10_000 }, () => ({ id: 1, name: 2, notes: 3 }));
    });
    const result = parseBackupFile(file);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const rows = new Set(result.issues.map((i) => i.path.match(/^data\.recipes\[(\d+)\]/)?.[1]));
      expect(rows.size).toBeLessThanOrEqual(MAX_BAD_ROWS);
    }
  });

  it('end to end through validateBackupText, with the size cap in play', async () => {
    const text = JSON.stringify(
      withData((d) => {
        d.bakeSteps = Array.from({ length: 200_000 }, () => ({}));
      }),
    );
    expect(text.length).toBeLessThan(1_000_000);
    const started = Date.now();
    const error = await validateBackupText(text, env.sha256).then(
      () => null,
      (e: unknown) => e as ImportError,
    );
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(error?.code).toBe('invalid');
    expect(error!.details.length + error!.moreCount).toBeLessThanOrEqual(MAX_ISSUES);
  });

  it('a table that is not an array, and an unknown table, are reported without a crash', () => {
    const file = withData((d) => {
      d.recipes = { a: 1 };
      d.extra = [];
    });
    const result = parseBackupFile(file);
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) {
      expect(result.issues).toContainEqual({ path: 'data.recipes', code: 'invalid_type' });
      expect(result.issues).toContainEqual({ path: 'data', code: 'unrecognized_keys' });
    }
  });

  it('a valid file still parses once and keeps every row', async () => {
    const { backup } = await validateBackupText(goodText, env.sha256);
    expect(backup.data.bakeSteps).toHaveLength(3);
  });
});

describe('SEC-RN09-07: nesting', () => {
  it.each([
    ['arrays', '['.repeat(1_000_000)],
    ['objects', '{"a":'.repeat(1_000_000)],
    ['mixed, closed', `${'[{"a":'.repeat(200_000)}1${'}]'.repeat(200_000)}`],
  ])('1e6 levels of %s is "not ours", not a crash', async (_name, text) => {
    const started = Date.now();
    const error = await validateBackupText(text, env.sha256).then(
      () => null,
      (e: unknown) => e as ImportError,
    );
    expect(error?.code).toBe('notOurs');
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('a deeply nested value inside an otherwise valid file is rejected as invalid', async () => {
    const deep = '['.repeat(2_000) + ']'.repeat(2_000);
    const text = goodText.replace('"notes":"Weekend bake"', `"notes":${deep}`);
    expect(text).not.toBe(goodText);
    const error = await validateBackupText(text, env.sha256).then(
      () => null,
      (e: unknown) => e as ImportError,
    );
    expect(error?.code).toBe('invalid');
  });
});

describe('SEC-RN09-06: step keys', () => {
  const sign = async (mutate: (f: BackupFile) => void) => {
    const f = JSON.parse(goodText) as BackupFile;
    mutate(f);
    f.checksum.value = await env.sha256(JSON.stringify(f.data));
    return JSON.stringify(f);
  };
  const codes = (text: string) =>
    validateBackupText(text, env.sha256).then(
      () => 'ok',
      (e: unknown) => (e as ImportError).code,
    );

  it('keeps every key the planner makes, and rejects other characters', async () => {
    expect(await codes(goodText)).toBe('ok');
    for (const key of ['bake:preheat', 'bake:reheat:s2', 'a-b_c:D9', 'x'.repeat(200)]) {
      expect(await codes(await sign((f) => void (f.data.bakeSteps[2]!.stepKey = key)))).toBe('ok');
    }
    for (const key of ['', 'x'.repeat(201), 'a b', 'a/b', 'a\u0000b', 'é', 'a.b']) {
      expect(await codes(await sign((f) => void (f.data.bakeSteps[2]!.stepKey = key)))).toBe(
        'invalid',
      );
    }
    expect(
      await codes(await sign((f) => void (f.data.bakeSteps[0]!.sourceStepId = 'bad key!'))),
    ).toBe('invalid');
  });
});

describe('SEC-RN09-02: the same caps on every import path', () => {
  it('text import: more steps or ingredients than a recipe may hold is invalid', () => {
    const ingredients = Array.from(
      { length: PARENT_CAPS.ingredientsPerRecipe + 1 },
      (_, i) => `1 g Item ${i} (other)`,
    );
    const steps = Array.from(
      { length: PARENT_CAPS.stepsPerRecipe + 1 },
      (_, i) => `${i + 1}. Step ${i}: 5 min`,
    );
    const run = (card: string[]) => {
      try {
        validateRecipeCard(card.join('\n'));
        return 'ok';
      } catch (e) {
        return (e as ImportError).details.map((d) => d.code).join();
      }
    };
    expect(run(['R', 'Ingredients', ...ingredients.slice(0, 5), 'Steps', ...steps])).toBe(
      'too_many_steps',
    );
    expect(run(['R', 'Ingredients', ...ingredients, 'Steps', ...steps.slice(0, 5)])).toBe(
      'too_many_ingredients',
    );
    expect(
      run(['R', 'Ingredients', ...ingredients.slice(0, 5), 'Steps', ...steps.slice(0, 5)]),
    ).toBe('ok');
  });

  it('text import notes are cut in the unit the schema counts, so the card exports again', () => {
    const notes = '🍞'.repeat(8_000);
    const { recipe } = parseRecipeText(`R\nIngredients\n1 g Flour (flour)\nNotes\n${notes}`);
    expect(recipe!.notes.length).toBeLessThanOrEqual(10_000);
    expect(renderRecipeText(recipe!)).toContain('🍞');
    // And a long emoji name is cut in units too.
    const long = parseRecipeText(`${'🍞'.repeat(150)}\nIngredients\n1 g Flour (flour)`);
    expect(long.recipe!.name.length).toBeLessThanOrEqual(200);
  });

  it('the largest data the app can make exports, validates and restores', async () => {
    const source: TestDb = await seededDb();
    // Recipes at the editor's caps.
    const steps = Array.from({ length: PARENT_CAPS.stepsPerRecipe }, (_, i) => ({
      name: `Step ${i}`,
      kind: 'other' as const,
      durationMin: 10,
      minMin: 10,
      maxMin: 10,
      tempSensitive: false,
      anchor: { type: 'sequential' as const },
      folds: null,
      notify: true,
    }));
    const ingredients = Array.from({ length: PARENT_CAPS.ingredientsPerRecipe }, (_, i) => ({
      name: `Line ${i}`,
      role: 'other' as const,
      amountG: 50_000,
    }));
    const big = await source.repos.recipes.create({
      recipe: {
        name: 'N'.repeat(80),
        notes: 'n'.repeat(10_000),
        yieldLoaves: 50,
        doughWeightG: 20_000,
        tags: Array.from({ length: 20 }, (_, i) => `tag${i}`.padEnd(40, 'x')),
      },
      ingredients,
      steps,
    });
    // PARENT_CAPS.openBakes open bakes, each with the recipe in all four item slots is not
    // reachable through the repository helper, so use one item per bake plus completed bakes.
    for (let i = 0; i < PARENT_CAPS.openBakes; i += 1) {
      await makeBake(source, { status: i % 2 === 0 ? 'scheduled' : 'active' });
    }
    for (let i = 0; i < 20; i += 1) await makeBake(source, { status: 'completed' });
    expect(big.steps).toHaveLength(PARENT_CAPS.stepsPerRecipe);

    const env2 = createFakeEnv();
    const { text } = await createBackupFile(source.db, env2);
    const { backup } = await validateBackupText(text, env2.sha256);
    expect(backup.data.bakes.filter((b) => b.status !== 'completed')).toHaveLength(
      PARENT_CAPS.openBakes,
    );

    const target = await seededDb();
    await restoreBackup(
      { db: target.db, meta: target.repos.meta, env: env2, afterCommit: noop },
      backup,
    );
    expect(await target.repos.recipes.get(big.recipe.id)).not.toBeNull();
  });
});

describe('the recipe editor stops at the backup caps', () => {
  it('blocks saving more steps or ingredients than a backup can hold', () => {
    const draft = blankDraft(() => randomUUID());
    const step = draft.steps[0]!;
    const line = {
      id: 'x',
      pantryItemId: null,
      name: 'Flour',
      role: 'flour' as const,
      amountG: 1,
      entryAmount: null,
      entryUnit: null,
      levainHydrationPct: null,
    };
    const ok = validateDraft({ ...draft, ingredients: [line] });
    expect(ok.steps).toBeUndefined();
    const many = validateDraft({
      ...draft,
      ingredients: Array.from({ length: PARENT_CAPS.ingredientsPerRecipe + 1 }, (_, i) => ({
        ...line,
        id: `l${i}`,
      })),
      steps: Array.from({ length: PARENT_CAPS.stepsPerRecipe + 1 }, (_, i) => ({
        ...step,
        id: `s${i}`,
      })),
    });
    expect(many.steps).toMatch(/up to 100 steps/);
    expect(many.ingredients).toMatch(/up to 200 ingredients/);
  });
});

describe('SEC-RN09-05: the saved copy expires', () => {
  it('is kept for 30 days, then deleted with its record', async () => {
    const db = await seededDb();
    const e = createFakeEnv({ now: '2026-12-01T09:00:00.000Z' });
    const deps = { db: db.db, meta: db.repos.meta, env: e, afterCommit: noop };
    const at = await writeSafetyCopy(deps);
    expect(at).toBe('2026-12-01T09:00:00.000Z');
    e.clockMs = new Date('2026-12-31T09:00:00.000Z').getTime();
    expect(await safetyCopyOf(deps)).not.toBeNull();
    e.clockMs = new Date('2026-12-31T09:00:00.001Z').getTime();
    expect(await safetyCopyOf(deps)).toBeNull();
    expect([...e.files.store.keys()].filter((k) => k.includes('pre-restore'))).toEqual([]);
    expect(await db.repos.meta.get('lastRestoreSafetyAt')).toBeNull();
  });
});
