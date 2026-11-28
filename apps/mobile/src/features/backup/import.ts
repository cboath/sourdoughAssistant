/**
 * The checking half of import (ADR 0012 steps 1 to 5): size, read, parse, version, upgrade, strict
 * schema, integrity, checksum. Nothing here writes. The result is either validated data or an
 * `ImportError` whose code maps to one error screen (DS-04 section 11.4).
 *
 * The same functions (`validateBackupText`, `validateRecipeText`) are the exporter's self-check,
 * so the app can never produce a file it would refuse to restore.
 *
 * The file URI comes only from the in-process picker (or the safety copy), never from a route
 * param or deep link.
 */
import type { JsonObject } from './upgrade';
import { upgradeBackup, upgradeRecipeFile } from './upgrade';
import type { FileOps } from './files';
import { checkBackupIntegrity } from './integrity';
import { parseBackupFile } from './parse';
import { FORMAT, MAX_BYTES, utf8ByteLength } from './limits';
import { checkParsedRecipe, parsedFromFile, type ParsedRecipe } from './recipeFile';
import { issueDetails, recipeFileSchema, type BackupFile, type IssueDetail } from './schema';
import { parseRecipeText, textWithinCaps, type SkippedLine } from './text';
import type { ImportIntent } from './store';

export type ImportErrorCode =
  | 'sessionMissing'
  | 'readFailed'
  | 'sizeUnknown'
  | 'tooLargeBackup'
  | 'tooLargeRecipe'
  | 'tooLargeText'
  | 'empty'
  | 'notOurs'
  | 'newerVersion'
  | 'invalid'
  | 'checksumMismatch'
  | 'wrongKindBackup'
  | 'textNothingParsed';

export class ImportError extends Error {
  readonly code: ImportErrorCode;
  /** At most three path and code pairs (never file content). */
  readonly details: IssueDetail[];
  /** Problems beyond the three shown. */
  readonly moreCount: number;
  readonly sizeBytes: number | null;
  constructor(
    code: ImportErrorCode,
    options: { issues?: IssueDetail[]; sizeBytes?: number | null } = {},
  ) {
    super(`Import check failed: ${code}`);
    this.name = 'ImportError';
    this.code = code;
    const issues = options.issues ?? [];
    this.details = issues.slice(0, 3);
    this.moreCount = Math.max(0, issues.length - 3);
    this.sizeBytes = options.sizeBytes ?? null;
  }
}

export type CheckStage = 'size' | 'read' | 'check' | 'links';

export type CheckedFile =
  | { kind: 'backup'; backup: BackupFile; upgraded: boolean; sizeBytes: number }
  | {
      kind: 'recipe';
      recipe: ParsedRecipe;
      source: 'json' | 'text';
      skipped: SkippedLine[];
      sizeBytes: number;
    };

export interface CheckDeps {
  files: FileOps;
  sha256(text: string): Promise<string>;
}

type Stage = (stage: CheckStage) => void;
const noStage: Stage = () => undefined;

const BOM = '﻿';
const stripBom = (text: string): string => (text.startsWith(BOM) ? text.slice(1) : text);

/** Lets the UI paint a stage before the next synchronous chunk of work starts. */
const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function parseJson(text: string): JsonObject {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    // Truncated, not JSON, or nested so deeply the parser gave up.
    throw new ImportError('notOurs');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ImportError('notOurs');
  }
  return value as JsonObject;
}

/** Steps 3 to 5 on an object already known to be `format: backup`. */
export async function validateBackupObject(
  raw: JsonObject,
  sha256: (text: string) => Promise<string>,
  onStage: Stage = noStage,
): Promise<{ backup: BackupFile; upgraded: boolean }> {
  const upgraded = upgradeBackup(raw);
  if (!upgraded.ok) {
    if (upgraded.reason === 'newer') throw new ImportError('newerVersion');
    throw new ImportError('invalid', {
      issues: [{ path: 'formatVersion', code: upgraded.reason }],
    });
  }
  onStage('check');
  await breathe();
  const parsed = parseBackupFile(upgraded.value.file);
  if (!parsed.ok) throw new ImportError('invalid', { issues: parsed.issues });
  const backup = parsed.backup;

  onStage('links');
  await breathe();
  const problems = checkBackupIntegrity(backup.data, backup.counts);
  if (problems.length > 0) throw new ImportError('invalid', { issues: problems });

  // The checksum covers `data` as it was written, before any upgrade. It detects damage only.
  const actual = await sha256(JSON.stringify(raw.data));
  if (actual !== (fileChecksum(raw) ?? backup.checksum.value)) {
    throw new ImportError('checksumMismatch');
  }
  return { backup, upgraded: upgraded.value.upgraded };
}

/** The checksum the file itself carried (before an upgrade could have replaced the field). */
function fileChecksum(raw: JsonObject): string | null {
  const checksum = raw.checksum;
  if (typeof checksum === 'object' && checksum !== null) {
    const value = (checksum as Record<string, unknown>).value;
    if (typeof value === 'string') return value;
  }
  return null;
}

/**
 * Full content check of a backup string, including the 10 MB cap on its UTF-8 size. This is both
 * the importer's path and the exporter's self-check.
 */
export async function validateBackupText(
  text: string,
  sha256: (text: string) => Promise<string>,
  onStage: Stage = noStage,
): Promise<{ backup: BackupFile; upgraded: boolean }> {
  const bytes = utf8ByteLength(text);
  if (bytes > MAX_BYTES.backup) throw new ImportError('tooLargeBackup', { sizeBytes: bytes });
  const raw = parseJson(stripBom(text));
  if (raw.format !== FORMAT.backup) throw new ImportError('notOurs');
  return validateBackupObject(raw, sha256, onStage);
}

export function validateRecipeObject(raw: JsonObject): ParsedRecipe {
  const upgraded = upgradeRecipeFile(raw);
  if (!upgraded.ok) {
    if (upgraded.reason === 'newer') throw new ImportError('newerVersion');
    throw new ImportError('invalid', {
      issues: [{ path: 'formatVersion', code: upgraded.reason }],
    });
  }
  const parsed = recipeFileSchema.safeParse(upgraded.value.file);
  if (!parsed.success) throw new ImportError('invalid', { issues: issueDetails(parsed.error) });
  const recipe = parsedFromFile(parsed.data);
  const problems = checkParsedRecipe(recipe);
  if (problems.length > 0) throw new ImportError('invalid', { issues: problems });
  return recipe;
}

/** Content check of a single-recipe JSON string, with the 1 MB cap (also the exporter's self-check). */
export function validateRecipeText(text: string): ParsedRecipe {
  const bytes = utf8ByteLength(text);
  if (bytes > MAX_BYTES.recipe) throw new ImportError('tooLargeRecipe', { sizeBytes: bytes });
  const raw = parseJson(stripBom(text));
  if (raw.format !== FORMAT.recipe) throw new ImportError('notOurs');
  return validateRecipeObject(raw);
}

/** Text card: caps first, then the line parser. */
export function validateRecipeCard(text: string): { recipe: ParsedRecipe; skipped: SkippedLine[] } {
  const body = stripBom(text);
  if (!textWithinCaps(body)) throw new ImportError('tooLargeText');
  const { recipe, skipped } = parseRecipeText(body);
  if (!recipe) throw new ImportError('textNothingParsed');
  const problems = checkParsedRecipe(recipe);
  if (problems.length > 0) throw new ImportError('invalid', { issues: problems });
  return { recipe, skipped };
}

/**
 * Checks a picked file. `size` comes from the file system after the picker copied the file,
 * never from the picker's own metadata, and an unknown or over-limit size is rejected before the
 * file is read.
 */
export async function checkImportFile(
  deps: CheckDeps,
  uri: string,
  intent: ImportIntent,
  onStage: Stage = noStage,
): Promise<CheckedFile> {
  onStage('size');
  let size: number | null;
  try {
    const info = await deps.files.info(uri);
    if (!info.exists) throw new ImportError('readFailed');
    size = info.size;
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError('readFailed');
  }
  if (size === null) throw new ImportError('sizeUnknown');
  if (size === 0) throw new ImportError('empty');
  if (size > MAX_BYTES.backup) throw new ImportError('tooLargeBackup', { sizeBytes: size });
  if (intent === 'recipe' && size > MAX_BYTES.recipe) {
    throw new ImportError('tooLargeRecipe', { sizeBytes: size });
  }

  onStage('read');
  let text: string;
  try {
    text = stripBom(await deps.files.readText(uri));
  } catch {
    throw new ImportError('readFailed');
  }
  await breathe();
  const first = text.trimStart()[0];
  if (first === undefined) throw new ImportError('empty');

  if (first === '{' || first === '[') {
    const raw = parseJson(text);
    if (raw.format === FORMAT.backup) {
      if (intent === 'recipe') throw new ImportError('wrongKindBackup');
      const { backup, upgraded } = await validateBackupObject(raw, deps.sha256, onStage);
      return { kind: 'backup', backup, upgraded, sizeBytes: size };
    }
    if (raw.format === FORMAT.recipe) {
      // An undo only ever reads the safety copy, which is a backup.
      if (intent === 'undoRestore') throw new ImportError('invalid');
      if (size > MAX_BYTES.recipe) throw new ImportError('tooLargeRecipe', { sizeBytes: size });
      onStage('check');
      return {
        kind: 'recipe',
        recipe: validateRecipeObject(raw),
        source: 'json',
        skipped: [],
        sizeBytes: size,
      };
    }
    throw new ImportError('notOurs');
  }

  // Not JSON: only our own plain-text card, and only as a recipe.
  if (intent === 'undoRestore') throw new ImportError('invalid');
  onStage('check');
  if (size > MAX_BYTES.text) throw new ImportError('tooLargeText', { sizeBytes: size });
  const card = validateRecipeCard(text);
  return {
    kind: 'recipe',
    recipe: card.recipe,
    source: 'text',
    skipped: card.skipped,
    sizeBytes: size,
  };
}
