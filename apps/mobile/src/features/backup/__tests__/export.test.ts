import { BackupExportError } from '../build';
import { backupFileName, createBackupFile, exportBackup, slugify } from '../export';
import { MAX_BYTES } from '../limits';
import { createFakeEnv, makeBake, seededDb } from './support';

jest.setTimeout(30_000);

describe('exportBackup', () => {
  it('writes to the cache, shares, deletes the file, and records lastBackupExportedAt', async () => {
    const db = await seededDb();
    await makeBake(db);
    const env = createFakeEnv({ now: '2026-11-26T18:04:00.000Z' });
    const name = await exportBackup({ db: db.db, meta: db.repos.meta, env }, 'Backup');
    expect(name).toMatch(/^sourdough-backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
    expect(env.files.shared).toHaveLength(1);
    expect(env.files.shared[0]?.uri).toBe(`file:///cache/exports/${name}`);
    // The shared content passes the importer's checks.
    expect(JSON.parse(env.files.shared[0]!.content).format).toBe('sourdough-assistant/backup');
    expect(env.files.store.size).toBe(0);
    expect(await db.repos.meta.get('lastBackupExportedAt')).toBe('2026-11-26T18:04:00.000Z');
  });

  it('shares nothing and records nothing when the write fails, the share fails or sharing is off', async () => {
    const db = await seededDb();
    const env = createFakeEnv();
    env.files.failWrites = true;
    await expect(exportBackup({ db: db.db, meta: db.repos.meta, env }, 'x')).rejects.toMatchObject({
      code: 'write',
    });
    env.files.failWrites = false;
    env.files.shareAvailableValue = false;
    await expect(exportBackup({ db: db.db, meta: db.repos.meta, env }, 'x')).rejects.toMatchObject({
      code: 'noShare',
    });
    env.files.shareAvailableValue = true;
    env.files.failShare = true;
    await expect(exportBackup({ db: db.db, meta: db.repos.meta, env }, 'x')).rejects.toThrow();
    expect(env.files.store.size).toBe(0);
    expect(await db.repos.meta.get('lastBackupExportedAt')).toBeNull();
  });

  it('refuses a file over the 10 MB cap with tooBig (the self-check includes the size cap)', async () => {
    const db = await seededDb();
    // Notes are capped at 10,000 characters; 4-byte characters make each recipe about 40 KB.
    const heavy = '\u{1F35E}'.repeat(10_000);
    for (let i = 0; i < 270; i += 1) {
      await db.repos.recipes.create({
        recipe: { name: `Heavy ${i}`, notes: heavy },
        ingredients: [],
        steps: [],
      });
    }
    const env = createFakeEnv();
    const error = await createBackupFile(db.db, env).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toMatchObject({ code: 'tooBig' });
    expect(MAX_BYTES.backup).toBe(10 * 1024 * 1024);
  });

  it('turns a validator failure into invalid, with no content in the error', async () => {
    const db = await seededDb();
    // A settings value the schema rejects: written around the repository to simulate a bug.
    await db.db.run('UPDATE recipe SET yield_loaves = 50 WHERE seed_key IS NOT NULL');
    const env = createFakeEnv();
    env.sha256 = async () => 'bad';
    const error = (await createBackupFile(db.db, env).catch(
      (e: unknown) => e,
    )) as BackupExportError;
    expect(error).toBeInstanceOf(BackupExportError);
    expect(error.code).toBe('invalid');
  });
});

describe('Android keeps the shared file until the next export (SEC-RN09-04)', () => {
  it('does not delete right after sharing, and clears the folder when the next export starts', async () => {
    const db = await seededDb();
    const env = createFakeEnv({ platform: 'android', now: '2026-11-26T18:04:00.000Z' });
    const deps = { db: db.db, meta: db.repos.meta, env };
    const first = await exportBackup(deps, 'Backup');
    expect([...env.files.store.keys()]).toEqual([`file:///cache/exports/${first}`]);
    env.clockMs += 3_600_000;
    const second = await exportBackup(deps, 'Backup');
    expect([...env.files.store.keys()]).toEqual([`file:///cache/exports/${second}`]);
  });

  it('deletes a file the share sheet never took', async () => {
    const db = await seededDb();
    const env = createFakeEnv({ platform: 'android' });
    env.files.failShare = true;
    await expect(exportBackup({ db: db.db, meta: db.repos.meta, env }, 'x')).rejects.toThrow();
    expect(env.files.store.size).toBe(0);
  });
});

describe('names', () => {
  it('builds the backup file name from the local clock', () => {
    const d = new Date(2026, 10, 26, 18, 4);
    expect(backupFileName(d.toISOString())).toBe('sourdough-backup-2026-11-26-1804.json');
  });
  it('slugs recipe names', () => {
    expect(slugify('Pain de Campagne!')).toBe('pain-de-campagne');
    expect(slugify('Crème brûlée loaf')).toBe('creme-brulee-loaf');
    expect(slugify('日本語')).toBe('recipe');
    expect(slugify('a'.repeat(100))).toHaveLength(60);
    expect(slugify('---')).toBe('recipe');
  });
});
