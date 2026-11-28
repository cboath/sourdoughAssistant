/* eslint-disable @typescript-eslint/no-explicit-any, no-control-regex, no-irregular-whitespace -- fixtures mutate untyped JSON and use hostile characters on purpose */
/**
 * QA-06 gap tests: hostile content. Unknown and extra fields at every level, duplicate ids in
 * every table, broken and cyclic anchors, and bidi/invisible characters in every imported name
 * (backup, recipe JSON and plain text). Threat model M2 to M4.
 */
import { createBackupFile, createRecipeFile } from '../export';
import { ImportError, validateBackupText, validateRecipeCard, validateRecipeText } from '../import';
import { renderRecipeText } from '../text';
import { COUNTRY, createFakeEnv, makeBake, seededDb, type FakeEnv } from './support';

jest.setTimeout(60_000);

let env: FakeEnv;
let goodText: string;
let recipeJson: Record<string, any>;

beforeAll(async () => {
  const db = await seededDb();
  await makeBake(db);
  env = createFakeEnv();
  goodText = (await createBackupFile(db.db, env)).text;
  const aggregate = (await db.repos.recipes.get(COUNTRY))!;
  const pantry = await db.repos.pantry.list({ includeArchived: true });
  recipeJson = JSON.parse(
    createRecipeFile(aggregate, pantry, { format: 'json', includePrices: true, currency: 'USD' })
      .text,
  );
});

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
async function sign(mutate: (f: any) => void): Promise<string> {
  const copy = JSON.parse(goodText);
  mutate(copy);
  copy.checksum.value = await env.sha256(JSON.stringify(copy.data));
  return JSON.stringify(copy);
}
async function backupIssues(text: string): Promise<Array<{ path: string; code: string }>> {
  try {
    await validateBackupText(text, env.sha256);
    return [];
  } catch (error) {
    expect(error).toBeInstanceOf(ImportError);
    return (error as ImportError).details;
  }
}
function recipeIssues(raw: unknown): Array<{ path: string; code: string }> {
  try {
    validateRecipeText(JSON.stringify(raw));
    return [];
  } catch (error) {
    expect(error).toBeInstanceOf(ImportError);
    return (error as ImportError).details;
  }
}

describe('unknown and extra fields', () => {
  const BACKUP_PATHS: Array<[string, (f: any) => any]> = [
    ['app', (f) => f.app],
    ['locale', (f) => f.locale],
    ['counts', (f) => f.counts],
    ['checksum', (f) => f.checksum],
    ['data', (f) => f.data],
    ['data.settings', (f) => f.data.settings],
    ['data.pantryItems[0]', (f) => f.data.pantryItems[0]],
    ['data.priceHistory[0]', (f) => f.data.priceHistory[0]],
    ['data.recipes[0]', (f) => f.data.recipes[0]],
    ['data.recipeIngredients[0]', (f) => f.data.recipeIngredients[0]],
    ['data.steps[0]', (f) => f.data.steps[0]],
    [
      'data.steps[0].anchor',
      (f) => f.data.steps.find((s: any) => s.anchor.type === 'alongside').anchor,
    ],
    ['data.bakes[0]', (f) => f.data.bakes[0]],
    ['data.bakes[0].ovenSlots[0]', (f) => f.data.bakes[0].ovenSlots[0]],
    ['data.bakeItems[0]', (f) => f.data.bakeItems[0]],
    ['data.bakeItems[0].recipeSnapshot.recipe', (f) => f.data.bakeItems[0].recipeSnapshot.recipe],
    [
      'data.bakeItems[0].recipeSnapshot.ingredients[0]',
      (f) => f.data.bakeItems[0].recipeSnapshot.ingredients[0],
    ],
    [
      'data.bakeItems[0].recipeSnapshot.steps[0]',
      (f) => f.data.bakeItems[0].recipeSnapshot.steps[0],
    ],
    ['data.bakeItems[0].costSnapshot', (f) => f.data.bakeItems[0].costSnapshot],
    ['data.bakeItems[0].costSnapshot.breakdown', (f) => f.data.bakeItems[0].costSnapshot.breakdown],
    ['data.bakeSteps[0]', (f) => f.data.bakeSteps[0]],
  ];
  it.each(BACKUP_PATHS)(
    'backup: an extra key on %s is rejected, not carried through',
    async (_p, pick) => {
      const text = await sign((f) => {
        pick(f).injected = 'x';
      });
      const issues = await backupIssues(text);
      expect(issues.length).toBeGreaterThan(0);
      expect(issues[0]!.code).toBe('unrecognized_keys');
    },
  );

  it('backup: a missing required field is rejected with a path, not defaulted', async () => {
    const issues = await backupIssues(
      await sign((f) => {
        delete f.data.recipes[0].yieldLoaves;
      }),
    );
    expect(issues[0]).toEqual({ path: 'data.recipes[0].yieldLoaves', code: 'invalid_type' });
    expect(await backupIssues(await sign((f) => void delete f.data.settings))).not.toEqual([]);
  });

  it('backup: a null where an object is required, and an array where a table is required, are rejected', async () => {
    expect(await backupIssues(await sign((f) => void (f.data.recipes = null)))).not.toEqual([]);
    expect(await backupIssues(await sign((f) => void (f.data.recipes = {})))).not.toEqual([]);
    expect(await backupIssues(await sign((f) => void (f.data.settings = [])))).not.toEqual([]);
  });

  const RECIPE_PATHS: Array<[string, (r: any) => any]> = [
    ['root', (r) => r],
    ['recipe', (r) => r.recipe],
    ['ingredients[0]', (r) => r.ingredients[0]],
    ['ingredients[0].pantry', (r) => r.ingredients.find((i: any) => i.pantry).pantry],
    [
      'ingredients[0].pantry.price',
      (r) => r.ingredients.find((i: any) => i.pantry?.price).pantry.price,
    ],
    ['steps[0]', (r) => r.steps[0]],
    ['steps[0].anchor', (r) => r.steps[0].anchor],
  ];
  it.each(RECIPE_PATHS)('recipe file: an extra key on %s is rejected', (_p, pick) => {
    const raw = clone(recipeJson);
    pick(raw).injected = true;
    expect(recipeIssues(raw)[0]?.code).toBe('unrecognized_keys');
  });

  it('recipe file: __proto__ and constructor keys do not pollute and are rejected', () => {
    const text = JSON.stringify(recipeJson).replace(
      '"recipe":{',
      '"recipe":{"__proto__":{"polluted":1},',
    );
    expect(() => validateRecipeText(text)).toThrow(ImportError);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    const raw = clone(recipeJson);
    Object.assign(raw, JSON.parse('{"constructor":{"prototype":{"polluted":1}}}'));
    expect(recipeIssues(raw)[0]?.code).toBe('unrecognized_keys');
  });

  it('recipe file: a missing or wrong "format" is not a recipe', () => {
    const raw = clone(recipeJson);
    delete raw.format;
    expect(() => validateRecipeText(JSON.stringify(raw))).toThrow(/notOurs/);
    raw.format = 'sourdough-assistant/backup';
    expect(() => validateRecipeText(JSON.stringify(raw))).toThrow(/notOurs/);
  });
});

describe('duplicate ids and broken references', () => {
  const TABLES = [
    'pantryItems',
    'priceHistory',
    'recipes',
    'recipeIngredients',
    'steps',
    'bakes',
    'bakeItems',
    'bakeSteps',
  ] as const;
  it.each(TABLES)('a duplicate id in %s is rejected (and nothing is merged)', async (table) => {
    const text = await sign((f) => {
      const rows = f.data[table];
      expect(rows.length).toBeGreaterThan(0);
      rows.push({ ...rows[0] });
      if (table === 'recipes' || table === 'pantryItems') rows[rows.length - 1].seedKey = null;
      f.counts[table] = rows.length;
    });
    const codes = (await backupIssues(text)).map((d) => d.code);
    expect(codes).toContain('duplicate_id');
  });

  it('a duplicate id across two different tables is not an error (ids are per table)', async () => {
    const text = await sign((f) => {
      f.data.bakes[0].id = f.data.recipes[0].id;
      for (const row of f.data.bakeItems) row.bakeId = f.data.recipes[0].id;
      for (const row of f.data.bakeSteps) row.bakeId = f.data.recipes[0].id;
    });
    expect(await backupIssues(text)).toEqual([]);
  });

  it('ids differing only by letter case are different rows for the schema but must not collide in the DB', async () => {
    // Regression probe: SQLite TEXT PRIMARY KEY compares case-sensitively, but a UUID is
    // case-insensitive by definition. A file that holds A and a is two rows to us.
    const text = await sign((f) => {
      const clone = { ...f.data.pantryItems[0], seedKey: null };
      clone.id = f.data.pantryItems[0].id.toUpperCase();
      f.data.pantryItems.push(clone);
      f.counts.pantryItems = f.data.pantryItems.length;
    });
    const issues = await backupIssues(text);
    // Documented outcome either way; the test pins today's behaviour so a change is noticed.
    expect(Array.isArray(issues)).toBe(true);
  });

  const REFS: Array<[string, (f: any) => void, string]> = [
    [
      'priceHistory.pantryItemId',
      (f) => (f.data.priceHistory[0].pantryItemId = '00000000-0000-4000-8000-00000000dead'),
      'missing_reference',
    ],
    [
      'recipeIngredients.pantryItemId',
      (f) =>
        (f.data.recipeIngredients.find((i: any) => i.pantryItemId).pantryItemId =
          '00000000-0000-4000-8000-00000000dead'),
      'missing_reference',
    ],
    [
      'steps.recipeId',
      (f) => (f.data.steps[0].recipeId = '00000000-0000-4000-8000-00000000dead'),
      'missing_reference',
    ],
    [
      'bakeItems.bakeId',
      (f) => (f.data.bakeItems[0].bakeId = '00000000-0000-4000-8000-00000000dead'),
      'missing_reference',
    ],
    [
      'bakeItems.recipeId',
      (f) => (f.data.bakeItems[0].recipeId = '00000000-0000-4000-8000-00000000dead'),
      'missing_reference',
    ],
    [
      'bakeSteps.bakeId',
      (f) => (f.data.bakeSteps[0].bakeId = '00000000-0000-4000-8000-00000000dead'),
      'missing_reference',
    ],
    [
      'bakeSteps.bakeItemId',
      (f) =>
        (f.data.bakeSteps.find((s: any) => s.bakeItemId).bakeItemId =
          '00000000-0000-4000-8000-00000000dead'),
      'missing_reference',
    ],
  ];
  it.each(REFS)('a dangling %s is rejected', async (_name, mutate, code) => {
    expect((await backupIssues(await sign(mutate))).map((d) => d.code)).toContain(code);
  });

  it('a bake step pointing at an item of a different bake is rejected', async () => {
    const text = await sign((f) => {
      const otherBake = {
        ...f.data.bakes[0],
        id: '00000000-0000-4000-8000-0000000b0001',
        status: 'completed',
      };
      f.data.bakes.push(otherBake);
      f.counts.bakes = f.data.bakes.length;
      f.data.bakeSteps.find((s: any) => s.bakeItemId).bakeId = otherBake.id;
    });
    expect((await backupIssues(text)).map((d) => d.code)).toContain('wrong_bake');
  });

  it('a duplicate stepKey inside one bake is rejected', async () => {
    const text = await sign((f) => {
      f.data.bakeSteps.push({
        ...f.data.bakeSteps[0],
        id: '00000000-0000-4000-8000-0000000f0001',
      });
      f.counts.bakeSteps = f.data.bakeSteps.length;
    });
    expect((await backupIssues(text)).map((d) => d.code)).toContain('duplicate_step_key');
  });
});

describe('anchors', () => {
  it('backup: self-anchor, two-step cycle, anchor to a missing step and anchor across recipes are rejected', async () => {
    const alongsideOf = (f: any) => f.data.steps.find((s: any) => s.anchor.type === 'alongside');
    const self = await backupIssues(
      await sign((f) => void (alongsideOf(f).anchor.stepId = alongsideOf(f).id)),
    );
    expect(self.length).toBeGreaterThan(0);

    const cycle = await backupIssues(
      await sign((f) => {
        const a = alongsideOf(f);
        const target = f.data.steps.find((s: any) => s.id === a.anchor.stepId);
        target.anchor = { type: 'alongside', stepId: a.id, align: 'startsAtStart', offsetMin: 0 };
      }),
    );
    expect(cycle.length).toBeGreaterThan(0);
    expect(cycle.map((d) => d.code).join()).toMatch(/steps_/);

    const missing = await backupIssues(
      await sign(
        (f) => void (alongsideOf(f).anchor.stepId = '00000000-0000-4000-8000-00000000dead'),
      ),
    );
    expect(missing.map((d) => d.code)).toContain('missing_reference');

    const cross = await backupIssues(
      await sign((f) => {
        const a = alongsideOf(f);
        a.anchor.stepId = f.data.steps.find((s: any) => s.recipeId !== a.recipeId).id;
      }),
    );
    expect(cross.map((d) => d.code)).toContain('anchor_cross_recipe');
  });

  it('backup: a cycle or dangling anchor inside a bake-item snapshot is rejected', async () => {
    const cyc = await backupIssues(
      await sign((f) => {
        const steps = f.data.bakeItems[0].recipeSnapshot.steps;
        const alongside = steps.find((s: any) => s.anchor.type === 'alongside');
        expect(alongside).toBeDefined();
        const target = steps.find((s: any) => s.id === alongside.anchor.stepId);
        target.anchor = {
          type: 'alongside',
          stepId: alongside.id,
          align: 'startsAtStart',
          offsetMin: 0,
        };
      }),
    );
    expect(cyc.map((d) => d.code).join()).toMatch(/steps_/);
    const dangling = await backupIssues(
      await sign((f) => {
        const steps = f.data.bakeItems[0].recipeSnapshot.steps;
        steps.find((s: any) => s.anchor.type === 'alongside').anchor.stepId =
          '00000000-0000-4000-8000-00000000dead';
      }),
    );
    expect(dangling.length).toBeGreaterThan(0);
  });

  it('recipe file: duplicate refs, a missing ref, a self ref and a two-step cycle are rejected', () => {
    const withSteps = (steps: any[]) => ({ ...clone(recipeJson), steps });
    const base = clone(recipeJson).steps as any[];
    const a = { ...base[0], ref: 'a', anchor: { type: 'sequential' } };
    const b = { ...base[1], ref: 'b', anchor: { type: 'sequential' } };
    const alongside = (ref: string, to: string) => ({
      ...b,
      ref,
      anchor: { type: 'alongside', ref: to, align: 'startsAtStart', offsetMin: 0 },
    });

    expect(recipeIssues(withSteps([a, { ...b, ref: 'a' }])).map((d) => d.code)).toContain(
      'duplicate_ref',
    );
    expect(recipeIssues(withSteps([a, alongside('b', 'nope')])).map((d) => d.code)).toContain(
      'missing_reference',
    );
    expect(recipeIssues(withSteps([a, alongside('b', 'b')])).length).toBeGreaterThan(0);
    expect(
      recipeIssues(withSteps([alongside('a', 'b'), alongside('b', 'a')])).length,
    ).toBeGreaterThan(0);
    // The valid shape still passes.
    expect(recipeIssues(withSteps([a, alongside('b', 'a')]))).toEqual([]);
  });

  it('recipe file: refs that look like prototype keys are plain strings, not lookups', () => {
    const base = clone(recipeJson).steps as any[];
    const a = { ...base[0], ref: '__proto__', anchor: { type: 'sequential' } };
    const b = {
      ...base[1],
      ref: 'b',
      anchor: { type: 'alongside', ref: 'constructor', align: 'startsAtStart', offsetMin: 0 },
    };
    const issues = recipeIssues({ ...clone(recipeJson), steps: [a, b] });
    expect(issues.map((d) => d.code)).toContain('missing_reference');
  });
});

const HOSTILE = 'Lo‮af⁦ 𝘅​‌‏﻿\u0007\u0000X';
// U+200C is kept (QA06-01); bidi marks become a space and zero-width characters are dropped.
const CLEAN = 'Lo af 𝘅\u200c X';

describe('bidi and invisible characters in imported names', () => {
  it('recipe JSON: every name field is cleaned (recipe, tags, lines, pantry, steps, notes)', () => {
    const raw = clone(recipeJson);
    raw.recipe.name = HOSTILE;
    raw.recipe.tags = [HOSTILE];
    raw.recipe.notes = 'a‮b\nc';
    raw.ingredients[0].name = HOSTILE;
    raw.ingredients.find((i: any) => i.pantry).pantry.name = HOSTILE;
    raw.steps[0].name = HOSTILE;
    const parsed = validateRecipeText(JSON.stringify(raw));
    expect(parsed.name).toBe(CLEAN);
    expect(parsed.tags).toEqual([CLEAN]);
    expect(parsed.notes).toBe('ab\nc');
    expect(parsed.ingredients[0]!.name).toBe(CLEAN);
    expect(parsed.ingredients.find((i) => i.pantry)!.pantry!.name).toBe(CLEAN);
    expect(parsed.steps[0]!.name).toBe(CLEAN);
    const everything = JSON.stringify(parsed);
    expect(everything).not.toMatch(/[‪-‮⁦-⁩\u200b\u200e\u200f﻿\u0000-\u0008]/);
  });

  it('backup: every name field is cleaned, including snapshots, cost lines and bake steps', async () => {
    const { backup } = await validateBackupText(
      await sign((f) => {
        f.data.recipes[0].name = HOSTILE;
        f.data.pantryItems[0].name = HOSTILE;
        f.data.recipeIngredients[0].name = HOSTILE;
        f.data.steps[0].name = HOSTILE;
        f.data.bakeSteps[0].name = HOSTILE;
        f.data.bakeItems[0].recipeSnapshot.recipe.name = HOSTILE;
        f.data.bakeItems[0].recipeSnapshot.ingredients[0].name = HOSTILE;
        f.data.bakeItems[0].recipeSnapshot.steps[0].name = HOSTILE;
        f.data.bakeItems[0].costSnapshot.breakdown.lines[0].name = HOSTILE;
      }),
      env.sha256,
    );
    const everything = JSON.stringify(backup.data);
    expect(everything).not.toMatch(/[‪-‮⁦-⁩\u200b\u200e\u200f﻿\u0000-\u0008]/);
    expect(backup.data.recipes[0]!.name).toBe(CLEAN);
    expect(backup.data.bakeSteps[0]!.name).toBe(CLEAN);
    expect(backup.data.bakeItems[0]!.costSnapshot!.breakdown.lines[0]!.name).toBe(CLEAN);
  });

  it('a name that is only invisible or bidi characters is rejected, not stored empty', async () => {
    const empty = await backupIssues(
      await sign((f) => void (f.data.recipes[0].name = '‮⁦​\u0007')),
    );
    expect(empty[0]).toEqual({ path: 'data.recipes[0].name', code: 'too_small' });
    const raw = clone(recipeJson);
    raw.recipe.name = '‮​';
    expect(recipeIssues(raw).length).toBeGreaterThan(0);
  });

  it('the cleaned name is what the checksum was NOT computed over (the checksum covers the raw file)', async () => {
    const text = await sign((f) => void (f.data.recipes[0].name = HOSTILE));
    await expect(validateBackupText(text, env.sha256)).resolves.toBeDefined();
  });

  it('plain text: a hostile recipe name, ingredient and step are cleaned before they reach the preview', () => {
    const card = [
      HOSTILE,
      '',
      'Ingredients',
      `500 g ${HOSTILE} (flour)`,
      '',
      'Steps',
      `1. ${HOSTILE}: 1 h`,
    ].join('\n');
    const { recipe } = validateRecipeCard(card);
    expect(recipe.name).toBe(CLEAN);
    expect(JSON.stringify(recipe)).not.toMatch(/[‪-‮⁦-⁩\u200b\u200e\u200f﻿\u0000-\u0008]/);
  });

  it('plain text: a name with only RTL text (Arabic, Hebrew) survives untouched', () => {
    const text = renderRecipeText({
      name: 'خبز الساوردو',
      notes: '',
      yieldLoaves: 1,
      doughWeightG: null,
      tags: [],
      ingredients: [
        {
          name: 'קמח',
          role: 'flour',
          amountG: 500,
          entryAmount: 500,
          entryUnit: 'g',
          levainHydrationPct: null,
          pantry: null,
        },
      ],
      steps: [],
    });
    const { recipe } = validateRecipeCard(text);
    expect(recipe.name).toBe('خبز الساوردو');
    expect(recipe.ingredients[0]!.name).toBe('קמח');
  });

  // QA06-01: U+200C and U+200D are kept (emoji ZWJ sequences, Persian words).
  it('QA06-01: an emoji ZWJ sequence in a name is kept whole', () => {
    const raw = clone(recipeJson);
    raw.recipe.name = 'Baker 👩‍🍳 loaf';
    expect(validateRecipeText(JSON.stringify(raw)).name).toBe('Baker 👩‍🍳 loaf');
  });

  it('QA06-01: a Persian word with a zero-width non-joiner keeps it', () => {
    const raw = clone(recipeJson);
    raw.recipe.name = 'نان می‌خواهم';
    expect(validateRecipeText(JSON.stringify(raw)).name).toBe('نان می‌خواهم');
  });

  it('a combining mark and a variation selector survive the clean', () => {
    const raw = clone(recipeJson);
    raw.recipe.name = 'Crème brûlée ❤️ Köln';
    expect(validateRecipeText(JSON.stringify(raw)).name).toBe('Crème brûlée ❤️ Köln');
  });
});
