/**
 * QA-06 (RN-10): the settings a baker changes become the starting values of the next bake, and the
 * bake that already exists keeps its own copy (DS-04 sections 6.3, 7.4 and 15.1 decision 15).
 * The plan screen, the real notification wiring and a fake OS queue are all in play.
 */
import { fromIso } from '@sourdough/core';
import { act, configure, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { routerSpies } from '../../../__tests__/helpers/mockRouter';
import { Navigator, resetNavigator } from '../../../__tests__/helpers/navigator';
import { clearClients, renderScreen } from '../../../__tests__/helpers/renderScreen';
import type { SettingsPatch } from '../../../db/types';
import { clock } from '../../../lib/clock';
import { useSettings } from '../../../state/settings';
import { useSnackbarStore } from '../../../state/snackbar';
import { expoNotifier } from '../../notifications/expoNotifier';
import { registerNotifications, unregisterNotifications } from '../../notifications/register';
import { usePermissions } from '../../notifications/store';
import type { FakeNotifier } from '../../notifications/__tests__/fixtures';
import { useScheduleDraft } from '../../schedule/store';
import { COUNTRY, NOW, ZONE } from '../../schedule/__tests__/helpers';
import { settingsDb } from './support';

configure({ asyncUtilTimeout: 5000 });
jest.setTimeout(30_000);

jest.mock(
  'expo-router',
  () => jest.requireActual('../../../__tests__/helpers/navigatorState').mockExpoRouterWithNavigator,
);
jest.mock('@shopify/flash-list', () =>
  jest.requireActual('../../../__tests__/helpers/flashListMock'),
);
jest.mock('expo-crypto', () => ({
  randomUUID: () => jest.requireActual('node:crypto').randomUUID(),
}));
jest.mock('expo-notifications', () =>
  jest
    .requireActual('../../notifications/__tests__/expoNotificationsMock')
    .createExpoNotificationsMock(),
);
jest.mock('../../notifications/expoNotifier', () => ({
  expoNotifier: jest
    .requireActual('../../notifications/__tests__/fixtures')
    .createFakeNotifier('ios'),
}));
jest.mock('../../notifications/permissions', () => ({
  ...jest.requireActual('../../notifications/permissions'),
  resolvePostScheduleRoute: jest.fn().mockResolvedValue('live'),
}));

const fake = expoNotifier as unknown as FakeNotifier;
const PLAN = `/bake/schedule/plan?recipeId=${COUNTRY}&loaves=1`;
const originalNow = clock.now;
const originalZone = clock.zone;

beforeEach(() => {
  clock.now = () => NOW;
  clock.zone = () => ZONE;
  fake.store.clear();
  fake.intents.clear();
  fake.permission = 'granted';
  fake.calls = { schedule: 0, cancel: 0, cancelAll: 0 };
  usePermissions.getState().reset();
});
afterEach(async () => {
  unregisterNotifications();
  clock.now = originalNow;
  clock.zone = originalZone;
  clearClients();
  routerSpies.reset();
  resetNavigator();
  await act(async () => {
    useScheduleDraft.getState().reset();
  });
  useSnackbarStore.setState({ current: null });
  jest.restoreAllMocks();
});

async function openPlan(settings: SettingsPatch, plan = PLAN) {
  const db = await settingsDb(settings);
  await renderScreen(<Navigator initial={['/recipes', plan]} />, {
    db,
    seed: true,
    prepare: async () => {
      registerNotifications(db.repos);
    },
  });
  await screen.findByText('Sat, Nov 28 · 10:00 AM');
  return db;
}

const schedule = async () => {
  await fireEvent.press(screen.getByTestId('schedule-bake'));
  await waitFor(() => expect(routerSpies.dismissAll).toHaveBeenCalled());
};

const lastBake = async (db: Awaited<ReturnType<typeof settingsDb>>) => {
  const [header] = await db.repos.bakes.list();
  return (await db.repos.bakes.get(header!.id))!;
};

describe('the plan screen starts from the saved settings', () => {
  it('a new bake takes the heads-up lead, oven capacity and gap from Settings, and its reminders use that lead', async () => {
    const db = await openPlan({ headsUpMin: 30, ovenCapacity: 3, reheatGapMin: 15 });
    await schedule();
    const bake = await lastBake(db);
    expect(bake.bake).toMatchObject({ headsUpMin: 30, ovenCapacity: 3, reheatGapMin: 15 });
    await waitFor(() => expect(fake.ids('sa1:').length).toBeGreaterThan(10));
    const feed = bake.steps.find((s) => s.name === 'Final starter feeding')!;
    const headsUp = fake.intents.get(`sa1:${bake.bake.id}:${feed.stepKey}:headsup`)!;
    expect(fromIso(feed.plannedStartAt) - headsUp.fireAtMs).toBe(30 * 60_000);
  });

  it('heads-up Off plans no heads-up reminders at all, and the starts are still there', async () => {
    const db = await openPlan({ headsUpMin: 0 });
    await schedule();
    const bake = await lastBake(db);
    await waitFor(() => expect(fake.ids('sa1:').length).toBeGreaterThan(5));
    expect(bake.bake.headsUpMin).toBe(0);
    expect(fake.ids('sa1:').filter((id) => id.endsWith(':headsup'))).toHaveLength(0);
    expect(fake.ids('sa1:').filter((id) => id.endsWith(':start')).length).toBe(
      bake.steps.filter((s) => s.notify).length,
    );
  });

  it('the oven line says what Settings holds, and a change in Settings is seen at once on return', async () => {
    // The oven control only shows for two or more loaves.
    await openPlan({ ovenCapacity: 2 }, `/bake/schedule/plan?recipeId=${COUNTRY}&loaves=2`);
    expect(screen.getByText(/Default from Settings: 2/)).toBeTruthy();
    await act(async () => {
      await useSettings.getState().update({ ovenCapacity: 4 });
    });
    expect(screen.getByText(/Default from Settings: 4/)).toBeTruthy();
  });

  it('quiet hours changed in Settings change the warning on the next plan, and nothing about the reminders', async () => {
    const db = await openPlan({
      quietHoursEnabled: true,
      quietStartMin: 22 * 60,
      quietEndMin: 6 * 60,
    });
    expect(screen.getByText('1 step needs you during quiet hours (10 PM–6 AM).')).toBeTruthy();
    await act(async () => {
      await useSettings.getState().update({ quietEndMin: 3 * 60 });
    });
    expect(screen.queryByText(/needs? you during quiet hours/)).toBeNull();
    await act(async () => {
      await useSettings.getState().update({ quietHoursEnabled: false });
    });
    await schedule();
    await waitFor(() => expect(fake.ids('sa1:')).toHaveLength(23));
    expect((await lastBake(db)).bake.status).toBe('scheduled');
  });

  it('a bake planned earlier is not changed when Settings change afterwards', async () => {
    const db = await openPlan({ headsUpMin: 15, ovenCapacity: 1 });
    await schedule();
    const first = await lastBake(db);
    const reminders = JSON.stringify(
      fake.ids('sa1:').map((id) => [id, fake.intents.get(id)?.fireAtMs]),
    );
    await act(async () => {
      await useSettings.getState().update({ headsUpMin: 60, ovenCapacity: 5, reheatGapMin: 30 });
    });
    const again = await lastBake(db);
    expect(again.bake).toEqual(first.bake);
    expect(JSON.stringify(fake.ids('sa1:').map((id) => [id, fake.intents.get(id)?.fireAtMs]))).toBe(
      reminders,
    );
  });
});
