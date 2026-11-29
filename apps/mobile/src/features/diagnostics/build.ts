/**
 * The text DIAG-SHARE shares (DS-04 section 10.2, ADR 0015 section 2, threat model L6). Pure.
 *
 * What goes in is an allowlist, not a filter on everything: app and device facts, log entries
 * (re-checked here even though the logger already refuses free text), and a fixed list of
 * non-monetary settings. Names, notes, prices, markup and file names have no path into the output.
 */
import type { Settings } from '../../db/types';
import { FORBIDDEN_FIELD_KEY, type LogEntry } from '../../lib/logger';

export interface DiagnosticsDevice {
  os: 'ios' | 'android';
  osVersion: string;
  /** "iPhone" or "iPad" on iOS, the model code on Android. */
  model: string;
}

export interface DiagnosticsInput {
  app: { version: string; build: string };
  device: DiagnosticsDevice;
  entries: readonly LogEntry[];
  settings: Settings | null;
  /** ISO time the file is made. */
  now: string;
}

/** Plain identifiers only: letters, digits and a few separators, never spaces or user text. */
const TOKEN = /^[a-z0-9_.:-]{1,64}$/i;
const VERSION = /^[0-9a-z._+-]{1,32}$/i;
const MAX_ENTRIES = 500;

/** ISO time cut to whole seconds, so 500 entries don't give a millisecond-precise usage timeline (SEC-RN10-02). */
export function wholeSeconds(ms: number): string {
  if (!Number.isFinite(ms)) return 'unknown-time';
  return `${new Date(Math.floor(ms / 1000) * 1000).toISOString().slice(0, 19)}Z`;
}

const safeToken = (value: string, pattern: RegExp = TOKEN): string =>
  pattern.test(value) ? value : 'unknown';

function entryLine(entry: LogEntry): string {
  const parts = [
    Number.isFinite(entry.at) ? wholeSeconds(entry.at) : 'unknown-time',
    entry.level,
    safeToken(entry.event),
  ];
  if (entry.errorName) parts.push(`error=${safeToken(entry.errorName)}`);
  if (entry.errorCode) parts.push(`code=${safeToken(entry.errorCode)}`);
  for (const [key, value] of Object.entries(entry.fields ?? {})) {
    if (!TOKEN.test(key) || FORBIDDEN_FIELD_KEY.test(key)) continue;
    if (typeof value === 'number' && Number.isFinite(value)) parts.push(`${key}=${value}`);
    else if (typeof value === 'boolean' || value === null) parts.push(`${key}=${String(value)}`);
  }
  return parts.join(' ');
}

/** The settings that can be shared: none of them holds a name, a note or an amount of money. */
export function settingsLines(settings: Settings | null): string[] {
  if (!settings) return ['settings: not loaded'];
  return [
    `unitSystem=${settings.unitSystem}`,
    `temperatureUnit=${settings.temperatureUnit}`,
    `quietHoursEnabled=${settings.quietHoursEnabled}`,
    `quietStartMin=${settings.quietStartMin}`,
    `quietEndMin=${settings.quietEndMin}`,
    `ovenCapacity=${settings.ovenCapacity}`,
    `reheatGapMin=${settings.reheatGapMin}`,
    `headsUpMin=${settings.headsUpMin}`,
    `keepAwakeDefault=${settings.keepAwakeDefault}`,
    `onboardingCompleted=${settings.onboardingCompletedAt !== null}`,
  ];
}

export function buildDiagnostics(input: DiagnosticsInput): string {
  const entries = input.entries.slice(-MAX_ENTRIES);
  const lines = [
    'Sourdough Assistant diagnostics',
    `Made: ${wholeSeconds(Date.parse(input.now))}`,
    '',
    '[App]',
    `version=${safeToken(input.app.version, VERSION)}`,
    `build=${input.app.build ? safeToken(input.app.build, VERSION) : 'none'}`,
    '',
    '[Phone]',
    `os=${input.device.os}`,
    `osVersion=${safeToken(input.device.osVersion, VERSION)}`,
    `model=${safeToken(input.device.model, VERSION)}`,
    '',
    '[Settings]',
    ...settingsLines(input.settings),
    '',
    `[Events] ${entries.length}`,
    ...entries.map(entryLine),
  ];
  return `${lines.join('\n')}\n`;
}

/** `sourdough-diagnostics-YYYY-MM-DD-HHmm.txt` in UTC, so the name never depends on the zone. */
export function diagnosticsFileName(nowIso: string): string {
  const d = new Date(nowIso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `sourdough-diagnostics-${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}.txt`;
}
