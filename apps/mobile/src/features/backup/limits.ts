/**
 * Size, row and text caps for backup and recipe files (ADR 0012, SEC-01 M3/M4). One place, so the
 * exporter and the importer can never disagree ("the app can never produce a file it would refuse
 * to restore"). QA may raise `MAX_BYTES` with measured data.
 */
export const MAX_BYTES = {
  backup: 10 * 1024 * 1024,
  recipe: 1024 * 1024,
  text: 64 * 1024,
} as const;

export const TEXT_LIMITS = { lines: 500, lineChars: 500 } as const;

/** Per-table row caps for a full backup (ADR 0012 step 4). */
export const ROW_CAPS = {
  pantryItems: 10_000,
  priceHistory: 50_000,
  recipes: 10_000,
  recipeIngredients: 100_000,
  steps: 100_000,
  bakes: 20_000,
  bakeItems: 20_000,
  bakeSteps: 200_000,
} as const;

/**
 * Per-parent caps (SEC-M45-09): reconcile and sweep read every open bake and every step on each
 * foreground, so a file may not bring in unbounded work. The app's own limits are far below these
 * (4 recipes per bake, a handful of steps per recipe).
 */
export const PARENT_CAPS = {
  stepsPerRecipe: 100,
  ingredientsPerRecipe: 200,
  itemsPerBake: 12,
  stepsPerBake: 1_000,
  /** Bakes that are `scheduled` or `active` (they get reminders). */
  openBakes: 10,
  ovenSlots: 100,
  breakdownLines: 200,
} as const;

/** Package prices are at most 1,000,000 major units (SEC-M3-01), 3 minor digits at most. */
export const MAX_PRICE_CENTS = 1_000_000_000;
/** Smallest and largest package after conversion to g, ml or count (SEC-M3-01, pantry validation). */
export const MIN_SIZE_BASE = 0.01;
export const MAX_SIZE_BASE = 1_000_000;
export const MAX_SIZE_COUNT = 10_000;
export const MAX_SIZE_DECIMALS = 3;

export const FORMAT = {
  backup: 'sourdough-assistant/backup',
  recipe: 'sourdough-assistant/recipe',
} as const;

/** Highest file format versions this build can read (bumped with `upgrade.ts`). */
export const CURRENT_BACKUP_VERSION = 1;
export const CURRENT_RECIPE_VERSION = 1;

/** `app_meta` keys (device-local, never part of a backup file). */
export const BACKUP_META = {
  lastBackupExportedAt: 'lastBackupExportedAt',
  lastRestoreSafetyAt: 'lastRestoreSafetyAt',
} as const;

/** The safety copy path under the documents directory (ADR 0012 step 7). */
export const SAFETY_DIR = 'backups';
/** The saved copy is removed after this many days (SEC-RN09-05): it still holds deleted recipes. */
export const SAFETY_MAX_AGE_DAYS = 30;

/** UTF-8 byte length without allocating a buffer (TextEncoder is not guaranteed everywhere). */
export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4; // a surrogate pair is one 4-byte code point
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}
