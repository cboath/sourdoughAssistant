/**
 * T-REB-5 (test plan): restoring a backup that holds an active bake rebuilds the reminders for
 * future steps only. The real notification service runs over a fake OS queue; the backup comes from
 * a real planned bake.
 */
import { randomUUID } from 'node:crypto';
import { fromIso } from '@sourdough/core';
import { createHarness } from '../../notifications/__tests__/seamHarness';
import { buildPreview } from '../../schedule/preview';
import { buildNewBake, type CreateBakeInput } from '../../schedule/services/bakeService';
import {
  COUNTRY,
  NOW,
  ZONE,
  previewInput,
  previewItem,
  recipeById,
  seededDb,
} from '../../schedule/__tests__/helpers';
import { at } from '../../live/__tests__/helpers';
import { createBackupFile } from '../export';
import { validateBackupText } from '../import';
import { restoreBackup } from '../restore';
import { appAfterCommit } from '../service';
import { createFakeEnv } from './support';

jest.setTimeout(30_000);

let harness: ReturnType<typeof createHarness> | null = null;
afterEach(() => {
  harness?.dispose();
  harness = null;
});

async function plannedBake(db: Awaited<ReturnType<typeof seededDb>>) {
  const aggregate = await recipeById(db, COUNTRY);
  const itemId = randomUUID();
  const item = previewItem(aggregate, itemId);
  const preview = buildPreview(previewInput([item], { ovenCapacity: 1 }));
  const input: CreateBakeInput = {
    preview,
    mode: 'backward',
    items: [{ itemId, recipe: aggregate, loaves: item.loaves }],
    kitchenTempC: null,
    ovenCapacity: 1,
    reheatGapMin: 0,
    headsUpMin: 15,
    currencyCode: 'USD',
    markupBps: 20000,
    sellRoundingCents: 0,
    pantryItems: await db.repos.pantry.list(),
    zone: ZONE,
    now: NOW,
  };
  return db.repos.bakes.create(buildNewBake(input));
}

describe('restore then rebuild (T-REB-5)', () => {
  it('reschedules reminders for the restored active bake, future steps only, and drops the old ones', async () => {
    // Phone A: the real planned bake (UUID item ids, as the schedule screen writes them).
    const source = await seededDb();
    await source.repos.settings.ensure();
    const bake = await plannedBake(source);
    const env = createFakeEnv();
    const { text } = await createBackupFile(source.db, env);
    const { backup } = await validateBackupText(text, env.sha256);
    expect(backup.data.bakes[0]?.status).toBe('scheduled');
    expect(backup.data.bakeSteps.length).toBe(bake.steps.length);

    // Phone B: its own bake and reminders, and the clock is Fri noon (early steps are past).
    const target = await seededDb();
    await target.repos.settings.ensure();
    harness = createHarness(target, { now: NOW, zone: ZONE });
    // Test databases hand out the same sequential ids; give this phone's bake its own.
    for (let i = 0; i < 50; i += 1) target.ids.newId();
    const own = await plannedBake(target);
    await harness.service.reconcile({ mode: 'diff' });
    const before = harness.pending();
    expect(before.length).toBeGreaterThan(0);
    expect(before.every((id) => id.startsWith(`sa1:${own.bake.id}:`))).toBe(true);

    harness.clock.now = at('2026-11-27', '12:00');
    const result = await restoreBackup(
      {
        db: target.db,
        meta: target.repos.meta,
        env: createFakeEnv(),
        afterCommit: appAfterCommit({
          invalidate: () => undefined,
          reloadSettings: async () => undefined,
        }),
      },
      backup,
    );
    expect(result.shown.openBakes).toBe(1);

    const pending = harness.pending();
    // The old phone's reminders are gone; only the restored bake has reminders now.
    expect(pending.some((id) => id.startsWith(`sa1:${own.bake.id}:`))).toBe(false);
    expect(pending.length).toBeGreaterThan(0);
    expect(pending.every((id) => id.startsWith(`sa1:${bake.bake.id}:`))).toBe(true);

    // Nothing in the past fires: every pending request fires after "now".
    const now = harness.clock.now;
    for (const [id, fireAt] of harness.fireTimes()) {
      expect([id, fireAt > now]).toEqual([id, true]);
    }
    // Steps that started before now are not notified (the first step started Fri 03:05).
    const early = backup.data.bakeSteps.find((s) => fromIso(s.plannedStartAt) < now)!;
    expect(pending.some((id) => id.startsWith(`sa1:${bake.bake.id}:${early.stepKey}:`))).toBe(
      false,
    );
    const later = backup.data.bakeSteps.find((s) => fromIso(s.plannedStartAt) > now + 3_600_000)!;
    expect(pending).toContain(`sa1:${bake.bake.id}:${later.stepKey}:start`);

    // A second, diff reconcile finds nothing to change: the rebuild left the queue consistent.
    const calls = { ...harness.notifier.calls };
    await harness.service.reconcile({ mode: 'diff' });
    expect(harness.notifier.calls.schedule).toBe(calls.schedule);
    expect(harness.notifier.calls.cancel).toBe(calls.cancel);
  });
});
