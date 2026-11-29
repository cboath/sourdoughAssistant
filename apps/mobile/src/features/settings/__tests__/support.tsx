/** Shared setup for the settings, onboarding and diagnostics tests. Not imported by app code. */
import { createTestDb, type TestDb } from '../../../db/test-utils';
import type { SettingsPatch } from '../../../db/types';
import { useSettings } from '../../../state/settings';

/** A database whose settings row is hydrated into the store, like the app after `DbGate`. */
export async function settingsDb(patch: SettingsPatch = {}): Promise<TestDb> {
  const db = await createTestDb();
  useSettings.getState().reset();
  await useSettings
    .getState()
    .hydrate(db.repos.settings, { unitSystem: 'metric', temperatureUnit: 'C' });
  if (Object.keys(patch).length > 0) await useSettings.getState().update(patch);
  return db;
}

export const savedSettings = async (db: TestDb) => (await db.repos.settings.get())!;
