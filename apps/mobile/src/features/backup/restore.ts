/**
 * The writing half of restore (ADR 0012 steps 6 to 9): a safety copy of the current data, then one
 * transaction that replaces every syncable table, then the after-commit refresh. Restore is the one
 * permitted hard delete (ADR 0004). On any failure inside the transaction nothing was written.
 */
import type { SqlDatabase, SqlExecutor, SqlValue } from '../../db/adapter';
import type { MetaRepository } from '../../db/repositories';
import { insertRow } from '../../db/sql';
import { logger } from '../../lib/logger';
import { buildBackupText } from './build';
import type { BackupEnv } from './files';
import { validateBackupText } from './import';
import { BACKUP_META, SAFETY_DIR, SAFETY_MAX_AGE_DAYS } from './limits';
import type { BackupCounts, BackupData, BackupFile } from './schema';

export type RestoreStage = 'safety' | 'replace' | 'reminders';
export type RestoreFailure = 'safety' | 'transaction';

export class RestoreError extends Error {
  readonly code: RestoreFailure;
  constructor(code: RestoreFailure) {
    super(`Restore failed: ${code}`);
    this.name = 'RestoreError';
    this.code = code;
  }
}

/** What runs once the data is committed. Each step is isolated: a failure never undoes a restore. */
export interface AfterCommit {
  /** Invalidate every TanStack Query cache. */
  invalidate(): void | Promise<void>;
  /** Re-hydrate the settings store from the new row. */
  reloadSettings(): Promise<void>;
  /** `reconcileNotifications({ mode: 'rebuild' })` (T-REB-5). */
  reconcile(): Promise<unknown>;
}

export interface RestoreDeps {
  db: SqlDatabase;
  /** Bound to `db` (not to a transaction). */
  meta: MetaRepository;
  env: BackupEnv;
  afterCommit: AfterCommit;
}

// Currency (DS-04 Q-A3, ADR 0012 step 8) --------------------------------------------------------

export interface CurrencyPlan {
  /** The `currency_override` the restored settings will have. */
  override: string | null;
  /** The currency the backup's prices are in. */
  fileCurrency: string;
  /** True when the app will show a currency other than this phone's own after the restore. */
  differs: boolean;
}

/**
 * Pantry prices carry no currency, so a backup in another currency is not blocked: its currency is
 * kept as the override and the preview says so. A backup that already has an override keeps it.
 */
export function planCurrency(backup: BackupFile, deviceCurrency: string): CurrencyPlan {
  const own = backup.data.settings.currencyOverride;
  const override =
    own ?? (backup.locale.currency !== deviceCurrency ? backup.locale.currency : null);
  return {
    override,
    fileCurrency: backup.locale.currency,
    differs: (override ?? deviceCurrency) !== deviceCurrency,
  };
}

// Counts for the preview and the confirm ----------------------------------------------------------

export interface ShownCounts {
  recipes: number;
  pantryItems: number;
  priceHistory: number;
  bakes: number;
  /** Bakes that are scheduled or active (they get reminders). */
  openBakes: number;
}

/** Computed from validated data only; the file's own `counts` field is never shown (threat model M4). */
export function shownCountsOf(data: BackupData): ShownCounts {
  return {
    recipes: data.recipes.length,
    pantryItems: data.pantryItems.filter((p) => p.deletedAt === null).length,
    priceHistory: data.priceHistory.length,
    bakes: data.bakes.length,
    openBakes: data.bakes.filter((b) => b.status === 'scheduled' || b.status === 'active').length,
  };
}

/** The same rows from the live database, for "On this phone now". */
export async function localCounts(db: SqlDatabase): Promise<ShownCounts> {
  const count = async (sql: string): Promise<number> => (await db.get<{ n: number }>(sql))?.n ?? 0;
  return {
    recipes: await count('SELECT COUNT(*) AS n FROM recipe WHERE deleted_at IS NULL'),
    pantryItems: await count('SELECT COUNT(*) AS n FROM pantry_item WHERE deleted_at IS NULL'),
    priceHistory: await count('SELECT COUNT(*) AS n FROM price_history WHERE deleted_at IS NULL'),
    bakes: await count('SELECT COUNT(*) AS n FROM bake WHERE deleted_at IS NULL'),
    openBakes: await count(
      "SELECT COUNT(*) AS n FROM bake WHERE deleted_at IS NULL AND status IN ('scheduled','active')",
    ),
  };
}

// Safety copy (step 7) -------------------------------------------------------------------------------

const safetyName = (at: string): string => `pre-restore-${at.replace(/\D/g, '')}.json`;

/**
 * Where the current safety copy lives, from `lastRestoreSafetyAt`; null when there is none. A copy
 * older than `SAFETY_MAX_AGE_DAYS` is deleted here (SEC-RN09-05), file and record.
 */
export async function safetyCopyOf(
  deps: Pick<RestoreDeps, 'meta' | 'env'>,
): Promise<{ at: string; uri: string } | null> {
  const at = await deps.meta.get(BACKUP_META.lastRestoreSafetyAt);
  if (!at) return null;
  const uri = deps.env.files.documentsUri(`${SAFETY_DIR}/${safetyName(at)}`);
  const ageMs = new Date(deps.env.nowIso()).getTime() - new Date(at).getTime();
  if (!(ageMs <= SAFETY_MAX_AGE_DAYS * 86_400_000)) {
    await deps.env.files.remove(uri).catch(() => undefined);
    await deps.meta.delete(BACKUP_META.lastRestoreSafetyAt);
    return null;
  }
  const info = await deps.env.files.info(uri).catch(() => null);
  return info?.exists ? { at, uri } : null;
}

/**
 * Writes the current data to `backups/pre-restore-<ts>.json` (validated like any export), records
 * `lastRestoreSafetyAt`, and removes the previous copy so only the last one is kept.
 */
export async function writeSafetyCopy(deps: RestoreDeps): Promise<string> {
  const { env, db, meta } = deps;
  const { text } = await buildBackupText(db, env);
  await validateBackupText(text, env.sha256);
  const at = env.nowIso();
  const previous = await meta.get(BACKUP_META.lastRestoreSafetyAt);
  await env.files.ensureDir(env.files.documentsUri(SAFETY_DIR));
  const uri = env.files.documentsUri(`${SAFETY_DIR}/${safetyName(at)}`);
  await env.files.writeText(uri, text);
  await meta.set(BACKUP_META.lastRestoreSafetyAt, at);
  if (previous && previous !== at) {
    await env.files
      .remove(env.files.documentsUri(`${SAFETY_DIR}/${safetyName(previous)}`))
      .catch(() => undefined);
  }
  return at;
}

// Replace (step 8) -------------------------------------------------------------------------------------

/** Children first, so deletes also satisfy foreign keys without deferral. */
const DELETE_ORDER = [
  'bake_step',
  'bake_item',
  'bake',
  'step',
  'recipe_ingredient',
  'recipe',
  'price_history',
  'pantry_item',
  'settings',
] as const;

const bit = (value: boolean): number => (value ? 1 : 0);
type Columns = Record<string, SqlValue>;

async function insertAll<T>(
  tx: SqlExecutor,
  table: string,
  rows: readonly T[],
  toColumns: (row: T) => Columns,
): Promise<void> {
  for (const row of rows) await insertRow(tx, table, toColumns(row));
}

async function replaceAll(
  tx: SqlExecutor,
  data: BackupData,
  settings: BackupData['settings'],
): Promise<void> {
  // `step.anchor_step_id` references `step(id)`; deferring checks to commit makes row order moot.
  await tx.exec('PRAGMA defer_foreign_keys = ON');
  for (const table of DELETE_ORDER) await tx.run(`DELETE FROM ${table}`);

  await insertRow(tx, 'settings', {
    id: 'settings',
    unit_system: settings.unitSystem,
    temperature_unit: settings.temperatureUnit,
    quiet_hours_enabled: bit(settings.quietHoursEnabled),
    quiet_start_min: settings.quietStartMin,
    quiet_end_min: settings.quietEndMin,
    oven_capacity: settings.ovenCapacity,
    reheat_gap_min: settings.reheatGapMin,
    markup_bps: settings.markupBps,
    sell_rounding_cents: settings.sellRoundingCents,
    heads_up_min: settings.headsUpMin,
    keep_awake_default: bit(settings.keepAwakeDefault),
    currency_override: settings.currencyOverride,
    onboarding_completed_at: settings.onboardingCompletedAt,
    created_at: settings.createdAt,
    updated_at: settings.updatedAt,
    deleted_at: null,
  });

  await insertAll(tx, 'pantry_item', data.pantryItems, (p) => ({
    id: p.id,
    name: p.name,
    category: p.category,
    package_price_cents: p.packagePriceCents,
    package_size: p.packageSize,
    package_unit: p.packageUnit,
    grams_per_cup: p.gramsPerCup,
    grams_per_each: p.gramsPerEach,
    store: p.store,
    priced_at: p.pricedAt,
    seed_key: p.seedKey,
    created_at: p.createdAt,
    updated_at: p.updatedAt,
    deleted_at: p.deletedAt,
  }));
  await insertAll(tx, 'price_history', data.priceHistory, (p) => ({
    id: p.id,
    pantry_item_id: p.pantryItemId,
    package_price_cents: p.packagePriceCents,
    package_size: p.packageSize,
    package_unit: p.packageUnit,
    store: p.store,
    priced_at: p.pricedAt,
    created_at: p.createdAt,
    updated_at: p.updatedAt,
    deleted_at: null,
  }));
  await insertAll(tx, 'recipe', data.recipes, (r) => ({
    id: r.id,
    name: r.name,
    notes: r.notes,
    yield_loaves: r.yieldLoaves,
    dough_weight_g: r.doughWeightG,
    tags_json: JSON.stringify(r.tags),
    favorite: bit(r.favorite),
    seed_key: r.seedKey,
    created_at: r.createdAt,
    updated_at: r.updatedAt,
    deleted_at: null,
  }));
  await insertAll(tx, 'recipe_ingredient', data.recipeIngredients, (i) => ({
    id: i.id,
    recipe_id: i.recipeId,
    pantry_item_id: i.pantryItemId,
    position: i.position,
    name: i.name,
    role: i.role,
    amount_g: i.amountG,
    entry_amount: i.entryAmount,
    entry_unit: i.entryUnit,
    levain_hydration_pct: i.levainHydrationPct,
    created_at: i.createdAt,
    updated_at: i.updatedAt,
    deleted_at: null,
  }));
  await insertAll(tx, 'step', data.steps, (s) => {
    const alongside = s.anchor.type === 'alongside' ? s.anchor : null;
    return {
      id: s.id,
      recipe_id: s.recipeId,
      position: s.position,
      name: s.name,
      kind: s.kind,
      duration_min: s.durationMin,
      min_min: s.minMin,
      max_min: s.maxMin,
      temp_sensitive: bit(s.tempSensitive),
      anchor_type: s.anchor.type,
      anchor_step_id: alongside ? alongside.stepId : null,
      anchor_align: alongside ? alongside.align : null,
      anchor_offset_min: alongside?.offsetMin ?? 0,
      fold_count: s.folds ? s.folds.count : null,
      fold_interval_min: s.folds ? s.folds.intervalMin : null,
      notify: bit(s.notify),
      notes: s.notes,
      created_at: s.createdAt,
      updated_at: s.updatedAt,
      deleted_at: null,
    };
  });
  await insertAll(tx, 'bake', data.bakes, (b) => ({
    id: b.id,
    status: b.status,
    mode: b.mode,
    requested_ready_at: b.requestedReadyAt,
    original_ready_at: b.originalReadyAt,
    planned_ready_at: b.plannedReadyAt,
    time_zone: b.timeZone,
    kitchen_temp_c: b.kitchenTempC,
    oven_capacity: b.ovenCapacity,
    reheat_gap_min: b.reheatGapMin,
    heads_up_min: b.headsUpMin,
    currency_code: b.currencyCode,
    oven_slots_json: JSON.stringify(b.ovenSlots),
    notes: b.notes,
    started_at: b.startedAt,
    completed_at: b.completedAt,
    cancelled_at: b.cancelledAt,
    created_at: b.createdAt,
    updated_at: b.updatedAt,
    deleted_at: null,
  }));
  await insertAll(tx, 'bake_item', data.bakeItems, (i) => ({
    id: i.id,
    bake_id: i.bakeId,
    recipe_id: i.recipeId,
    position: i.position,
    loaves: i.loaves,
    scale_factor: i.scaleFactor,
    recipe_snapshot_json: JSON.stringify(i.recipeSnapshot),
    cost_snapshot_json: i.costSnapshot === null ? null : JSON.stringify(i.costSnapshot),
    created_at: i.createdAt,
    updated_at: i.updatedAt,
    deleted_at: null,
  }));
  await insertAll(tx, 'bake_step', data.bakeSteps, (s) => ({
    id: s.id,
    bake_id: s.bakeId,
    bake_item_id: s.bakeItemId,
    step_key: s.stepKey,
    source_step_id: s.sourceStepId,
    slot_index: s.slotIndex,
    position: s.position,
    name: s.name,
    kind: s.kind,
    is_alongside: bit(s.isAlongside),
    duration_min: s.durationMin,
    duration_source: s.durationSource,
    min_min: s.minMin,
    max_min: s.maxMin,
    original_planned_start_at: s.originalPlannedStartAt,
    planned_start_at: s.plannedStartAt,
    planned_end_at: s.plannedEndAt,
    actual_start_at: s.actualStartAt,
    actual_end_at: s.actualEndAt,
    status: s.status,
    inferred_done: bit(s.inferredDone),
    fold_count: s.foldCount,
    fold_interval_min: s.foldIntervalMin,
    folds_done: s.foldsDone,
    fold_times_json: JSON.stringify(s.foldTimes),
    notify: bit(s.notify),
    created_at: s.createdAt,
    updated_at: s.updatedAt,
    deleted_at: null,
  }));
}

export interface RestoreResult {
  counts: BackupCounts;
  shown: ShownCounts;
  safetyAt: string;
  currency: CurrencyPlan;
}

async function settle(label: string, step: () => void | Promise<unknown>): Promise<void> {
  try {
    await step();
  } catch (error) {
    logger.error(`backup.after_${label}_failed`, error);
  }
}

/**
 * Replaces everything on this phone with the validated backup. Steps: safety copy (a failure here
 * changes nothing), one transaction (a failure rolls back to zero writes), then the refresh.
 */
export async function restoreBackup(
  deps: RestoreDeps,
  backup: BackupFile,
  onStage: (stage: RestoreStage) => void = () => undefined,
): Promise<RestoreResult> {
  onStage('safety');
  let safetyAt: string;
  try {
    safetyAt = await writeSafetyCopy(deps);
  } catch (error) {
    logger.error('backup.restore_safety_failed', error);
    throw new RestoreError('safety');
  }

  onStage('replace');
  const currency = planCurrency(backup, deps.env.locale.deviceCurrency);
  // Fix-ups share the transaction (DS-04 Q-A3, Q-A7): a restore from onboarding never loops back.
  const settings = {
    ...backup.data.settings,
    currencyOverride: currency.override,
    onboardingCompletedAt: backup.data.settings.onboardingCompletedAt ?? deps.env.nowIso(),
  };
  try {
    await deps.db.transaction((tx) => replaceAll(tx, backup.data, settings));
  } catch (error) {
    logger.error('backup.restore_failed', error);
    throw new RestoreError('transaction');
  }
  logger.info('backup.restored', {
    recipes: backup.data.recipes.length,
    bakes: backup.data.bakes.length,
  });

  await settle('invalidate', deps.afterCommit.invalidate);
  await settle('settings', deps.afterCommit.reloadSettings);
  onStage('reminders');
  await settle('reconcile', deps.afterCommit.reconcile);
  return { counts: backup.counts, shown: shownCountsOf(backup.data), safetyAt, currency };
}
