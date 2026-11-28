/**
 * Export (ADR 0012 transport): build the file, run it through the SAME validators the importer
 * uses (including the size cap), write it to the cache, open the share sheet, then delete it.
 * The app can never produce a file it would refuse to restore.
 */
import type { SqlDatabase } from '../../db/adapter';
import type { MetaRepository } from '../../db/repositories';
import type { PantryItem, RecipeAggregate } from '../../db/types';
import { logger } from '../../lib/logger';
import { BackupExportError, buildBackupText } from './build';
import type { BackupEnv } from './files';
import { ImportError, validateBackupText, validateRecipeText } from './import';
import { BACKUP_META, utf8ByteLength } from './limits';
import { parsedFromAggregate, recipeFileOf } from './recipeFile';
import { parseRecipeText, renderRecipeText, textWithinCaps } from './text';

const pad = (n: number) => String(n).padStart(2, '0');

/** `sourdough-backup-YYYY-MM-DD-HHmm.json`, in the phone's local time. */
export function backupFileName(nowIso: string): string {
  const d = new Date(nowIso);
  return `sourdough-backup-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
}

/** Lowercase, accents stripped, non-alphanumerics to `-`, at most 60 characters, never empty. */
export function slugify(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return slug === '' ? 'recipe' : slug;
}

/** A failed self-check is a size problem (`tooBig`) or a bug in the exporter (`invalid`). */
function asExportError(error: unknown): BackupExportError {
  if (error instanceof BackupExportError) return error;
  if (error instanceof ImportError) {
    const tooBig =
      error.code === 'tooLargeBackup' ||
      error.code === 'tooLargeRecipe' ||
      error.code === 'tooLargeText';
    return new BackupExportError(
      tooBig ? 'tooBig' : 'invalid',
      error.details.length + error.moreCount,
    );
  }
  return new BackupExportError('invalid');
}

export interface BackupExportDeps {
  db: SqlDatabase;
  /** Bound to `db`. */
  meta: MetaRepository;
  env: BackupEnv;
}

/** Builds and self-validates the backup text. Throws `BackupExportError`. */
export async function createBackupFile(
  db: SqlDatabase,
  env: BackupEnv,
): Promise<{ text: string; fileName: string; bytes: number }> {
  try {
    const { text } = await buildBackupText(db, env);
    await validateBackupText(text, env.sha256);
    return { text, fileName: backupFileName(env.nowIso()), bytes: utf8ByteLength(text) };
  } catch (error) {
    const failure = asExportError(error);
    logger.error('backup.export_check_failed', error, { issues: failure.issueCount });
    throw failure;
  }
}

/** Exports live in their own cache folder, so stale ones can be cleared without touching anything else. */
export const EXPORT_DIR = 'exports';

/**
 * Writes the file, opens the share sheet and cleans up. On iOS the file is deleted as soon as the
 * sheet closes. On Android `shareAsync` can resolve before Drive or Gmail has read the file
 * (SEC-RN09-04), so the file stays until the NEXT export clears the folder.
 */
async function shareFile(
  env: BackupEnv,
  fileName: string,
  text: string,
  options: { mimeType: string; uti: string; dialogTitle: string },
): Promise<void> {
  const dir = env.files.cacheUri(EXPORT_DIR);
  const uri = env.files.cacheUri(`${EXPORT_DIR}/${fileName}`);
  // Earlier exports (kept on Android) go first.
  await env.files.remove(dir).catch(() => undefined);
  let shared = false;
  try {
    try {
      await env.files.ensureDir(dir);
      await env.files.writeText(uri, text);
    } catch (error) {
      logger.error('backup.write_failed', error);
      throw new BackupExportError('write');
    }
    await env.files.share(uri, options);
    shared = true;
  } finally {
    if (env.app.platform === 'ios' || !shared) await env.files.remove(uri).catch(() => undefined);
  }
}

/**
 * Makes the backup file and opens the share sheet. `lastBackupExportedAt` is set after the sheet
 * closes; it means "a file was made", because the OS cannot say whether it was saved.
 */
export async function exportBackup(deps: BackupExportDeps, dialogTitle: string): Promise<string> {
  const { env } = deps;
  if (!(await env.files.shareAvailable().catch(() => false)))
    throw new BackupExportError('noShare');
  const file = await createBackupFile(deps.db, env);
  await shareFile(env, file.fileName, file.text, {
    mimeType: 'application/json',
    uti: 'public.json',
    dialogTitle,
  });
  await deps.meta.set(BACKUP_META.lastBackupExportedAt, env.nowIso());
  logger.info('backup.exported', { bytes: file.bytes });
  return file.fileName;
}

// Single recipe ------------------------------------------------------------------------------------

export type RecipeExportFormat = 'json' | 'text';

export interface RecipeExportOptions {
  format: RecipeExportFormat;
  /** Off by default (open-questions C5). Ignored for plain text. */
  includePrices: boolean;
  /** The currency this phone's prices are in. */
  currency: string;
}

export interface RecipeExportFile {
  text: string;
  fileName: string;
  mimeType: string;
  uti: string;
}

/** Builds and self-validates one recipe file. Throws `BackupExportError`. */
export function createRecipeFile(
  aggregate: RecipeAggregate,
  pantry: readonly PantryItem[],
  options: RecipeExportOptions,
): RecipeExportFile {
  const byId = new Map(pantry.map((p) => [p.id, p]));
  const parsed = parsedFromAggregate(aggregate, byId, {
    includePrices: options.format === 'json' && options.includePrices,
    currency: options.currency,
  });
  const slug = slugify(aggregate.recipe.name);
  try {
    if (options.format === 'json') {
      const text = JSON.stringify(recipeFileOf(parsed));
      validateRecipeText(text);
      return {
        text,
        fileName: `${slug}.sourdough-recipe.json`,
        mimeType: 'application/json',
        uti: 'public.json',
      };
    }
    const text = renderRecipeText(parsed);
    if (!textWithinCaps(text)) throw new ImportError('tooLargeText');
    if (!parseRecipeText(text).recipe) throw new ImportError('textNothingParsed');
    return { text, fileName: `${slug}.txt`, mimeType: 'text/plain', uti: 'public.plain-text' };
  } catch (error) {
    const failure = asExportError(error);
    logger.error('backup.recipe_export_check_failed', error, { issues: failure.issueCount });
    throw failure;
  }
}

export async function exportRecipe(
  env: BackupEnv,
  aggregate: RecipeAggregate,
  pantry: readonly PantryItem[],
  options: RecipeExportOptions,
  dialogTitle: string,
): Promise<string> {
  if (!(await env.files.shareAvailable().catch(() => false)))
    throw new BackupExportError('noShare');
  const file = createRecipeFile(aggregate, pantry, options);
  await shareFile(env, file.fileName, file.text, {
    mimeType: file.mimeType,
    uti: file.uti,
    dialogTitle,
  });
  return file.fileName;
}
