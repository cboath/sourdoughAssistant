/**
 * Parses a backup file table by table and row by row, and stops early (SEC-RN09-01). Zod 4 has no
 * "stop at the first error" option, and every bad row costs one issue per field, so a 600 KB file
 * of `{}` rows would build millions of issue objects. Here a file is refused after 3 bad rows or
 * 50 issues, and the rows that were checked are kept, so a valid file is parsed exactly once.
 */
import type { JsonObject } from './upgrade';
import { ROW_CAPS } from './limits';
import {
  backupEnvelopeSchema,
  backupTableSchemas,
  formatPath,
  issueDetails,
  settingsSchema,
  type BackupData,
  type BackupFile,
  type BackupTable,
  type IssueDetail,
} from './schema';

export const MAX_BAD_ROWS = 3;
export const MAX_ISSUES = 50;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export type ParseBackupResult =
  { ok: true; backup: BackupFile } | { ok: false; issues: IssueDetail[] };

export function parseBackupFile(file: JsonObject): ParseBackupResult {
  const issues: IssueDetail[] = [];
  const add = (more: IssueDetail[]) => {
    for (const issue of more) if (issues.length < MAX_ISSUES) issues.push(issue);
  };

  const { data: rawData, ...rest } = file;
  const envelope = backupEnvelopeSchema.safeParse(rest);
  if (!envelope.success) add(issueDetails(envelope.error));

  if (!isPlainObject(rawData)) {
    add([{ path: 'data', code: 'invalid_type' }]);
    return { ok: false, issues };
  }
  const tableNames = Object.keys(backupTableSchemas) as BackupTable[];
  const known = new Set<string>(['settings', ...tableNames]);
  if (Object.keys(rawData).some((key) => !known.has(key))) {
    add([{ path: 'data', code: 'unrecognized_keys' }]);
  }

  const settings = settingsSchema.safeParse(rawData.settings);
  if (!settings.success) {
    add(
      issueDetails(settings.error).map((i) => ({
        path: i.path === '(file)' ? 'data.settings' : `data.settings.${i.path}`,
        code: i.code,
      })),
    );
  }

  const tables: Record<string, unknown[]> = {};
  let badRows = 0;
  scan: for (const table of tableNames) {
    const rows = rawData[table];
    if (!Array.isArray(rows)) {
      add([{ path: `data.${table}`, code: 'invalid_type' }]);
      if (issues.length >= MAX_ISSUES) break;
      continue;
    }
    if (rows.length > ROW_CAPS[table]) {
      add([{ path: `data.${table}`, code: 'too_many_rows' }]);
      badRows += 1;
      if (badRows >= MAX_BAD_ROWS || issues.length >= MAX_ISSUES) break;
      continue;
    }
    const schema = backupTableSchemas[table];
    const parsed: unknown[] = [];
    for (let index = 0; index < rows.length; index += 1) {
      const row = schema.safeParse(rows[index]);
      if (row.success) {
        parsed.push(row.data);
        continue;
      }
      badRows += 1;
      add(
        issueDetails(row.error).map((i) => ({
          path: formatPath(['data', table, index]) + (i.path === '(file)' ? '' : `.${i.path}`),
          code: i.code,
        })),
      );
      if (badRows >= MAX_BAD_ROWS || issues.length >= MAX_ISSUES) break scan;
    }
    tables[table] = parsed;
  }

  if (issues.length > 0 || !envelope.success || !settings.success) {
    return { ok: false, issues };
  }
  // Every part was checked by its own strict schema above.
  const data = { settings: settings.data, ...tables } as BackupData;
  return { ok: true, backup: { ...envelope.data, data } };
}
