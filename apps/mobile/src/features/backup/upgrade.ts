/**
 * File-format upgraders (ADR 0012 step 3). A file older than this build supports is run through
 * `upgrade_v1_to_v2`, `upgrade_v2_to_v3`, ... in order. They are pure functions over the parsed
 * JSON, and their output goes through the same strict schema as any other file, so an upgrader
 * can never smuggle in something the schema rejects.
 *
 * Only version 1 exists today, so both registries are empty. Add the next upgrader here together
 * with its unit test and a bump of `CURRENT_*_VERSION` in `limits.ts`.
 */
import { CURRENT_BACKUP_VERSION, CURRENT_RECIPE_VERSION } from './limits';

/** `JSON.parse` output. Upgraders treat it as untrusted and return a new object. */
export type JsonObject = { [key: string]: unknown };
export type Upgrader = (file: JsonObject) => JsonObject;

/** `UPGRADERS[n]` upgrades a version-n file to version n + 1. */
export type UpgraderTable = Readonly<Record<number, Upgrader>>;

export const BACKUP_UPGRADERS: UpgraderTable = {};
export const RECIPE_UPGRADERS: UpgraderTable = {};

export interface UpgradeResult {
  file: JsonObject;
  /** True when at least one upgrader ran. */
  upgraded: boolean;
}

export type UpgradeFailure = 'newer' | 'invalidVersion' | 'missingUpgrader';

/**
 * Brings `file` up to `current`. `newer` means the file was made by a newer app; `invalidVersion`
 * means `formatVersion` is not a whole number of at least 1.
 */
export function upgradeFile(
  file: JsonObject,
  current: number,
  upgraders: UpgraderTable,
): { ok: true; value: UpgradeResult } | { ok: false; reason: UpgradeFailure } {
  let version = file.formatVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { ok: false, reason: 'invalidVersion' };
  }
  if (version > current) return { ok: false, reason: 'newer' };
  let working = file;
  let upgraded = false;
  while (version < current) {
    const step = upgraders[version];
    if (!step) return { ok: false, reason: 'missingUpgrader' };
    working = step(working);
    version += 1;
    // An upgrader must stamp the new version itself; a mismatch is a bug, not bad input.
    if (working.formatVersion !== version) return { ok: false, reason: 'missingUpgrader' };
    upgraded = true;
  }
  return { ok: true, value: { file: working, upgraded } };
}

export const upgradeBackup = (file: JsonObject) =>
  upgradeFile(file, CURRENT_BACKUP_VERSION, BACKUP_UPGRADERS);
export const upgradeRecipeFile = (file: JsonObject) =>
  upgradeFile(file, CURRENT_RECIPE_VERSION, RECIPE_UPGRADERS);
