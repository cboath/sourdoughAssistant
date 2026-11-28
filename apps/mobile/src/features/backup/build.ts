/**
 * Reads the live data out of the database and builds the backup envelope (ADR 0012). Live rows
 * only: tombstoned rows are left out, except archived pantry items that a live recipe line still
 * points at (otherwise the line would dangle). The read runs in one transaction, so the file is a
 * consistent snapshot even if a write is queued behind it.
 */
import type { SqlDatabase } from '../../db/adapter';
import {
  toBake,
  toBakeItem,
  toBakeStep,
  type BakeItemRow,
  type BakeRow,
  type BakeStepRow,
} from '../../db/mappers/bake';
import {
  toPantryItem,
  toPriceHistory,
  type PantryItemRow,
  type PriceHistoryRow,
} from '../../db/mappers/pantry';
import {
  toIngredient,
  toRecipe,
  toStep,
  type IngredientRow,
  type RecipeRow,
  type StepRow,
} from '../../db/mappers/recipe';
import { toSettings, type SettingsRow } from '../../db/mappers/settings';
import { FORMAT, CURRENT_BACKUP_VERSION } from './limits';
import { countsOf } from './integrity';
import type { BackupEnv } from './files';
import type { BackupData, BackupFile } from './schema';

/** An export that could not be made. The codes map to the alert copy in DS-04 section 9.5. */
export type BackupExportCode = 'noData' | 'write' | 'tooBig' | 'invalid' | 'noShare';

export class BackupExportError extends Error {
  readonly code: BackupExportCode;
  /** Path and code pairs from the self-check, for diagnostics counts only. */
  readonly issueCount: number;
  constructor(code: BackupExportCode, issueCount = 0) {
    super(`Backup export failed: ${code}`);
    this.name = 'BackupExportError';
    this.code = code;
    this.issueCount = issueCount;
  }
}

/** A live row has no tombstone to carry into the file. */
function withoutTombstone<T extends { deletedAt: string | null }>(row: T): Omit<T, 'deletedAt'> {
  const copy: Partial<T> = { ...row };
  delete copy.deletedAt;
  return copy as Omit<T, 'deletedAt'>;
}

/** The live data as plain camelCase rows. Not yet validated: `createBackupText` does that. */
export async function readBackupData(db: SqlDatabase): Promise<BackupData> {
  return db.transaction(async (tx) => {
    const settingsRow = await tx.get<SettingsRow>(
      'SELECT * FROM settings WHERE id = $id AND deleted_at IS NULL',
      { $id: 'settings' },
    );
    if (!settingsRow) throw new BackupExportError('noData');

    const recipes = (
      await tx.all<RecipeRow>(
        'SELECT * FROM recipe WHERE deleted_at IS NULL ORDER BY created_at, id',
      )
    ).map(toRecipe);
    const recipeIds = new Set(recipes.map((r) => r.id));

    const recipeIngredients = (
      await tx.all<IngredientRow>(
        `SELECT i.* FROM recipe_ingredient i JOIN recipe r ON r.id = i.recipe_id
         WHERE i.deleted_at IS NULL AND r.deleted_at IS NULL ORDER BY i.recipe_id, i.position, i.id`,
      )
    ).map(toIngredient);
    const steps = (
      await tx.all<StepRow>(
        `SELECT s.* FROM step s JOIN recipe r ON r.id = s.recipe_id
         WHERE s.deleted_at IS NULL AND r.deleted_at IS NULL ORDER BY s.recipe_id, s.position, s.id`,
      )
    ).map(toStep);

    const pantryItems = (
      await tx.all<PantryItemRow>(
        `SELECT * FROM pantry_item
         WHERE deleted_at IS NULL OR id IN (
           SELECT i.pantry_item_id FROM recipe_ingredient i JOIN recipe r ON r.id = i.recipe_id
           WHERE i.deleted_at IS NULL AND r.deleted_at IS NULL AND i.pantry_item_id IS NOT NULL)
         ORDER BY created_at, id`,
      )
    ).map(toPantryItem);
    const pantryIds = new Set(pantryItems.map((p) => p.id));
    const priceHistory = (
      await tx.all<PriceHistoryRow>(
        'SELECT * FROM price_history WHERE deleted_at IS NULL ORDER BY created_at, id',
      )
    )
      .map(toPriceHistory)
      .filter((row) => pantryIds.has(row.pantryItemId));

    const bakes = (
      await tx.all<BakeRow>('SELECT * FROM bake WHERE deleted_at IS NULL ORDER BY created_at, id')
    ).map(toBake);
    const bakeIds = new Set(bakes.map((b) => b.id));
    const bakeItems = (
      await tx.all<BakeItemRow>(
        'SELECT * FROM bake_item WHERE deleted_at IS NULL ORDER BY bake_id, position, id',
      )
    )
      .map(toBakeItem)
      .filter((row) => bakeIds.has(row.bakeId))
      // `recipeId` is provenance only (the snapshot is authoritative), so a deleted recipe is just forgotten.
      .map((row) =>
        row.recipeId && !recipeIds.has(row.recipeId) ? { ...row, recipeId: null } : row,
      );
    const itemIds = new Set(bakeItems.map((i) => i.id));
    const bakeSteps = (
      await tx.all<BakeStepRow>(
        'SELECT * FROM bake_step WHERE deleted_at IS NULL ORDER BY bake_id, position, id',
      )
    )
      .map(toBakeStep)
      .filter(
        (row) =>
          bakeIds.has(row.bakeId) && (row.bakeItemId === null || itemIds.has(row.bakeItemId)),
      );

    const settings = toSettings(settingsRow);
    // The snapshot columns hold JSON the DB layer treats as opaque (`breakdown: unknown`), so the
    // rows are typed loosely here. `validateBackupText` checks the exact shape before anything leaves.
    const data: unknown = {
      settings: {
        id: 'settings',
        unitSystem: settings.unitSystem,
        temperatureUnit: settings.temperatureUnit,
        quietHoursEnabled: settings.quietHoursEnabled,
        quietStartMin: settings.quietStartMin,
        quietEndMin: settings.quietEndMin,
        ovenCapacity: settings.ovenCapacity,
        reheatGapMin: settings.reheatGapMin,
        markupBps: settings.markupBps,
        sellRoundingCents: settings.sellRoundingCents,
        headsUpMin: settings.headsUpMin,
        keepAwakeDefault: settings.keepAwakeDefault,
        currencyOverride: settings.currencyOverride,
        onboardingCompletedAt: settings.onboardingCompletedAt,
        createdAt: settings.createdAt,
        updatedAt: settings.updatedAt,
      },
      pantryItems,
      priceHistory: priceHistory.map(withoutTombstone),
      recipes: recipes.map(withoutTombstone),
      recipeIngredients: recipeIngredients.map(withoutTombstone),
      steps: steps.map(withoutTombstone),
      bakes: bakes.map(withoutTombstone),
      bakeItems: bakeItems.map(withoutTombstone),
      bakeSteps: bakeSteps.map(withoutTombstone),
    };
    return data as BackupData;
  });
}

async function schemaVersion(db: SqlDatabase): Promise<number> {
  const row = await db.get<{ v: number | null }>('SELECT MAX(version) AS v FROM _migrations');
  return Math.max(1, row?.v ?? 1);
}

/** The currency the prices in this phone's data are in: the override, or the device's. */
export const resolveCurrency = (override: string | null, deviceCurrency: string): string =>
  override ?? deviceCurrency;

/**
 * Builds the envelope and its text. The checksum is the SHA-256 of `JSON.stringify(data)` exactly
 * as it is written, so a reader can recompute it from the parsed file.
 */
export async function buildBackupText(
  db: SqlDatabase,
  env: BackupEnv,
): Promise<{ text: string; file: BackupFile }> {
  const data = await readBackupData(db);
  const file: BackupFile = {
    format: FORMAT.backup,
    formatVersion: CURRENT_BACKUP_VERSION as 1,
    dbSchemaVersion: await schemaVersion(db),
    exportedAt: env.nowIso(),
    app: env.app,
    locale: {
      currency: resolveCurrency(data.settings.currencyOverride, env.locale.deviceCurrency),
      tag: env.locale.tag,
    },
    counts: countsOf(data),
    data,
    checksum: { alg: 'sha256', value: await env.sha256(JSON.stringify(data)) },
  };
  return { text: JSON.stringify(file), file };
}
