/**
 * Test plan, "Backup and import parsing": each malformed fixture is rejected with the right error
 * and zero writes (ADR 0012, SEC-01 M3 and M4).
 */
import type { TestDb } from '../../../db/test-utils';
import { createBackupFile } from '../export';
import { ImportError, checkImportFile, validateBackupText, type ImportErrorCode } from '../import';
import { MAX_BYTES, PARENT_CAPS, ROW_CAPS } from '../limits';
import { restoreBackup, RestoreError, type AfterCommit } from '../restore';
import type { BackupFile } from '../schema';
import { createFakeEnv, makeBake, seededDb, type FakeEnv } from './support';

jest.setTimeout(30_000);

const noop: AfterCommit = {
  invalidate: () => undefined,
  reloadSettings: async () => undefined,
  reconcile: async () => undefined,
};

let db: TestDb;
let env: FakeEnv;
let good: BackupFile;
let goodText: string;

beforeAll(async () => {
  db = await seededDb();
  await makeBake(db);
  env = createFakeEnv();
  goodText = (await createBackupFile(db.db, env)).text;
  good = JSON.parse(goodText) as BackupFile;
});

/** Re-signs a mutated copy so the checksum is right and the schema or integrity layer is what fails. */
async function sign(mutate: (file: BackupFile) => void): Promise<string> {
  const copy = JSON.parse(goodText) as BackupFile;
  mutate(copy);
  copy.checksum.value = await env.sha256(JSON.stringify(copy.data));
  return JSON.stringify(copy);
}

async function codeOf(text: string): Promise<ImportErrorCode | 'ok'> {
  try {
    await validateBackupText(text, env.sha256);
    return 'ok';
  } catch (error) {
    if (error instanceof ImportError) return error.code;
    throw error;
  }
}

const detailsOf = async (text: string) => {
  try {
    await validateBackupText(text, env.sha256);
  } catch (error) {
    return (error as ImportError).details;
  }
  return [];
};

describe('validateBackupText', () => {
  it('accepts a valid file, with or without a BOM', async () => {
    expect(await codeOf(goodText)).toBe('ok');
    expect(await codeOf(`\uFEFF${goodText}`)).toBe('ok');
  });

  it('rejects text that is not JSON, truncated JSON, an array and other formats', async () => {
    expect(await codeOf('hello')).toBe('notOurs');
    expect(await codeOf(goodText.slice(0, goodText.length / 2))).toBe('notOurs');
    expect(await codeOf('[1,2,3]')).toBe('notOurs');
    expect(await codeOf('null')).toBe('notOurs');
    expect(await codeOf(JSON.stringify({ format: 'something-else', formatVersion: 1 }))).toBe(
      'notOurs',
    );
    expect(await codeOf('{"a":'.repeat(50_000))).toBe('notOurs');
  });

  it('rejects a newer formatVersion and a nonsense one', async () => {
    expect(await codeOf(JSON.stringify({ ...good, formatVersion: 2 }))).toBe('newerVersion');
    expect(await codeOf(JSON.stringify({ ...good, formatVersion: 0 }))).toBe('invalid');
    expect(await codeOf(JSON.stringify({ ...good, formatVersion: '1' }))).toBe('invalid');
  });

  it('rejects wrong types, with a path and code and never the file content', async () => {
    const text = await sign((f) => {
      (f.data.recipes[0] as unknown as { yieldLoaves: string }).yieldLoaves = 'SECRET-VALUE';
    });
    const details = await detailsOf(text);
    expect(details[0]).toEqual({ path: 'data.recipes[0].yieldLoaves', code: 'invalid_type' });
    expect(JSON.stringify(details)).not.toContain('SECRET-VALUE');
  });

  it('rejects extra fields at every level (strict objects)', async () => {
    expect(await codeOf(JSON.stringify({ ...good, extra: 1 }))).toBe('invalid');
    expect(
      await codeOf(
        await sign((f) => {
          (f.data.recipes[0] as unknown as Record<string, unknown>).evil = 1;
        }),
      ),
    ).toBe('invalid');
    expect(
      await codeOf(
        await sign((f) => {
          (f.data.bakeItems[0]!.recipeSnapshot as unknown as Record<string, unknown>).extra = {};
        }),
      ),
    ).toBe('invalid');
    expect(
      await codeOf(
        await sign((f) => {
          (
            f.data.bakeItems[0]!.costSnapshot!.breakdown.lines[0] as unknown as Record<
              string,
              unknown
            >
          ).x = 1;
        }),
      ),
    ).toBe('invalid');
  });

  it('is not fooled by __proto__ keys', async () => {
    const poisoned = goodText.replace('"data":{', '"data":{"__proto__":{"polluted":true},');
    expect(await codeOf(poisoned)).toBe('invalid');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('rejects the 10 MB size cap by UTF-8 length', async () => {
    const huge = `${goodText.slice(0, -1)},"pad":"${'é'.repeat(MAX_BYTES.backup / 2)}"}`;
    expect(await codeOf(huge)).toBe('tooLargeBackup');
  });

  it('rejects duplicate ids, dangling references and duplicate seed keys', async () => {
    expect(
      await codeOf(
        await sign((f) => {
          f.data.recipes[1]!.id = f.data.recipes[0]!.id;
        }),
      ),
    ).toBe('invalid');
    const dup = await detailsOf(
      await sign((f) => {
        f.data.pantryItems[1]!.id = f.data.pantryItems[0]!.id;
        f.counts.pantryItems = f.data.pantryItems.length;
      }),
    );
    expect(dup.map((d) => d.code)).toContain('duplicate_id');
    const dangling = await detailsOf(
      await sign((f) => {
        f.data.recipeIngredients[0]!.recipeId = '00000000-0000-4000-8000-00000000dead';
      }),
    );
    expect(dangling).toContainEqual({
      path: 'data.recipeIngredients[0].recipeId',
      code: 'missing_reference',
    });
    const seeds = await detailsOf(
      await sign((f) => {
        f.data.recipes[1]!.seedKey = f.data.recipes[0]!.seedKey;
      }),
    );
    expect(seeds.map((d) => d.code)).toContain('duplicate_seed_key');
  });

  it('rejects anchors that leave their recipe or form a chain', async () => {
    const cross = await detailsOf(
      await sign((f) => {
        const alongside = f.data.steps.find((s) => s.anchor.type === 'alongside')!;
        const other = f.data.steps.find((s) => s.recipeId !== alongside.recipeId)!;
        (alongside.anchor as { stepId: string }).stepId = other.id;
      }),
    );
    expect(cross.map((d) => d.code)).toContain('anchor_cross_recipe');
    const missing = await detailsOf(
      await sign((f) => {
        const alongside = f.data.steps.find((s) => s.anchor.type === 'alongside')!;
        (alongside.anchor as { stepId: string }).stepId = '00000000-0000-4000-8000-00000000dead';
      }),
    );
    expect(missing.map((d) => d.code)).toContain('missing_reference');
  });

  it('runs core validateSteps on recipes and bake snapshots', async () => {
    const recipe = await detailsOf(
      await sign((f) => {
        // Two oven phases: a bake step, then another kind, then a bake step again.
        const steps = f.data.steps.filter((s) => s.recipeId === f.data.recipes[0]!.id);
        const seq = steps.filter((s) => s.anchor.type === 'sequential');
        seq[0]!.kind = 'bake';
        seq[2]!.kind = 'bake';
      }),
    );
    expect(recipe.some((d) => d.code.startsWith('steps_'))).toBe(true);
    const snapshot = await detailsOf(
      await sign((f) => {
        const steps = f.data.bakeItems[0]!.recipeSnapshot.steps;
        steps.forEach((s) => (s.anchor = { type: 'sequential' }));
        steps[0]!.minMin = steps[0]!.durationMin + 1;
      }),
    );
    expect(snapshot.length).toBeGreaterThan(0);
  });

  it('rejects out-of-range values the DB would refuse', async () => {
    const bad = async (mutate: (f: BackupFile) => void) => codeOf(await sign(mutate));
    expect(await bad((f) => void (f.data.recipes[0]!.yieldLoaves = 0))).toBe('invalid');
    expect(await bad((f) => void (f.data.settings.ovenCapacity = 99))).toBe('invalid');
    expect(await bad((f) => void (f.data.recipes[0]!.name = 'x'.repeat(201)))).toBe('invalid');
    expect(await bad((f) => void (f.data.recipes[0]!.name = '‮​ '))).toBe('invalid');
    expect(await bad((f) => void (f.data.recipes[0]!.tags = Array(21).fill('a')))).toBe('invalid');
    expect(await bad((f) => void (f.data.recipes[0]!.createdAt = 'yesterday'))).toBe('invalid');
    expect(await bad((f) => void (f.data.recipes[0]!.id = 'not-a-uuid'))).toBe('invalid');
    expect(await bad((f) => void (f.data.pantryItems[0]!.packageSize = 1e-300))).toBe('invalid');
    expect(
      await bad((f) => {
        const priced = f.data.pantryItems.find((p) => p.packageSize !== null)!;
        priced.packageSize = 0.001;
        priced.packageUnit = 'g';
      }),
    ).toBe('invalid');
    expect(
      await bad((f) => {
        const priced = f.data.pantryItems.find((p) => p.packagePriceCents !== null)!;
        priced.packagePriceCents = null;
      }),
    ).toBe('invalid');
  });

  it('cleans names (control and bidi characters out) instead of storing them', async () => {
    const { backup } = await validateBackupText(
      await sign((f) => {
        f.data.recipes[0]!.name = 'Co‮un​try\u0000 loaf⁦';
        f.data.recipes[0]!.notes = 'a\nb⁧c\u0007';
      }),
      env.sha256,
    );
    expect(backup.data.recipes[0]!.name).toBe('Co untry loaf');
    expect(backup.data.recipes[0]!.notes).toBe('a\nbc');
  });

  it('detects a changed file with a checksum mismatch, but reports schema problems first', async () => {
    const tampered = JSON.parse(goodText) as BackupFile;
    tampered.data.recipes[0]!.favorite = !tampered.data.recipes[0]!.favorite;
    expect(await codeOf(JSON.stringify(tampered))).toBe('checksumMismatch');
    tampered.data.recipes[0]!.yieldLoaves = -1;
    expect(await codeOf(JSON.stringify(tampered))).toBe('invalid');
  });

  it('cross-checks the counts the file claims, and never trusts them', async () => {
    const details = await detailsOf(
      await sign((f) => {
        f.counts.recipes += 1;
      }),
    );
    expect(details).toContainEqual({ path: 'counts.recipes', code: 'counts_mismatch' });
  });

  it('caps open bakes, steps per recipe and rows per table (SEC-M45-09)', async () => {
    const manyOpen = await detailsOf(
      await sign((f) => {
        const base = f.data.bakes[0]!;
        for (let i = 0; i < PARENT_CAPS.openBakes; i += 1) {
          f.data.bakes.push({
            ...base,
            id: `00000000-0000-4000-8000-0000000b${String(i).padStart(4, '0')}`,
          });
        }
        f.counts.bakes = f.data.bakes.length;
      }),
    );
    expect(manyOpen.map((d) => d.code)).toContain('too_many_open_bakes');

    const manySteps = await detailsOf(
      await sign((f) => {
        const last = f.data.steps[f.data.steps.length - 1]!;
        for (let i = 0; i <= PARENT_CAPS.stepsPerRecipe; i += 1) {
          f.data.steps.push({
            ...last,
            id: `00000000-0000-4000-8000-0000000c${String(i).padStart(4, '0')}`,
            position: 200 + i,
          });
        }
        f.counts.steps = f.data.steps.length;
      }),
    );
    expect(manySteps.map((d) => d.code)).toContain('too_many_steps');

    const rows = JSON.parse(goodText) as { data: { priceHistory: unknown[] } };
    rows.data.priceHistory = new Array(ROW_CAPS.priceHistory + 1).fill(0);
    expect(await detailsOf(JSON.stringify(rows))).toEqual([
      { path: 'data.priceHistory', code: 'too_many_rows' },
    ]);
  });
});

describe('checkImportFile (the picked file)', () => {
  const deps = () => ({ files: env.files, sha256: env.sha256 });
  const uri = 'file:///cache/picked.json';
  const code = async (intent: 'restore' | 'recipe' | 'undoRestore' = 'restore') => {
    try {
      await checkImportFile(deps(), uri, intent);
      return 'ok';
    } catch (error) {
      return (error as ImportError).code;
    }
  };

  beforeEach(() => {
    env.files.store.clear();
    env.files.sizes.clear();
  });

  it('accepts a valid backup and reports the stages in order', async () => {
    env.files.store.set(uri, goodText);
    const stages: string[] = [];
    const checked = await checkImportFile(deps(), uri, 'restore', (s) => stages.push(s));
    expect(checked.kind).toBe('backup');
    expect(stages).toEqual(['size', 'read', 'check', 'links']);
  });

  it('rejects an unknown size and an oversize file before reading it', async () => {
    env.files.store.set(uri, goodText);
    const read = jest.spyOn(env.files, 'readText');
    env.files.sizes.set(uri, null);
    expect(await code()).toBe('sizeUnknown');
    env.files.sizes.set(uri, MAX_BYTES.backup + 1);
    expect(await code()).toBe('tooLargeBackup');
    expect(read).not.toHaveBeenCalled();
    read.mockRestore();
  });

  it('rejects missing, empty and whitespace-only files', async () => {
    expect(await code()).toBe('readFailed');
    env.files.store.set(uri, '');
    expect(await code()).toBe('empty');
    env.files.store.set(uri, '  \n ');
    expect(await code()).toBe('empty');
  });

  it('rejects UTF-16 bytes read as UTF-8, and binary garbage', async () => {
    env.files.store.set(uri, '\u0000{\u0000"\u0000f\u0000');
    expect(await code()).toBe('textNothingParsed');
    env.files.store.set(uri, '{\u0000\u0001\u0002');
    expect(await code()).toBe('notOurs');
  });

  it('never lets a backup through "Import recipe", and never reads a recipe as an undo', async () => {
    env.files.store.set(uri, goodText);
    expect(await code('recipe')).toBe('wrongKindBackup');
    env.files.store.set(uri, 'Sourdough\nIngredients\n500 g Flour (flour)\n');
    expect(await code('undoRestore')).toBe('invalid');
  });

  it('applies the 1 MB recipe cap to the picked size', async () => {
    env.files.store.set(uri, '{"format":"sourdough-assistant/recipe"}');
    env.files.sizes.set(uri, MAX_BYTES.recipe + 1);
    expect(await code('recipe')).toBe('tooLargeRecipe');
  });
});

describe('restore is all or nothing', () => {
  it('leaves every table byte-identical when a row fails inside the transaction', async () => {
    const target = await seededDb();
    await makeBake(target);
    const snapshot = async () =>
      JSON.stringify([
        await target.db.all('SELECT * FROM recipe ORDER BY id'),
        await target.db.all('SELECT * FROM step ORDER BY id'),
        await target.db.all('SELECT * FROM pantry_item ORDER BY id'),
        await target.db.all('SELECT * FROM bake ORDER BY id'),
        await target.db.all('SELECT * FROM bake_step ORDER BY id'),
        await target.db.all('SELECT * FROM settings'),
      ]);
    const before = await snapshot();

    // Valid for the schema, but a step anchor points at a step that is not in the file: the
    // foreign key fails at commit, after every table was already deleted and refilled.
    const broken = JSON.parse(goodText) as BackupFile;
    const alongside = broken.data.steps.find((s) => s.anchor.type === 'alongside')!;
    (alongside.anchor as { stepId: string }).stepId = '00000000-0000-4000-8000-00000000dead';
    const targetEnv = createFakeEnv();
    await expect(
      restoreBackup(
        { db: target.db, meta: target.repos.meta, env: targetEnv, afterCommit: noop },
        broken,
      ),
    ).rejects.toMatchObject({ code: 'transaction' });
    expect(await snapshot()).toBe(before);
  });

  it('writes nothing when the safety copy cannot be saved', async () => {
    const target = await seededDb();
    const before = JSON.stringify(await target.db.all('SELECT * FROM recipe ORDER BY id'));
    const targetEnv = createFakeEnv();
    targetEnv.files.failWrites = true;
    const reconcile = jest.fn();
    await expect(
      restoreBackup(
        {
          db: target.db,
          meta: target.repos.meta,
          env: targetEnv,
          afterCommit: { ...noop, reconcile },
        },
        good,
      ),
    ).rejects.toBeInstanceOf(RestoreError);
    expect(JSON.stringify(await target.db.all('SELECT * FROM recipe ORDER BY id'))).toBe(before);
    expect(reconcile).not.toHaveBeenCalled();
    expect(await target.repos.meta.get('lastRestoreSafetyAt')).toBeNull();
  });
});
