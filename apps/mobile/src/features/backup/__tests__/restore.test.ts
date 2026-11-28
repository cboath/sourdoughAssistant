/** Restore fix-ups (onboarding, currency), the safety copy, and the after-commit refresh. */
import type { TestDb } from '../../../db/test-utils';
import { createBackupFile } from '../export';
import { validateBackupText } from '../import';
import { BACKUP_META } from '../limits';
import {
  planCurrency,
  restoreBackup,
  safetyCopyOf,
  shownCountsOf,
  type AfterCommit,
} from '../restore';
import type { BackupFile } from '../schema';
import { createFakeEnv, makeBake, seededDb, type FakeEnv } from './support';

jest.setTimeout(30_000);

const noop: AfterCommit = {
  invalidate: () => undefined,
  reloadSettings: async () => undefined,
  reconcile: async () => undefined,
};

async function backupOf(
  db: TestDb,
  env: FakeEnv,
  edit?: (file: BackupFile) => void,
): Promise<BackupFile> {
  const { text } = await createBackupFile(db.db, env);
  if (!edit) return (await validateBackupText(text, env.sha256)).backup;
  const copy = JSON.parse(text) as BackupFile;
  edit(copy);
  copy.checksum.value = await env.sha256(JSON.stringify(copy.data));
  return (await validateBackupText(JSON.stringify(copy), env.sha256)).backup;
}

const deps = (db: TestDb, env: FakeEnv, afterCommit: AfterCommit = noop) => ({
  db: db.db,
  meta: db.repos.meta,
  env,
  afterCommit,
});

describe('restore settings fix-ups', () => {
  it('sets onboardingCompletedAt to now when the backup has none, and keeps it when it has one', async () => {
    const source = await seededDb();
    const env = createFakeEnv({ now: '2026-12-01T09:00:00.000Z' });
    const target = await seededDb();

    const unfinished = await backupOf(source, env);
    expect(unfinished.data.settings.onboardingCompletedAt).toBeNull();
    await restoreBackup(deps(target, env), unfinished);
    expect((await target.repos.settings.get())?.onboardingCompletedAt).toBe(
      '2026-12-01T09:00:00.000Z',
    );

    await source.repos.settings.update({ onboardingCompletedAt: '2026-06-01T10:00:00.000Z' });
    const finished = await backupOf(source, env);
    await restoreBackup(deps(target, env), finished);
    expect((await target.repos.settings.get())?.onboardingCompletedAt).toBe(
      '2026-06-01T10:00:00.000Z',
    );
  });

  it('keeps a EUR backup in EUR on a USD phone (override) and shows it in the plan', async () => {
    const source = await seededDb();
    const eurEnv = createFakeEnv({ currency: 'EUR' });
    const backup = await backupOf(source, eurEnv);
    expect(backup.locale.currency).toBe('EUR');
    expect(planCurrency(backup, 'USD')).toEqual({
      override: 'EUR',
      fileCurrency: 'EUR',
      differs: true,
    });

    const target = await seededDb();
    await restoreBackup(deps(target, createFakeEnv({ currency: 'USD' })), backup);
    expect((await target.repos.settings.get())?.currencyOverride).toBe('EUR');
  });

  it('adds no override when the currencies match, and keeps a backup override as it is', async () => {
    const source = await seededDb();
    const env = createFakeEnv({ currency: 'USD' });
    const same = await backupOf(source, env);
    expect(planCurrency(same, 'USD')).toEqual({
      override: null,
      fileCurrency: 'USD',
      differs: false,
    });

    await source.repos.settings.update({ currencyOverride: 'GBP' });
    const withOverride = await backupOf(source, env);
    expect(withOverride.locale.currency).toBe('GBP');
    expect(planCurrency(withOverride, 'USD').override).toBe('GBP');
    expect(planCurrency(withOverride, 'GBP')).toMatchObject({ override: 'GBP', differs: false });
  });
});

describe('safety copy and refresh', () => {
  it('writes pre-restore-<ts>.json, records lastRestoreSafetyAt, and keeps only the last copy', async () => {
    const source = await seededDb();
    const target = await seededDb();
    await target.repos.recipes.create({ recipe: { name: 'Mine' }, ingredients: [], steps: [] });
    const env = createFakeEnv({ now: '2026-12-01T09:00:00.000Z' });
    const backup = await backupOf(source, env);

    await restoreBackup(deps(target, env), backup);
    const first = await safetyCopyOf(deps(target, env));
    expect(first?.at).toBe('2026-12-01T09:00:00.000Z');
    expect(first?.uri).toBe('file:///documents/backups/pre-restore-20261201090000000.json');
    // The safety copy is a valid backup of what was on the phone before.
    const safety = await validateBackupText(env.files.store.get(first!.uri)!, env.sha256);
    expect(safety.backup.data.recipes.map((r) => r.name)).toContain('Mine');

    env.clockMs += 60_000;
    await restoreBackup(deps(target, env), backup);
    const second = await safetyCopyOf(deps(target, env));
    expect(second?.at).toBe('2026-12-01T09:01:00.000Z');
    expect(env.files.store.has(first!.uri)).toBe(false);
    expect([...env.files.store.keys()].filter((k) => k.includes('pre-restore'))).toHaveLength(1);
  });

  it('undo: the safety copy restores what was there, and itself becomes a copy of what it replaced', async () => {
    const source = await seededDb();
    const target = await seededDb();
    await target.repos.recipes.create({ recipe: { name: 'Mine' }, ingredients: [], steps: [] });
    const env = createFakeEnv({ now: '2026-12-01T09:00:00.000Z' });
    await restoreBackup(deps(target, env), await backupOf(source, env));
    expect((await target.repos.recipes.list()).map((r) => r.name)).not.toContain('Mine');

    env.clockMs += 5_000;
    const safety = (await safetyCopyOf(deps(target, env)))!;
    const undone = (await validateBackupText(env.files.store.get(safety.uri)!, env.sha256)).backup;
    await restoreBackup(deps(target, env), undone);
    expect((await target.repos.recipes.list()).map((r) => r.name)).toContain('Mine');
    // Pressing it twice loses nothing: the new safety copy holds the source's data again.
    const again = (await safetyCopyOf(deps(target, env)))!;
    const copy = await validateBackupText(env.files.store.get(again.uri)!, env.sha256);
    expect(copy.backup.data.recipes.map((r) => r.name)).not.toContain('Mine');
  });

  it('runs invalidate, settings reload and a rebuild reconcile after commit, in that order', async () => {
    const source = await seededDb();
    const target = await seededDb();
    const env = createFakeEnv();
    const order: string[] = [];
    await restoreBackup(
      deps(target, env, {
        invalidate: () => void order.push('invalidate'),
        reloadSettings: async () => void order.push('settings'),
        reconcile: async () => void order.push('reconcile'),
      }),
      await backupOf(source, env),
      (stage) => order.push(`stage:${stage}`),
    );
    expect(order).toEqual([
      'stage:safety',
      'stage:replace',
      'invalidate',
      'settings',
      'stage:reminders',
      'reconcile',
    ]);
  });

  it('a failing refresh step never fails the restore', async () => {
    const source = await seededDb();
    const target = await seededDb();
    const env = createFakeEnv();
    const result = await restoreBackup(
      deps(target, env, {
        invalidate: () => {
          throw new Error('x');
        },
        reloadSettings: async () => {
          throw new Error('x');
        },
        reconcile: async () => {
          throw new Error('x');
        },
      }),
      await backupOf(source, env),
    );
    expect(result.shown.recipes).toBeGreaterThan(0);
  });

  it('counts come from validated data, never from the file claim', async () => {
    const source = await seededDb();
    await makeBake(source, { status: 'active' });
    await makeBake(source, { status: 'completed' });
    const backup = await backupOf(source, createFakeEnv());
    const shown = shownCountsOf(backup.data);
    expect(shown.bakes).toBe(2);
    expect(shown.openBakes).toBe(1);
    expect(shown.recipes).toBe(backup.data.recipes.length);
  });

  it('does not touch app_meta except lastRestoreSafetyAt', async () => {
    const source = await seededDb();
    const target = await seededDb();
    await target.repos.meta.set('installId', 'abc');
    await target.repos.meta.set(BACKUP_META.lastBackupExportedAt, 'earlier');
    const env = createFakeEnv();
    await restoreBackup(deps(target, env), await backupOf(source, env));
    expect(await target.repos.meta.get('installId')).toBe('abc');
    expect(await target.repos.meta.get(BACKUP_META.lastBackupExportedAt)).toBe('earlier');
    expect(await target.repos.meta.get(BACKUP_META.lastRestoreSafetyAt)).not.toBeNull();
  });
});
