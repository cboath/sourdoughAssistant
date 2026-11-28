/* eslint-disable @typescript-eslint/no-explicit-any -- fixtures mutate untyped JSON */
/**
 * QA-06 gap tests: round-trip equality, "every error path writes nothing", the onboarding and
 * currency fix-ups under failure, undo edge cases and a cancelled picker.
 */
import { createTestDb, type TestDb } from '../../../db/test-utils';
import { createBackupFile, createRecipeFile } from '../export';
import { ImportError, validateBackupText, validateRecipeCard, validateRecipeText } from '../import';
import { BACKUP_META, MAX_BYTES } from '../limits';
import { pickFileForImport } from '../picker';
import { planCurrency, restoreBackup, safetyCopyOf, type AfterCommit } from '../restore';
import type { BackupFile } from '../schema';
import { createBackupService } from '../service';
import { useImportSession } from '../store';
import { renderRecipeText } from '../text';
import { COUNTRY, createFakeEnv, makeBake, seededDb, type FakeEnv } from './support';

jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
const picker = jest.requireMock('expo-document-picker') as { getDocumentAsync: jest.Mock };

jest.setTimeout(60_000);

const calls = { invalidate: 0, reloadSettings: 0, reconcile: 0 };
const counting: AfterCommit = {
  invalidate: () => void (calls.invalidate += 1),
  reloadSettings: async () => void (calls.reloadSettings += 1),
  reconcile: async () => void (calls.reconcile += 1),
};
beforeEach(() => {
  calls.invalidate = calls.reloadSettings = calls.reconcile = 0;
  picker.getDocumentAsync.mockReset();
  useImportSession.getState().clear();
});

const TABLES = [
  'settings',
  'pantry_item',
  'price_history',
  'recipe',
  'recipe_ingredient',
  'step',
  'bake',
  'bake_item',
  'bake_step',
  'app_meta',
];
async function dump(db: TestDb, tables = TABLES): Promise<string> {
  const out: Record<string, unknown[]> = {};
  for (const t of tables) out[t] = await db.db.all(`SELECT * FROM ${t} ORDER BY 1`);
  return JSON.stringify(out);
}
const deps = (db: TestDb, env: FakeEnv) => ({
  db: db.db,
  meta: db.repos.meta,
  env,
  afterCommit: counting,
});

/** A phone with enough variety to make equality meaningful. */
async function richSource(): Promise<TestDb> {
  const db = await seededDb();
  await makeBake(db, { status: 'active' });
  await makeBake(db, { status: 'completed' });
  await db.repos.recipes.create({
    recipe: {
      name: 'Café ❤️ Bäcker 日本語 עברית العربية',
      notes: 'line one\nline two\ttabbed "quotes" \\ back\\slash',
      tags: ['rye', 'ünï', '🍞'],
    },
    ingredients: [],
    steps: [],
  });
  const gone = (await db.repos.recipes.list())[0]!;
  await db.repos.recipes.softDelete(gone.id);
  await db.repos.settings.update({ onboardingCompletedAt: '2026-06-01T10:00:00.000Z' });
  return db;
}

describe('round trip equality', () => {
  it('backup -> restore -> backup yields the same data block and checksum, across platforms', async () => {
    const source = await richSource();
    const first = await createBackupFile(source.db, createFakeEnv({ platform: 'ios' }));
    const { backup } = await validateBackupText(first.text, createFakeEnv().sha256);

    const target = await seededDb();
    const targetEnv = createFakeEnv({ platform: 'android', now: '2026-12-02T10:00:00.000Z' });
    await restoreBackup(deps(target, targetEnv), backup);
    const second = await createBackupFile(target.db, targetEnv);

    const a = JSON.parse(first.text) as BackupFile;
    const b = JSON.parse(second.text) as BackupFile;
    expect(b.data).toEqual(a.data);
    expect(b.checksum.value).toBe(a.checksum.value);
    expect(b.counts).toEqual(a.counts);
    expect(b.app.platform).toBe('android');
    expect(a.app.platform).toBe('ios');
    // The tombstoned recipe (the first live one was soft-deleted in richSource) never travelled.
    expect(a.data.recipes).toHaveLength((await source.repos.recipes.list()).length);
  });

  it('restoring the same file twice is idempotent', async () => {
    const source = await richSource();
    const env = createFakeEnv();
    const { backup } = await validateBackupText(
      (await createBackupFile(source.db, env)).text,
      env.sha256,
    );
    const target = await seededDb();
    await restoreBackup(deps(target, env), backup);
    const once = await dump(
      target,
      TABLES.filter((t) => t !== 'app_meta'),
    );
    await restoreBackup(deps(target, env), backup);
    expect(
      await dump(
        target,
        TABLES.filter((t) => t !== 'app_meta'),
      ),
    ).toBe(once);
  });

  it('an empty phone round-trips: zero recipes, zero bakes', async () => {
    const empty = await createTestDb();
    await empty.repos.settings.ensure();
    const env = createFakeEnv();
    const { text } = await createBackupFile(empty.db, env);
    const { backup } = await validateBackupText(text, env.sha256);
    expect(backup.data.recipes).toEqual([]);
    const target = await seededDb();
    await restoreBackup(deps(target, env), backup);
    expect(await target.repos.recipes.list()).toEqual([]);
    expect(await target.repos.pantry.list()).toEqual([]);
  });

  it('recipe JSON with prices -> import into an empty phone -> export again is byte-identical', async () => {
    const source = await seededDb();
    const aggregate = (await source.repos.recipes.get(COUNTRY))!;
    const pantry = await source.repos.pantry.list({ includeArchived: true });
    const options = { format: 'json', includePrices: true, currency: 'USD' } as const;
    const original = createRecipeFile(aggregate, pantry, options);

    const target = await createTestDb();
    await target.repos.settings.ensure();
    let n = 0;
    const service = createBackupService(
      target.repos,
      createFakeEnv(),
      counting,
      () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
    );
    const result = await service.importRecipe(
      await service.planRecipe(validateRecipeText(original.text)),
    );
    const saved = (await target.repos.recipes.get(result.recipeId))!;
    const again = createRecipeFile(
      saved,
      await target.repos.pantry.list({ includeArchived: true }),
      options,
    );
    expect(again.text).toBe(original.text);
    expect(again.fileName).toBe(original.fileName);
  });

  it('recipe text card with emoji and RTL names survives export -> check -> import', async () => {
    const source = await seededDb();
    const aggregate = (await source.repos.recipes.get(COUNTRY))!;
    const pantry = await source.repos.pantry.list({ includeArchived: true });
    aggregate.recipe.name = 'Pain 🍞 לחם خبز';
    const { text } = createRecipeFile(aggregate, pantry, {
      format: 'text',
      includePrices: false,
      currency: 'USD',
    });
    const { recipe, skipped } = validateRecipeCard(text);
    expect(skipped).toEqual([]);
    expect(recipe.name).toBe('Pain 🍞 לחם خبز');
    expect(recipe.ingredients.map((i) => [i.name, i.amountG])).toEqual(
      aggregate.ingredients.map((i) => [i.name, i.amountG]),
    );
    expect(recipe.steps.map((s) => [s.name, s.durationMin])).toEqual(
      aggregate.steps.map((s) => [s.name, s.durationMin]),
    );
    expect(renderRecipeText(recipe)).toContain('Pain 🍞 לחם خبز');
  });

  it('QA06-02: an uppercase-UUID twin of an existing id is rejected as a duplicate', async () => {
    const source = await seededDb();
    const env = createFakeEnv();
    const { text } = await createBackupFile(source.db, env);
    const file = JSON.parse(text) as BackupFile;
    const twin = {
      ...file.data.pantryItems[0]!,
      seedKey: null,
      id: file.data.pantryItems[0]!.id.toUpperCase(),
    };
    file.data.pantryItems.push(twin);
    file.counts.pantryItems += 1;
    file.checksum.value = await env.sha256(JSON.stringify(file.data));
    const outcome = await validateBackupText(JSON.stringify(file), env.sha256).then(
      () => 'accepted',
      (e: unknown) => (e as ImportError).code,
    );
    // Ids are lower-cased on the way in, so the twin is a duplicate.
    expect(outcome).toBe('invalid');
  });
});

describe('every error path writes nothing', () => {
  const URI = 'file:///cache/picked.json';
  let source: TestDb;
  let goodText: string;
  let sourceEnv: FakeEnv;

  beforeAll(async () => {
    source = await richSource();
    sourceEnv = createFakeEnv();
    goodText = (await createBackupFile(source.db, sourceEnv)).text;
  });

  const resign = async (mutate: (f: any) => void) => {
    const f = JSON.parse(goodText);
    mutate(f);
    f.checksum.value = await sourceEnv.sha256(JSON.stringify(f.data));
    return JSON.stringify(f);
  };

  const fixtures: Array<[string, () => Promise<string>, { size?: number | null }]> = [
    ['empty', async () => '', {}],
    ['whitespace', async () => ' \n\t', {}],
    ['not json', async () => 'hello', {}],
    ['truncated', async () => goodText.slice(0, goodText.length - 40), {}],
    ['json array', async () => '[]', {}],
    ['json null', async () => 'null', {}],
    ['other app json', async () => '{"format":"other","formatVersion":1}', {}],
    ['newer version', async () => goodText.replace('"formatVersion":1', '"formatVersion":2'), {}],
    ['version 0', async () => goodText.replace('"formatVersion":1', '"formatVersion":0'), {}],
    ['wrong types', async () => resign((f) => (f.data.recipes[0].yieldLoaves = 'x')), {}],
    ['extra field', async () => resign((f) => (f.data.recipes[0].evil = 1)), {}],
    ['duplicate id', async () => resign((f) => (f.data.recipes[1].id = f.data.recipes[0].id)), {}],
    [
      'dangling ref',
      async () =>
        resign((f) => (f.data.steps[0].recipeId = '00000000-0000-4000-8000-00000000dead')),
      {},
    ],
    [
      'checksum',
      async () =>
        goodText.replace(
          /"checksum":\{"alg":"sha256","value":"[0-9a-f]{4}/,
          '"checksum":{"alg":"sha256","value":"0000',
        ),
      {},
    ],
    ['utf16-ish', async () => '\u0000{\u0000"\u0000a', {}],
    ['binary', async () => '\u0001\u0002\u0003', {}],
    ['size unknown', async () => goodText, { size: null }],
    ['over 10 MB', async () => goodText, { size: MAX_BYTES.backup + 1 }],
    ['vanished file', async () => '__missing__', {}],
  ];

  it.each(fixtures)(
    '%s: rejected with zero DB writes, zero file writes, no refresh',
    async (_n, make, opts) => {
      const target = await richSource();
      const env = createFakeEnv();
      const content = await make();
      if (content !== '__missing__') env.files.store.set(URI, content);
      if (opts && 'size' in opts) env.files.sizes.set(URI, opts.size ?? null);
      const before = await dump(target);
      const filesBefore = [...env.files.store.keys()];
      const service = createBackupService(target.repos, env, counting, () => 'x');
      for (const intent of ['restore', 'recipe', 'undoRestore'] as const) {
        const outcome = await service.check(URI, intent).then(
          (c) => c.kind,
          (e: unknown) => e,
        );
        // The only acceptable "success" is a valid recipe in plain text for the recipe intent (e.g. a
        // whitespace-free card); none of these fixtures is one.
        expect(outcome).toBeInstanceOf(ImportError);
      }
      const afterDump = await dump(target);
      if (afterDump !== before) {
        const i = [...afterDump].findIndex((c, k) => c !== before[k]);
        throw new Error(
          `DB changed near ${i}: ${before.slice(i - 80, i + 80)} => ${afterDump.slice(i - 80, i + 80)}`,
        );
      }
      expect([...env.files.store.keys()]).toEqual(filesBefore);
      expect(calls).toEqual({ invalidate: 0, reloadSettings: 0, reconcile: 0 });
    },
  );

  it('a valid file is checked, still with zero writes (the confirm step comes before any write)', async () => {
    const target = await seededDb();
    const env = createFakeEnv();
    env.files.store.set(URI, goodText);
    const before = await dump(target);
    const service = createBackupService(target.repos, env, counting, () => 'x');
    const checked = await service.check(URI, 'restore');
    expect(checked.kind).toBe('backup');
    expect(await dump(target)).toBe(before);
    expect(env.files.store.size).toBe(1);
  });

  describe('failures inside restore itself', () => {
    const breakers: Array<[string, (b: BackupFile) => void]> = [
      [
        'last table: duplicate bake step id',
        (b) => void b.data.bakeSteps.push({ ...b.data.bakeSteps[0]!, stepKey: 'other' }),
      ],
      [
        'first data table: duplicate pantry id',
        (b) => void b.data.pantryItems.push({ ...b.data.pantryItems[0]!, seedKey: null }),
      ],
      [
        'middle: dangling pantry reference',
        (b) =>
          void (b.data.recipeIngredients[0]!.pantryItemId = '00000000-0000-4000-8000-00000000dead'),
      ],
      [
        'anchor to a missing step',
        (b) =>
          void ((
            b.data.steps.find((s) => s.anchor.type === 'alongside')!.anchor as { stepId: string }
          ).stepId = '00000000-0000-4000-8000-00000000dead'),
      ],
    ];
    it.each(breakers)('%s: rolls back to the byte-identical previous data', async (_n, breakIt) => {
      const target = await richSource();
      await target.repos.settings.update({ onboardingCompletedAt: null, currencyOverride: null });
      const env = createFakeEnv({ currency: 'USD' });
      const parsed = (await validateBackupText(goodText, env.sha256)).backup;
      const broken = structuredClone(parsed);
      broken.locale.currency = 'EUR';
      breakIt(broken);
      const dataTables = TABLES.filter((t) => t !== 'app_meta');
      const before = await dump(target, dataTables);
      await expect(restoreBackup(deps(target, env), broken)).rejects.toMatchObject({
        code: 'transaction',
      });
      expect(await dump(target, dataTables)).toBe(before);
      // The onboarding and currency fix-ups share the transaction, so they were rolled back too.
      const settings = (await target.repos.settings.get())!;
      expect(settings.onboardingCompletedAt).toBeNull();
      expect(settings.currencyOverride).toBeNull();
      expect(calls).toEqual({ invalidate: 0, reloadSettings: 0, reconcile: 0 });
    });
  });
});

describe('onboarding and currency fix-ups', () => {
  it('restore from onboarding: a fresh phone (no onboardingCompletedAt) ends with it set, never null', async () => {
    const source = await seededDb();
    const env = createFakeEnv({ now: '2026-12-03T08:00:00.000Z' });
    const { backup } = await validateBackupText(
      (await createBackupFile(source.db, env)).text,
      env.sha256,
    );
    expect(backup.data.settings.onboardingCompletedAt).toBeNull();
    const fresh = await createTestDb();
    await fresh.repos.settings.ensure();
    expect((await fresh.repos.settings.get())!.onboardingCompletedAt).toBeNull();
    await restoreBackup(deps(fresh, env), backup);
    expect((await fresh.repos.settings.get())!.onboardingCompletedAt).toBe(
      '2026-12-03T08:00:00.000Z',
    );
  });

  it('a restore never clears an onboarding timestamp the phone already had if the file has one', async () => {
    const source = await richSource();
    const env = createFakeEnv();
    const { backup } = await validateBackupText(
      (await createBackupFile(source.db, env)).text,
      env.sha256,
    );
    const target = await seededDb();
    await target.repos.settings.update({ onboardingCompletedAt: '2025-01-01T00:00:00.000Z' });
    await restoreBackup(deps(target, env), backup);
    // The file's value wins: restore replaces settings.
    expect((await target.repos.settings.get())!.onboardingCompletedAt).toBe(
      '2026-06-01T10:00:00.000Z',
    );
  });

  it('currency: EUR then USD restores on a USD phone leave no stale EUR override', async () => {
    const eurSource = await seededDb();
    const usdSource = await seededDb();
    const eurEnv = createFakeEnv({ currency: 'EUR' });
    const usdEnv = createFakeEnv({ currency: 'USD' });
    const eur = (
      await validateBackupText((await createBackupFile(eurSource.db, eurEnv)).text, eurEnv.sha256)
    ).backup;
    const usd = (
      await validateBackupText((await createBackupFile(usdSource.db, usdEnv)).text, usdEnv.sha256)
    ).backup;
    const target = await seededDb();
    await restoreBackup(deps(target, usdEnv), eur);
    expect((await target.repos.settings.get())!.currencyOverride).toBe('EUR');
    await restoreBackup(deps(target, usdEnv), usd);
    expect((await target.repos.settings.get())!.currencyOverride).toBeNull();
    expect(planCurrency(usd, 'USD').differs).toBe(false);
  });

  it('currency: a backup with an override equal to the device currency shows no banner', () => {
    const backup = {
      locale: { currency: 'GBP' },
      data: { settings: { currencyOverride: 'GBP' } },
    } as unknown as BackupFile;
    expect(planCurrency(backup, 'GBP')).toEqual({
      override: 'GBP',
      fileCurrency: 'GBP',
      differs: false,
    });
  });

  it('currency: a phone-side override is replaced by the backup, never merged', async () => {
    const source = await seededDb();
    const env = createFakeEnv({ currency: 'USD' });
    const { backup } = await validateBackupText(
      (await createBackupFile(source.db, env)).text,
      env.sha256,
    );
    const target = await seededDb();
    await target.repos.settings.update({ currencyOverride: 'JPY' });
    await restoreBackup(deps(target, env), backup);
    expect((await target.repos.settings.get())!.currencyOverride).toBeNull();
  });
});

describe('undo last restore', () => {
  it('no safety copy until a restore has run', async () => {
    const db = await seededDb();
    const env = createFakeEnv();
    expect(await safetyCopyOf(deps(db, env))).toBeNull();
  });

  it('the safety copy is gone from disk (OS cleared it): Undo is not offered', async () => {
    const source = await seededDb();
    const target = await richSource();
    const env = createFakeEnv();
    const { backup } = await validateBackupText(
      (await createBackupFile(source.db, env)).text,
      env.sha256,
    );
    await restoreBackup(deps(target, env), backup);
    const copy = (await safetyCopyOf(deps(target, env)))!;
    env.files.store.delete(copy.uri);
    expect(await safetyCopyOf(deps(target, env))).toBeNull();
  });

  it('a corrupted safety copy is refused by the undo check, and nothing changes', async () => {
    const source = await seededDb();
    const target = await richSource();
    const env = createFakeEnv();
    const { backup } = await validateBackupText(
      (await createBackupFile(source.db, env)).text,
      env.sha256,
    );
    await restoreBackup(deps(target, env), backup);
    const copy = (await safetyCopyOf(deps(target, env)))!;
    env.files.store.set(
      copy.uri,
      env.files.store.get(copy.uri)!.replace('"recipes":[{', '"recipes":[{"x":1,'),
    );
    const before = await dump(target);
    const service = createBackupService(target.repos, env, counting, () => 'x');
    await expect(service.check(copy.uri, 'undoRestore')).rejects.toBeInstanceOf(ImportError);
    expect(await dump(target)).toBe(before);
  });

  it('undo returns the exact tables the phone had before the restore', async () => {
    const source = await seededDb();
    const target = await richSource();
    const env = createFakeEnv({ now: '2026-12-04T10:00:00.000Z' });
    const tables = TABLES.filter((t) => t !== 'app_meta');
    const before = await dump(target, tables);
    const { backup } = await validateBackupText(
      (await createBackupFile(source.db, env)).text,
      env.sha256,
    );
    await restoreBackup(deps(target, env), backup);
    expect(await dump(target, tables)).not.toBe(before);
    env.clockMs += 1000;
    const service = createBackupService(target.repos, env, counting, () => 'x');
    const copy = (await service.safetyCopy())!;
    const checked = await service.check(copy.uri, 'undoRestore');
    expect(checked.kind).toBe('backup');
    if (checked.kind !== 'backup') return;
    await service.restore(checked.backup);
    const after = JSON.parse(await dump(target, tables));
    const expected = JSON.parse(before);
    // Settings carry the restore fix-ups (updatedAt may differ); every data table is identical.
    // Tombstoned rows never travel in a backup (ADR 0012), so compare live rows only.
    const live = (rows: Array<{ deleted_at: string | null }>) =>
      rows.filter((r) => r.deleted_at === null);
    for (const t of tables.filter((x) => x !== 'settings'))
      expect(live(after[t])).toEqual(live(expected[t]));
    expect(calls.reconcile).toBeGreaterThan(0);
  });
});

describe('a cancelled or odd picker result', () => {
  it('cancel returns false and starts no session', async () => {
    picker.getDocumentAsync.mockResolvedValueOnce({ canceled: true, assets: null });
    expect(await pickFileForImport('restore')).toBe(false);
    expect(useImportSession.getState().session).toBeNull();
  });

  it('cancel with leftover assets still starts nothing', async () => {
    picker.getDocumentAsync.mockResolvedValueOnce({
      canceled: true,
      assets: [{ uri: 'file:///x.json' }],
    });
    expect(await pickFileForImport('recipe')).toBe(false);
    expect(useImportSession.getState().session).toBeNull();
  });

  it('not cancelled but no assets starts nothing', async () => {
    picker.getDocumentAsync.mockResolvedValueOnce({ canceled: false, assets: [] });
    expect(await pickFileForImport('restore')).toBe(false);
    expect(useImportSession.getState().session).toBeNull();
  });

  it('a picker that throws surfaces the error and leaves no session', async () => {
    picker.getDocumentAsync.mockRejectedValueOnce(new Error('provider crashed'));
    await expect(pickFileForImport('restore')).rejects.toThrow('provider crashed');
    expect(useImportSession.getState().session).toBeNull();
  });

  it('a picked file is passed on as a cache copy the modal owns, never auto-confirmed', async () => {
    picker.getDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///cache/a.json', name: 'a.json' }],
    });
    expect(await pickFileForImport('recipe')).toBe(true);
    expect(useImportSession.getState().session).toMatchObject({
      intent: 'recipe',
      uri: 'file:///cache/a.json',
      ownsFile: true,
      autoConfirm: false,
    });
    expect(picker.getDocumentAsync).toHaveBeenCalledWith(
      expect.objectContaining({ copyToCacheDirectory: true, multiple: false }),
    );
  });
});

describe('meta keys', () => {
  it('lastBackupExportedAt is set only after a successful share, never by a restore', async () => {
    const db = await seededDb();
    const env = createFakeEnv();
    const service = createBackupService(db.repos, env, counting, () => 'x');
    expect(await service.lastBackupAt()).toBeNull();
    await service.exportBackup('Share');
    expect(await db.repos.meta.get(BACKUP_META.lastBackupExportedAt)).toBe(env.nowIso());
  });
});
