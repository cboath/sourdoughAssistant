/** Shared fixtures for the backup tests: an in-memory file system, a fake share sheet, real bakes. Not imported by app code. */
import { createHash, randomUUID } from 'node:crypto';
import { seedDatabase } from '../../../db/seed';
import { createTestDb, type TestDb } from '../../../db/test-utils';
import type { BakeAggregate, RecipeSnapshotV1 } from '../../../db/types';
import type { BackupEnv, FileOps } from '../files';

export const COUNTRY = '5eed0003-0000-4000-8000-000000000001';

export async function seededDb(): Promise<TestDb> {
  const db = await createTestDb();
  await db.repos.settings.ensure({ unitSystem: 'us', temperatureUnit: 'F' });
  await seedDatabase(db.repos);
  return db;
}

export interface FakeFiles extends FileOps {
  store: Map<string, string>;
  /** Overrides the size reported for a URI (null = unknown). */
  sizes: Map<string, number | null>;
  shared: Array<{ uri: string; content: string; mimeType: string; fileName: string }>;
  failWrites: boolean;
  shareAvailableValue: boolean;
  failShare: boolean;
}

export function createFakeFiles(): FakeFiles {
  const files: FakeFiles = {
    store: new Map(),
    sizes: new Map(),
    shared: [],
    failWrites: false,
    shareAvailableValue: true,
    failShare: false,
    async info(uri) {
      if (!files.store.has(uri)) return { exists: false, size: null };
      const override = files.sizes.get(uri);
      if (override !== undefined) return { exists: true, size: override };
      return { exists: true, size: Buffer.byteLength(files.store.get(uri) as string, 'utf8') };
    },
    async readText(uri) {
      const content = files.store.get(uri);
      if (content === undefined) throw new Error('missing');
      return content;
    },
    async writeText(uri, content) {
      if (files.failWrites) throw new Error('disk full');
      files.store.set(uri, content);
    },
    async remove(uri) {
      // Like the real file system, removing a folder removes what is inside it.
      for (const key of [...files.store.keys()]) {
        if (key === uri || key.startsWith(`${uri}/`)) files.store.delete(key);
      }
    },
    async ensureDir() {
      return undefined;
    },
    cacheUri: (name) => `file:///cache/${name}`,
    documentsUri: (path) => `file:///documents/${path}`,
    shareAvailable: async () => files.shareAvailableValue,
    async share(uri) {
      if (files.failShare) throw new Error('share failed');
      files.shared.push({
        uri,
        content: files.store.get(uri) ?? '',
        mimeType: '',
        fileName: uri.split('/').pop() ?? '',
      });
    },
  };
  return files;
}

export interface FakeEnv extends BackupEnv {
  files: FakeFiles;
  clockMs: number;
}

export function createFakeEnv(
  options: { currency?: string; platform?: 'ios' | 'android'; now?: string } = {},
): FakeEnv {
  const env: FakeEnv = {
    files: createFakeFiles(),
    clockMs: new Date(options.now ?? '2026-11-26T18:04:00.000Z').getTime(),
    sha256: async (text) => createHash('sha256').update(text, 'utf8').digest('hex'),
    app: { version: '1.0.0', build: '12', platform: options.platform ?? 'ios' },
    locale: { tag: 'en-US', deviceCurrency: options.currency ?? 'USD' },
    nowIso: () => new Date(env.clockMs).toISOString(),
  };
  return env;
}

/**
 * A bake written straight through the repository (no scheduler, so it runs in plain Node): one
 * recipe snapshot, a cost snapshot with a conversion error, and four steps incl. a fold step.
 */
export async function makeBake(
  db: TestDb,
  options: { recipeId?: string; status?: BakeAggregate['bake']['status'] } = {},
): Promise<BakeAggregate> {
  const aggregate = (await db.repos.recipes.get(options.recipeId ?? COUNTRY))!;
  const itemId = randomUUID();
  const snapshot: RecipeSnapshotV1 = {
    snapshotVersion: 1,
    recipe: {
      id: aggregate.recipe.id,
      name: aggregate.recipe.name,
      yieldLoaves: aggregate.recipe.yieldLoaves,
      doughWeightG: aggregate.recipe.doughWeightG,
      notes: aggregate.recipe.notes,
    },
    ingredients: aggregate.ingredients.map((i) => ({
      id: i.id,
      name: i.name,
      role: i.role,
      amountG: i.amountG,
      levainHydrationPct: i.levainHydrationPct,
      pantry: null,
    })),
    steps: aggregate.steps.map((s) => ({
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
    })),
  };
  const start = Date.UTC(2026, 10, 28, 12, 0, 0);
  const iso = (ms: number) => new Date(ms).toISOString();
  const created = await db.repos.bakes.create({
    bake: {
      status: options.status ?? 'scheduled',
      mode: 'backward',
      requestedReadyAt: iso(start + 6 * 3600_000),
      originalReadyAt: iso(start + 6 * 3600_000),
      plannedReadyAt: iso(start + 6 * 3600_000),
      timeZone: 'America/New_York',
      kitchenTempC: 22,
      ovenCapacity: 1,
      reheatGapMin: 0,
      headsUpMin: 15,
      currencyCode: 'USD',
      ovenSlots: [
        {
          index: 1,
          startAt: iso(start),
          endAt: iso(start + 3600_000),
          loaves: [{ bakeItemId: itemId, loaves: 1 }],
        },
      ],
      notes: 'Weekend bake',
    },
    items: [
      {
        id: itemId,
        recipeId: aggregate.recipe.id,
        loaves: 1,
        scaleFactor: 1,
        recipeSnapshot: snapshot,
        costSnapshot: {
          snapshotVersion: 1,
          currencyCode: 'USD',
          computedAt: iso(start),
          breakdown: {
            lines: [
              {
                lineId: aggregate.ingredients[0]!.id,
                name: 'Bread flour',
                billedG: 450,
                costCents: 72,
                belowOneCent: false,
                sharePct: 51.2,
                status: 'priced',
              },
              {
                lineId: aggregate.ingredients[1]!.id,
                name: 'Honey',
                billedG: 20,
                costCents: null,
                belowOneCent: false,
                sharePct: null,
                status: 'conversionError',
                conversionError: { code: 'missingDensity', unit: 'cup' },
              },
            ],
            batchCents: 139,
            loaves: 1,
            perLoafCents: 139,
            complete: false,
            incompleteLineIds: [aggregate.ingredients[1]!.id],
          },
          sellPriceCents: 417,
          markupBps: 20000,
        },
      },
    ],
    steps: [
      {
        bakeItemId: itemId,
        stepKey: `${itemId}:${aggregate.steps[0]!.id}`,
        sourceStepId: aggregate.steps[0]!.id,
        name: aggregate.steps[0]!.name,
        kind: 'feed',
        durationMin: 480,
        durationSource: 'default',
        minMin: 360,
        maxMin: 600,
        originalPlannedStartAt: iso(start),
        plannedStartAt: iso(start),
        plannedEndAt: iso(start + 480 * 60_000),
      },
      {
        bakeItemId: itemId,
        stepKey: `${itemId}:fold`,
        sourceStepId: null,
        name: 'Stretch and folds',
        kind: 'fold',
        durationMin: 120,
        durationSource: 'default',
        minMin: 120,
        maxMin: 120,
        originalPlannedStartAt: iso(start + 500 * 60_000),
        plannedStartAt: iso(start + 500 * 60_000),
        plannedEndAt: iso(start + 620 * 60_000),
        foldCount: 4,
        foldIntervalMin: 30,
        foldsDone: 1,
        foldTimes: [iso(start + 500 * 60_000)],
      },
      {
        bakeItemId: null,
        stepKey: 'bake:preheat',
        name: 'Preheat oven',
        kind: 'preheat',
        durationMin: 45,
        durationSource: 'default',
        minMin: 45,
        maxMin: 45,
        originalPlannedStartAt: iso(start + 700 * 60_000),
        plannedStartAt: iso(start + 700 * 60_000),
        plannedEndAt: iso(start + 745 * 60_000),
        isAlongside: true,
      },
    ],
  });
  return (await db.repos.bakes.get(created.bake.id)) as BakeAggregate;
}

/** What the mocked `../env` module hands to the screens in component tests. */
export const envHolder: { current: FakeEnv } = { current: createFakeEnv() };
