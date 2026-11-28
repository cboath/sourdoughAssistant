/**
 * ADR 0012 end to end over real data: seeded recipes, a real bake, the real exporter and importer,
 * an in-memory database for the source and for the target phone.
 */
import { createTestDb, type TestDb } from '../../../db/test-utils';
import { seedDatabase } from '../../../db/seed';
import { createBackupFile } from '../export';
import { validateBackupText } from '../import';
import { localCounts, restoreBackup, shownCountsOf, type AfterCommit } from '../restore';
import { createFakeEnv, makeBake, seededDb } from './support';

jest.setTimeout(30_000);

const noop: AfterCommit = {
  invalidate: () => undefined,
  reloadSettings: async () => undefined,
  reconcile: async () => undefined,
};

async function tables(db: TestDb): Promise<Record<string, unknown[]>> {
  const out: Record<string, unknown[]> = {};
  for (const table of [
    'settings',
    'pantry_item',
    'price_history',
    'recipe',
    'recipe_ingredient',
    'step',
    'bake',
    'bake_item',
    'bake_step',
  ]) {
    out[table] = await db.db.all(`SELECT * FROM ${table} ORDER BY id`);
  }
  return out;
}

describe('backup round trip', () => {
  it('exports live data, validates it, and restores it exactly on another phone', async () => {
    const source = await seededDb();
    await makeBake(source);
    const env = createFakeEnv({ platform: 'ios' });
    const { text, fileName } = await createBackupFile(source.db, env);
    expect(fileName).toMatch(/^sourdough-backup-2026-11-2[67]-\d{4}\.json$/);

    const { backup } = await validateBackupText(text, env.sha256);
    expect(backup.data.recipes.length).toBeGreaterThan(0);
    expect(backup.data.bakes).toHaveLength(1);
    expect(backup.data.bakeSteps).toHaveLength(3);
    expect(backup.data.bakeItems[0]?.costSnapshot).not.toBeNull();

    // Another phone with its own, different data.
    const target = await createTestDb();
    await target.repos.settings.ensure();
    await seedDatabase(target.repos);
    await target.repos.recipes.create({
      recipe: { name: 'Only on the target' },
      ingredients: [],
      steps: [],
    });
    const targetEnv = createFakeEnv({ platform: 'android' });
    const result = await restoreBackup(
      { db: target.db, meta: target.repos.meta, env: targetEnv, afterCommit: noop },
      backup,
    );
    expect(result.shown.bakes).toBe(1);

    const a = await tables(source);
    const b = await tables(target);
    // Settings carry the restore fix-up (onboarding completed, currency); compare the rest exactly.
    for (const table of Object.keys(a)) {
      if (table === 'settings') continue;
      expect(b[table]).toEqual(a[table]);
    }
    expect(await localCounts(target.db)).toEqual(shownCountsOf(backup.data));
  });

  it('leaves out tombstoned rows but keeps an archived pantry item a live line uses', async () => {
    const db = await seededDb();
    const recipes = await db.repos.recipes.list();
    const gone = recipes[0]!;
    await db.repos.recipes.softDelete(gone.id);
    const pantry = await db.repos.pantry.list();
    const used = (await db.repos.recipes.get(recipes[1]!.id))!.ingredients.find(
      (i) => i.pantryItemId,
    )!;
    await db.repos.pantry.archive(used.pantryItemId!);
    const env = createFakeEnv();
    const { text } = await createBackupFile(db.db, env);
    const { backup } = await validateBackupText(text, env.sha256);
    expect(backup.data.recipes.map((r) => r.id)).not.toContain(gone.id);
    const archived = backup.data.pantryItems.find((p) => p.id === used.pantryItemId);
    expect(archived?.deletedAt).not.toBeNull();
    expect(backup.data.pantryItems.length).toBeLessThanOrEqual(pantry.length + 1);
  });

  it('forgets the provenance recipe id of a bake item whose recipe was deleted', async () => {
    const db = await seededDb();
    const bake = await makeBake(db);
    await db.repos.recipes.softDelete(bake.items[0]!.recipeId!);
    const env = createFakeEnv();
    const { text } = await createBackupFile(db.db, env);
    const { backup } = await validateBackupText(text, env.sha256);
    expect(backup.data.bakeItems[0]?.recipeId).toBeNull();
  });
});
