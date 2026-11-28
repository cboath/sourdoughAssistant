import { upgradeFile, upgradeBackup, type UpgraderTable } from '../upgrade';

describe('upgraders', () => {
  it('passes the current version through untouched', () => {
    const file = { formatVersion: 1, data: {} };
    const result = upgradeBackup(file);
    expect(result).toEqual({ ok: true, value: { file, upgraded: false } });
  });

  it('refuses a newer or malformed version', () => {
    expect(upgradeBackup({ formatVersion: 2 })).toEqual({ ok: false, reason: 'newer' });
    for (const bad of [0, -1, 1.5, '1', null, undefined, Number.NaN]) {
      expect(upgradeBackup({ formatVersion: bad })).toEqual({
        ok: false,
        reason: 'invalidVersion',
      });
    }
  });

  it('runs upgrade_v1_to_v2 then upgrade_v2_to_v3 in order, as pure functions', () => {
    const calls: number[] = [];
    const table: UpgraderTable = {
      1: (f) => {
        calls.push(1);
        return { ...f, formatVersion: 2, renamed: f.old };
      },
      2: (f) => {
        calls.push(2);
        return { ...f, formatVersion: 3 };
      },
    };
    const input = { formatVersion: 1, old: 'x' };
    const result = upgradeFile(input, 3, table);
    expect(calls).toEqual([1, 2]);
    expect(result).toEqual({
      ok: true,
      value: { file: { formatVersion: 3, old: 'x', renamed: 'x' }, upgraded: true },
    });
    expect(input).toEqual({ formatVersion: 1, old: 'x' });
  });

  it('fails when an upgrader is missing or forgets to stamp the version', () => {
    expect(upgradeFile({ formatVersion: 1 }, 2, {})).toEqual({
      ok: false,
      reason: 'missingUpgrader',
    });
    expect(upgradeFile({ formatVersion: 1 }, 2, { 1: (f) => f })).toEqual({
      ok: false,
      reason: 'missingUpgrader',
    });
  });
});
