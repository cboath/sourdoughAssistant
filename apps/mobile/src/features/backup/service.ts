/**
 * The backup feature's service: everything the screens call, built from the repositories and the
 * device environment. No React here, so it runs in the Jest `db` project over an in-memory
 * database with a fake `BackupEnv` (file system, share sheet and hashing).
 */
import type { Repositories } from '../../db/repositories';
import { logger } from '../../lib/logger';
import { reconcileNotifications } from '../notifications/instance';
import { exportBackup, exportRecipe, type RecipeExportOptions } from './export';
import type { BackupEnv } from './files';
import { checkImportFile, type CheckedFile, type CheckStage } from './import';
import { BACKUP_META } from './limits';
import { planRecipeImport, type ParsedRecipe, type RecipeImportPlan } from './recipeFile';
import {
  localCounts,
  restoreBackup,
  safetyCopyOf,
  type AfterCommit,
  type RestoreResult,
  type RestoreStage,
  type ShownCounts,
} from './restore';
import type { BackupFile } from './schema';
import type { ImportIntent } from './store';
import type { PantryItem, RecipeAggregate } from '../../db/types';

export interface RecipeImportResult {
  recipeId: string;
  /** Pantry items this import created, so Undo can archive exactly those. */
  pantryIds: string[];
}

export interface BackupService {
  exportBackup(dialogTitle: string): Promise<string>;
  exportRecipe(
    aggregate: RecipeAggregate,
    pantry: readonly PantryItem[],
    options: RecipeExportOptions,
    dialogTitle: string,
  ): Promise<string>;
  check(
    uri: string,
    intent: ImportIntent,
    onStage?: (stage: CheckStage) => void,
  ): Promise<CheckedFile>;
  restore(backup: BackupFile, onStage?: (stage: RestoreStage) => void): Promise<RestoreResult>;
  localCounts(): Promise<ShownCounts>;
  /** When the last backup file was made, or null. */
  lastBackupAt(): Promise<string | null>;
  /** The pre-restore safety copy, or null when there is none (or the file is gone). */
  safetyCopy(): Promise<{ at: string; uri: string } | null>;
  planRecipe(recipe: ParsedRecipe): Promise<RecipeImportPlan>;
  importRecipe(plan: RecipeImportPlan): Promise<RecipeImportResult>;
  undoRecipeImport(result: RecipeImportResult): Promise<void>;
  /** The currency this phone's prices are in. */
  currency(): Promise<string>;
}

export function createBackupService(
  repos: Repositories,
  env: BackupEnv,
  afterCommit: AfterCommit,
  newId: () => string,
): BackupService {
  const restoreDeps = { db: repos.db, meta: repos.meta, env, afterCommit };
  const currencyOf = async (): Promise<string> => {
    const settings = await repos.settings.get();
    return settings?.currencyOverride ?? env.locale.deviceCurrency;
  };
  return {
    exportBackup: (dialogTitle) =>
      exportBackup({ db: repos.db, meta: repos.meta, env }, dialogTitle),
    exportRecipe: (aggregate, pantry, options, dialogTitle) =>
      exportRecipe(env, aggregate, pantry, options, dialogTitle),
    check: (uri, intent, onStage) =>
      checkImportFile({ files: env.files, sha256: env.sha256 }, uri, intent, onStage),
    restore: (backup, onStage) => restoreBackup(restoreDeps, backup, onStage),
    localCounts: () => localCounts(repos.db),
    lastBackupAt: () => repos.meta.get(BACKUP_META.lastBackupExportedAt),
    safetyCopy: () => safetyCopyOf(restoreDeps),
    currency: currencyOf,
    async planRecipe(recipe) {
      const [recipes, pantry, currency] = await Promise.all([
        repos.recipes.list(),
        repos.pantry.list(),
        currencyOf(),
      ]);
      return planRecipeImport(recipe, {
        recipeNames: recipes.map((r) => r.name),
        pantry,
        currency,
        newId,
      });
    },
    async importRecipe(plan) {
      return repos.transaction(async (tx) => {
        for (const write of plan.pantryWrites)
          await tx.pantry.create(write.input, { id: write.id });
        await tx.recipes.create(plan.aggregate, { id: plan.recipeId });
        return { recipeId: plan.recipeId, pantryIds: plan.pantryWrites.map((w) => w.id) };
      });
    },
    async undoRecipeImport(result) {
      await repos.transaction(async (tx) => {
        await tx.recipes.softDelete(result.recipeId);
        for (const id of result.pantryIds) await tx.pantry.archive(id);
      });
    },
  };
}

/** After-commit wiring for the app: caches, settings store, then a notification rebuild (T-REB-5). */
export function appAfterCommit(deps: {
  invalidate: () => void | Promise<void>;
  reloadSettings: () => Promise<void>;
}): AfterCommit {
  return {
    invalidate: deps.invalidate,
    reloadSettings: deps.reloadSettings,
    reconcile: async () => {
      const result = await reconcileNotifications({ mode: 'rebuild' });
      if (!result) logger.warn('backup.reconcile_skipped');
      return result;
    },
  };
}
