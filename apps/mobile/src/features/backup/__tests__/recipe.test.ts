/** Single-recipe JSON and plain text: export, import, pantry matching, caps and the ReDoS limit. */
import { createTestDb } from '../../../db/test-utils';
import { createRecipeFile } from '../export';
import { ImportError, checkImportFile, validateRecipeCard, validateRecipeText } from '../import';
import { MAX_BYTES, TEXT_LIMITS } from '../limits';
import { parsedFromAggregate, planRecipeImport, uniqueRecipeName } from '../recipeFile';
import { createBackupService } from '../service';
import {
  formatDuration,
  parseDuration,
  parseRecipeText,
  renderRecipeText,
  textWithinCaps,
} from '../text';
import { COUNTRY, createFakeEnv, seededDb } from './support';

jest.setTimeout(30_000);

const newIds = () => {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
};

async function countryExport(format: 'json' | 'text', includePrices = false) {
  const db = await seededDb();
  const aggregate = (await db.repos.recipes.get(COUNTRY))!;
  const pantry = await db.repos.pantry.list({ includeArchived: true });
  return {
    db,
    aggregate,
    pantry,
    file: createRecipeFile(aggregate, pantry, { format, includePrices, currency: 'USD' }),
  };
}

describe('recipe file export', () => {
  it('leaves prices out by default and includes them only when asked (C5)', async () => {
    const off = await countryExport('json');
    expect(off.file.fileName).toBe('country-loaf.sourdough-recipe.json');
    expect(
      JSON.parse(off.file.text).ingredients.some(
        (i: { pantry?: { price?: unknown } }) => i.pantry?.price,
      ),
    ).toBe(false);
    expect(off.file.text).not.toContain('packagePriceCents');

    const on = await countryExport('json', true);
    const parsed = JSON.parse(on.file.text);
    const priced = parsed.ingredients.find(
      (i: { pantry?: { price?: unknown } }) => i.pantry?.price,
    );
    expect(priced.pantry.price.currency).toBe('USD');
    expect(validateRecipeText(on.file.text).ingredients.some((i) => i.pantry?.price)).toBe(true);
  });

  it('exports valid JSON that imports back with the same lines and steps', async () => {
    const { file, aggregate } = await countryExport('json');
    const parsed = validateRecipeText(file.text);
    expect(parsed.name).toBe(aggregate.recipe.name);
    expect(parsed.ingredients.map((i) => [i.name, i.amountG])).toEqual(
      aggregate.ingredients.map((i) => [i.name, i.amountG]),
    );
    expect(parsed.steps.map((s) => [s.name, s.durationMin, s.minMin, s.maxMin])).toEqual(
      aggregate.steps.map((s) => [s.name, s.durationMin, s.minMin, s.maxMin]),
    );
    expect(parsed.steps.some((s) => s.anchor.type === 'alongside')).toBe(true);
    expect(parsed.steps.some((s) => s.folds !== null)).toBe(true);
  });

  it('rejects a recipe file over 1 MB, extra fields, a bad version and bad types', async () => {
    const { file } = await countryExport('json');
    const raw = JSON.parse(file.text);
    const code = (value: unknown) => {
      try {
        validateRecipeText(typeof value === 'string' ? value : JSON.stringify(value));
        return 'ok';
      } catch (e) {
        return (e as ImportError).code;
      }
    };
    expect(code(file.text)).toBe('ok');
    expect(code({ ...raw, extra: 1 })).toBe('invalid');
    expect(code({ ...raw, formatVersion: 2 })).toBe('newerVersion');
    expect(code({ ...raw, recipe: { ...raw.recipe, yieldLoaves: '2' } })).toBe('invalid');
    expect(code({ ...raw, steps: [] })).toBe('ok');
    expect(code({ ...raw, steps: raw.steps.concat(raw.steps) })).toBe('invalid');
    expect(code(`${file.text.slice(0, -1)},"pad":"${'x'.repeat(MAX_BYTES.recipe)}"}`)).toBe(
      'tooLargeRecipe',
    );
  });
});

describe('recipe import plan', () => {
  it('matches pantry items by name, creates the rest, and drops prices in another currency', async () => {
    const { file } = await countryExport('json', true);
    const parsed = validateRecipeText(file.text);
    const target = await createTestDb();
    await target.repos.pantry.create({ name: 'bread FLOUR ', category: 'flour' });

    const usd = planRecipeImport(parsed, {
      recipeNames: [],
      pantry: await target.repos.pantry.list(),
      currency: 'USD',
      newId: newIds(),
    });
    const flour = usd.lines.find((l) => l.name === 'Bread flour')!;
    expect(flour.match).toBe('existing');
    expect(usd.newPantryCount).toBeGreaterThan(0);
    expect(usd.droppedPriceCurrency).toBeNull();
    expect(usd.pantryWrites.some((w) => w.input.packagePriceCents != null)).toBe(true);

    const eur = planRecipeImport(parsed, {
      recipeNames: [],
      pantry: [],
      currency: 'EUR',
      newId: newIds(),
    });
    expect(eur.droppedPriceCurrency).toBe('USD');
    expect(eur.pantryWrites.every((w) => w.input.packagePriceCents == null)).toBe(true);
    expect(eur.unpricedNewCount).toBe(eur.newPantryCount);
  });

  it('adds "(2)", "(3)" for a name already used, and trims long names', () => {
    expect(uniqueRecipeName('Rye', ['rye', 'Rye (2)'])).toBe('Rye (3)');
    expect(uniqueRecipeName('Rye', [])).toBe('Rye');
    expect(uniqueRecipeName('x'.repeat(200), ['x'.repeat(200)]).length).toBeLessThanOrEqual(200);
  });

  it('writes the recipe with new ids in one transaction and Undo removes exactly what it made', async () => {
    const { file } = await countryExport('json', true);
    const parsed = validateRecipeText(file.text);
    const target = await createTestDb();
    await target.repos.settings.ensure();
    const env = createFakeEnv();
    const service = createBackupService(
      target.repos,
      env,
      {
        invalidate: () => undefined,
        reloadSettings: async () => undefined,
        reconcile: async () => undefined,
      },
      newIds(),
    );
    const plan = await service.planRecipe(parsed);
    const result = await service.importRecipe(plan);
    const saved = (await target.repos.recipes.get(result.recipeId))!;
    expect(saved.recipe.name).toBe('Country loaf');
    expect(saved.recipe.id).not.toBe(COUNTRY);
    expect(saved.steps.every((s) => s.id !== '' && s.recipeId === result.recipeId)).toBe(true);
    expect(saved.steps.some((s) => s.anchor.type === 'alongside')).toBe(true);
    expect(saved.ingredients.every((i) => i.pantryItemId !== null)).toBe(true);
    expect((await target.repos.pantry.list()).length).toBe(result.pantryIds.length);

    // A second import gets a free name.
    const second = await service.importRecipe(await service.planRecipe(parsed));
    expect((await target.repos.recipes.get(second.recipeId))!.recipe.name).toBe('Country loaf (2)');

    await service.undoRecipeImport(result);
    expect(await target.repos.recipes.get(result.recipeId)).toBeNull();
    expect((await target.repos.recipes.list()).map((r) => r.name)).toEqual(['Country loaf (2)']);
  });

  it('writes nothing when the recipe write fails halfway', async () => {
    const { file } = await countryExport('json');
    const parsed = validateRecipeText(file.text);
    const target = await createTestDb();
    await target.repos.settings.ensure();
    const service = createBackupService(
      target.repos,
      createFakeEnv(),
      {
        invalidate: () => undefined,
        reloadSettings: async () => undefined,
        reconcile: async () => undefined,
      },
      newIds(),
    );
    const plan = await service.planRecipe(parsed);
    // A duplicate step id makes the recipe insert fail after the pantry items were written.
    plan.aggregate.steps[1]!.id = plan.aggregate.steps[0]!.id;
    await expect(service.importRecipe(plan)).rejects.toThrow();
    expect(await target.repos.pantry.list()).toHaveLength(0);
    expect(await target.repos.recipes.list()).toHaveLength(0);
  });
});

describe('plain text', () => {
  it('round-trips our own export grammar', async () => {
    const { file, aggregate } = await countryExport('text');
    expect(file.fileName).toBe('country-loaf.txt');
    expect(file.text).toContain('Ingredients\n');
    expect(file.text).toContain('(levain 100%)');
    const { recipe, skipped } = validateRecipeCard(file.text);
    expect(skipped).toEqual([]);
    expect(recipe.name).toBe('Country loaf');
    expect(recipe.yieldLoaves).toBe(aggregate.recipe.yieldLoaves);
    expect(recipe.ingredients.map((i) => [i.name, i.role, i.amountG])).toEqual(
      aggregate.ingredients.map((i) => [i.name, i.role, i.amountG]),
    );
    expect(recipe.steps.map((s) => [s.name, s.durationMin, s.minMin, s.maxMin])).toEqual(
      aggregate.steps.map((s) => [s.name, s.durationMin, s.minMin, s.maxMin]),
    );
  });

  it('lists lines it cannot read instead of guessing, and keeps the rest', () => {
    const { recipe, skipped } = parseRecipeText(
      [
        'Quick loaf',
        'Yield: 2 loaves',
        '',
        'Ingredients',
        '500 g Bread flour (flour)',
        '2 cups Whole wheat flour',
        'a pinch of salt',
        '350 g Water',
        '10 g Salt (spice)',
        '',
        'Steps',
        '1. Mix: 30 min',
        'Bulk ferment 4 hours',
        '2. Bake: 45 min (40 min–50 min)',
        '3. Cool: 90 min (30 min-10 min)',
      ].join('\n'),
    );
    expect(recipe?.yieldLoaves).toBe(2);
    expect(recipe?.ingredients.map((i) => i.name)).toEqual(['Bread flour', 'Water']);
    expect(recipe?.ingredients[1]?.role).toBe('water');
    expect(recipe?.steps.map((s) => [s.name, s.durationMin, s.minMin, s.maxMin])).toEqual([
      ['Mix', 30, 30, 30],
      ['Bake', 45, 40, 50],
    ]);
    expect(skipped.map((s) => s.line)).toEqual([6, 7, 9, 13, 15]);
  });

  it('reads durations in our grammar only', () => {
    expect(parseDuration('8 h')).toBe(480);
    expect(parseDuration('1 h 30 min')).toBe(90);
    expect(parseDuration('45min')).toBe(45);
    expect(parseDuration('2h30m')).toBeNull();
    expect(parseDuration('soon')).toBeNull();
    expect(parseDuration('0 min')).toBeNull();
    expect(parseDuration('99999 h')).toBeNull();
    expect(formatDuration(90)).toBe('1 h 30 min');
  });

  it('returns no recipe for free-form web text and for markup, with a clear error', () => {
    expect(
      parseRecipeText('Best bread ever!\nJust mix flour and water and wait.').recipe,
    ).toBeNull();
    expect(() => validateRecipeCard('hello there')).toThrow(ImportError);
    expect(() => validateRecipeCard('<html><body>x</body></html>')).toThrow(/textNothingParsed/);
  });

  it('enforces the 64 KB, 500 line and 500 character caps before parsing', () => {
    expect(textWithinCaps('a\n'.repeat(500))).toBe(true);
    expect(textWithinCaps('a\n'.repeat(TEXT_LIMITS.lines + 1))).toBe(false);
    expect(textWithinCaps('a'.repeat(TEXT_LIMITS.lineChars + 1))).toBe(false);
    expect(textWithinCaps(`${'a'.repeat(400)}\n`.repeat(200))).toBe(false); // 80 KB
    const code = (text: string) => {
      try {
        validateRecipeCard(text);
        return 'ok';
      } catch (e) {
        return (e as ImportError).code;
      }
    };
    expect(code('a\n'.repeat(501))).toBe('tooLargeText');
    expect(code('a'.repeat(501))).toBe('tooLargeText');
  });

  it('survives pathological lines quickly (ReDoS)', () => {
    const lines = [
      `${'9'.repeat(499)}`,
      `1 g ${'('.repeat(490)}`,
      `1. ${':'.repeat(490)}`,
      `${' '.repeat(490)}x`,
      `1 g ${'a '.repeat(240)}(${')'.repeat(5)}`,
      `1. Step: ${'1 h '.repeat(100)}`,
      `${'1'.repeat(250)} h ${'–'.repeat(240)}`,
      `1. n: 1 h (${'1 h–'.repeat(100)})`,
    ];
    const text = ['Name', 'Ingredients', ...lines, 'Steps', ...lines].join('\n');
    const started = Date.now();
    for (let i = 0; i < 20; i += 1) parseRecipeText(text);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it('imports a picked text file through the same check as a JSON file', async () => {
    const { file } = await countryExport('text');
    const env = createFakeEnv();
    const uri = 'file:///cache/card.txt';
    env.files.store.set(uri, file.text);
    const checked = await checkImportFile({ files: env.files, sha256: env.sha256 }, uri, 'recipe');
    expect(checked).toMatchObject({ kind: 'recipe', source: 'text' });
    // A text file over 64 KB is refused by size, before parsing.
    env.files.sizes.set(uri, MAX_BYTES.text + 1);
    await expect(
      checkImportFile({ files: env.files, sha256: env.sha256 }, uri, 'recipe'),
    ).rejects.toMatchObject({ code: 'tooLargeText' });
  });

  it('the exporter keeps prices out of plain text', async () => {
    const { file } = await countryExport('text', true);
    expect(file.text).not.toMatch(/\$|price/i);
  });

  it('parsedFromAggregate exposes no prices unless asked', async () => {
    const { aggregate, pantry } = await countryExport('json');
    const byId = new Map(pantry.map((p) => [p.id, p]));
    const parsed = parsedFromAggregate(aggregate, byId, { includePrices: false, currency: 'USD' });
    expect(parsed.ingredients.every((i) => i.pantry?.price == null)).toBe(true);
    expect(renderRecipeText(parsed).startsWith('Country loaf\n')).toBe(true);
  });
});
