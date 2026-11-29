/**
 * QA-06 (RN-10): what a settings change does to the reminders and bakes that already exist, the
 * test reminder against the real notification service, and that every setting survives a restart.
 *
 * Spec: DS-04 sections 5.2 (quiet hours reschedule nothing), 6.3 and 7.4 (bakes keep their own
 * oven plan and price), 8.1 (test reminder in the `satest:` namespace) and 15.1 decision 15
 * (heads-up applies to new bakes only).
 */
import { act, configure, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { routerSpies } from '../../../__tests__/helpers/mockRouter';
import { clearClients, renderScreen } from '../../../__tests__/helpers/renderScreen';
import type { TestDb } from '../../../db/test-utils';
import { clock } from '../../../lib/clock';
import { useSettings } from '../../../state/settings';
import { useSnackbarStore } from '../../../state/snackbar';
import { expoNotifier } from '../../notifications/expoNotifier';
import { getNotificationService, reconcileNotifications } from '../../notifications/instance';
import { registerNotifications, unregisterNotifications } from '../../notifications/register';
import { usePermissions } from '../../notifications/store';
import type { FakeNotifier } from '../../notifications/__tests__/fixtures';
import { createBakeService } from '../../schedule/services/bakeService';
import { NOW, ZONE, makeBake, seededDb } from '../../live/__tests__/helpers';
import { OvenScreen } from '../components/OvenScreen';
import { PricingScreen } from '../components/PricingScreen';
import { QuietHoursScreen } from '../components/QuietHoursScreen';
import { RemindersScreen } from '../components/RemindersScreen';
import { SettingsScreen } from '../components/SettingsScreen';
import { UnitsScreen } from '../components/UnitsScreen';

configure({ asyncUtilTimeout: 5000 });
jest.setTimeout(30_000);

jest.mock(
  'expo-router',
  () => jest.requireActual('../../../__tests__/helpers/mockRouter').mockExpoRouter,
);
jest.mock('expo-crypto', () => ({
  randomUUID: () => jest.requireActual('node:crypto').randomUUID(),
}));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('@shopify/flash-list', () =>
  jest.requireActual('../../../__tests__/helpers/flashListMock'),
);
jest.mock('expo-notifications', () =>
  jest
    .requireActual('../../notifications/__tests__/expoNotificationsMock')
    .createExpoNotificationsMock(),
);
// The OS queue is a fake; the service, planner and register wiring above it are real.
jest.mock('../../notifications/expoNotifier', () => ({
  expoNotifier: jest
    .requireActual('../../notifications/__tests__/fixtures')
    .createFakeNotifier('ios'),
}));

const fake = expoNotifier as unknown as FakeNotifier;
const originalNow = clock.now;
const originalZone = clock.zone;
const time = { now: NOW };

beforeEach(() => {
  time.now = NOW;
  clock.now = () => time.now;
  clock.zone = () => ZONE;
  fake.store.clear();
  fake.intents.clear();
  fake.permission = 'granted';
  fake.calls = { schedule: 0, cancel: 0, cancelAll: 0 };
  usePermissions.getState().reset();
  useSnackbarStore.setState({ current: null });
});
afterEach(() => {
  unregisterNotifications();
  clock.now = originalNow;
  clock.zone = originalZone;
  clearClients();
  routerSpies.reset();
  jest.restoreAllMocks();
});

/** A database with a hydrated settings row, one real bake (heads-up 15, oven 1) and its reminders. */
async function arrange(): Promise<{ db: TestDb; bakeId: string }> {
  const db = await seededDb();
  useSettings.getState().reset();
  await useSettings
    .getState()
    .hydrate(db.repos.settings, { unitSystem: 'metric', temperatureUnit: 'C' });
  registerNotifications(db.repos);
  await getNotificationService()!.refreshPermissions();
  const bake = await makeBake(db, {
    service: createBakeService(db.repos, () => undefined),
    headsUpMin: 15,
    ovenCapacity: 1,
  });
  return { db, bakeId: bake.bake.id };
}

const pendingSnapshot = () =>
  JSON.stringify(
    fake
      .ids('sa1:')
      .map((id) => [
        id,
        fake.intents.get(id)?.fireAtMs,
        fake.intents.get(id)?.title,
        fake.store.get(id),
      ]),
  );

const step = (id: string, action: 'increment' | 'decrement') =>
  fireEvent(screen.getByTestId(id), 'accessibilityAction', {
    nativeEvent: { actionName: action },
  });

const pickTime = (date: Date) =>
  fireEvent(
    screen.getByTestId('time-picker'),
    'valueChange',
    { nativeEvent: { timestamp: date.getTime(), utcOffset: 0 } },
    date,
  );

describe('a settings change reschedules nothing and leaves saved bakes alone', () => {
  const cases: Array<
    [string, React.ReactElement, (db: TestDb) => Promise<void>, Record<string, unknown>]
  > = [
    [
      'heads-up 30 min',
      <RemindersScreen key="a" />,
      async () => {
        await fireEvent.press(screen.getByTestId('headsup-30'));
      },
      { headsUpMin: 30 },
    ],
    [
      'heads-up Off',
      <RemindersScreen key="b" />,
      async () => {
        await fireEvent.press(screen.getByTestId('headsup-0'));
      },
      { headsUpMin: 0 },
    ],
    [
      'quiet hours off',
      <QuietHoursScreen key="c" />,
      async () => {
        await fireEvent.press(screen.getByTestId('quiet-toggle'));
      },
      { quietHoursEnabled: false },
    ],
    [
      'quiet hours From 9:30 PM',
      <QuietHoursScreen key="d" />,
      async () => {
        await fireEvent.press(screen.getByRole('button', { name: /^From, 10 PM/ }));
        await pickTime(new Date(2000, 0, 1, 21, 30));
        await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
      },
      { quietStartMin: 21 * 60 + 30 },
    ],
    [
      'oven 3 loaves and a 10 minute gap',
      <OvenScreen key="e" />,
      async () => {
        await step('oven-capacity-stepper', 'increment');
        await step('oven-capacity-stepper', 'increment');
        await step('oven-gap-stepper', 'increment');
        await step('oven-gap-stepper', 'increment');
      },
      { ovenCapacity: 3, reheatGapMin: 10 },
    ],
    [
      'units US and Fahrenheit',
      <UnitsScreen key="f" />,
      async () => {
        await fireEvent.press(screen.getByRole('radio', { name: 'US, ounces and cups' }));
        await fireEvent.press(screen.getByRole('radio', { name: 'Fahrenheit' }));
      },
      { unitSystem: 'us', temperatureUnit: 'F' },
    ],
    [
      'markup 250 and rounding $0.25',
      <PricingScreen key="g" />,
      async () => {
        await fireEvent.changeText(screen.getByTestId('markup-field'), '250');
        await fireEvent(screen.getByTestId('markup-field'), 'blur');
        await fireEvent.press(screen.getByTestId('rounding-25'));
      },
      { markupBps: 25000, sellRoundingCents: 25 },
    ],
  ];

  it.each(cases)('%s', async (_name, ui, act_, expected) => {
    const { db, bakeId } = await arrange();
    const before = pendingSnapshot();
    expect(fake.ids('sa1:').length).toBeGreaterThan(10);
    const reconcile = jest.spyOn(getNotificationService()!, 'reconcile');
    const calls = { ...fake.calls };
    const bakeBefore = (await db.repos.bakes.get(bakeId))!;

    await renderScreen(ui, { db });
    await act_(db);
    await waitFor(async () => {
      const saved = (await db.repos.settings.get())!;
      for (const [key, value] of Object.entries(expected)) {
        expect(saved[key as keyof typeof saved]).toBe(value);
      }
    });
    // Let any debounced write and any (unwanted) follow-up work finish.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
    });

    expect(reconcile).not.toHaveBeenCalled();
    expect(fake.calls).toEqual(calls);
    expect(pendingSnapshot()).toBe(before);
    const bakeAfter = (await db.repos.bakes.get(bakeId))!;
    expect(bakeAfter.bake).toEqual(bakeBefore.bake);
    expect(bakeAfter.bake).toMatchObject({ headsUpMin: 15, ovenCapacity: 1, reheatGapMin: 0 });
    expect(bakeAfter.steps.map((s) => s.plannedStartAt)).toEqual(
      bakeBefore.steps.map((s) => s.plannedStartAt),
    );
  });

  it('the heads-up reminders already pending keep the lead the bake was planned with', async () => {
    const { db, bakeId } = await arrange();
    const lead = (id: string) => {
      const [, , ...rest] = id.split(':');
      const key = rest.slice(0, -1).join(':');
      const startId = `sa1:${bakeId}:${key}:start`;
      return fake.intents.get(startId)!.fireAtMs - fake.intents.get(id)!.fireAtMs;
    };
    const headsUps = fake.ids(`sa1:${bakeId}:`).filter((id) => id.endsWith(':headsup'));
    expect(headsUps.length).toBeGreaterThan(3);
    await renderScreen(<RemindersScreen />, { db });
    await fireEvent.press(screen.getByTestId('headsup-60'));
    await waitFor(async () => expect((await db.repos.settings.get())?.headsUpMin).toBe(60));
    // Opening the app again runs a diff reconcile; it must not pick up the new lead either.
    await act(async () => {
      await reconcileNotifications({ mode: 'diff' });
    });
    for (const id of headsUps) expect(lead(id)).toBe(15 * 60_000);
  });
});

describe('the test reminder (DS-04 section 8.1, satest: namespace)', () => {
  async function openReminders() {
    const { db, bakeId } = await arrange();
    await renderScreen(<RemindersScreen />, { db });
    await waitFor(() =>
      expect(screen.getByTestId('rem-test').props.accessibilityState.disabled).toBe(false),
    );
    return { db, bakeId };
  }

  it('schedules exactly one satest: notification 10 s out, flagged as a test, and none under sa1:', async () => {
    await openReminders();
    const sa1Before = pendingSnapshot();
    await fireEvent.press(screen.getByTestId('rem-test'));
    await waitFor(() => expect(fake.ids('satest:')).toHaveLength(1));
    const id = fake.ids('satest:')[0]!;
    expect(id).toBe(`satest:${NOW}`);
    const intent = fake.intents.get(id)!;
    expect(intent.fireAtMs).toBe(NOW + 10_000);
    expect(intent.kind).toBe('test');
    expect(intent.bakeId).toBeNull();
    expect(intent.title).toBe('Test reminder');
    expect(intent.body).toBe('This is how step reminders look.');
    expect(intent.data).toMatchObject({ v: 1, kind: 'test' });
    // Nothing of the real bake moved.
    expect(pendingSnapshot()).toBe(sa1Before);
    await waitFor(() =>
      expect(useSnackbarStore.getState().current?.message).toMatch(/^Test reminder in 10 seconds/),
    );
  });

  it('survives both reconcile modes and a heads-up change made after it was scheduled', async () => {
    await openReminders();
    await fireEvent.press(screen.getByTestId('rem-test'));
    await waitFor(() => expect(fake.ids('satest:')).toHaveLength(1));
    await act(async () => {
      await reconcileNotifications({ mode: 'rebuild' });
      await reconcileNotifications({ mode: 'diff' });
    });
    await fireEvent.press(screen.getByTestId('headsup-5'));
    await act(async () => {
      await reconcileNotifications({ mode: 'diff' });
    });
    expect(fake.ids('satest:')).toHaveLength(1);
  });

  it('a second test replaces the first instead of stacking', async () => {
    await openReminders();
    await fireEvent.press(screen.getByTestId('rem-test'));
    await waitFor(() => expect(fake.ids('satest:')).toHaveLength(1));
    time.now += 4_000;
    await fireEvent.press(screen.getByTestId('rem-test'));
    await waitFor(() => expect(fake.ids('satest:')).toEqual([`satest:${NOW + 4_000}`]));
  });

  it('a double tap while it is scheduling sends one', async () => {
    await openReminders();
    const original = fake.schedule.bind(fake);
    const schedule = jest.spyOn(fake, 'schedule').mockImplementation(async (intent) => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      await original(intent);
    });
    const button = screen.getByTestId('rem-test');
    await fireEvent.press(button);
    await fireEvent.press(button);
    await waitFor(() => expect(fake.ids('satest:')).toHaveLength(1));
    expect(schedule).toHaveBeenCalledTimes(1);
  });

  it('is disabled when reminders are off, and a press does nothing', async () => {
    const { db } = await arrange();
    fake.permission = 'denied';
    await getNotificationService()!.refreshPermissions();
    await renderScreen(<RemindersScreen />, { db });
    const button = screen.getByTestId('rem-test');
    expect(button.props.accessibilityState.disabled).toBe(true);
    expect(button.props.accessibilityHint).toBe('Turn on reminders first.');
    await fireEvent.press(button);
    expect(fake.ids('satest:')).toHaveLength(0);
  });

  it('says so, and leaves nothing pending, when the permission was revoked since the screen opened', async () => {
    await openReminders();
    // Revoked in system settings while the app is running: the cached state is still "granted".
    fake.permission = 'denied';
    await fireEvent.press(screen.getByTestId('rem-test'));
    await waitFor(() =>
      expect(useSnackbarStore.getState().current?.message).toBe(
        "Couldn't schedule the test reminder. Try again.",
      ),
    );
    expect(fake.ids('satest:')).toHaveLength(0);
  });

  it('a failing OS queue is reported, not thrown', async () => {
    await openReminders();
    jest.spyOn(fake, 'schedule').mockRejectedValueOnce(new Error('queue full'));
    await fireEvent.press(screen.getByTestId('rem-test'));
    await waitFor(() =>
      expect(useSnackbarStore.getState().current?.message).toBe(
        "Couldn't schedule the test reminder. Try again.",
      ),
    );
    expect(screen.getByTestId('rem-test').props.accessibilityState.disabled).toBe(false);
  });
});

describe('persistence: every setting survives a restart', () => {
  it('writes through each screen, then reads the same values back from a fresh store', async () => {
    const { db } = await arrange();
    const settingsBefore = (await db.repos.settings.get())!;

    const units = await renderScreen(<UnitsScreen />, { db });
    await fireEvent.press(screen.getByRole('radio', { name: 'US, ounces and cups' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Fahrenheit' }));
    await act(async () => units.unmount());
    clearClients();

    const ui: Array<[React.ReactElement, () => Promise<void>]> = [
      [
        <QuietHoursScreen key="q" />,
        async () => {
          await fireEvent.press(screen.getByRole('button', { name: /^To, 6 AM/ }));
          await pickTime(new Date(2000, 0, 1, 7, 15));
          await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
        },
      ],
      [
        <OvenScreen key="o" />,
        async () => {
          await step('oven-capacity-stepper', 'increment');
          await step('oven-gap-stepper', 'increment');
        },
      ],
      [
        <PricingScreen key="p" />,
        async () => {
          await fireEvent.changeText(screen.getByTestId('markup-field'), '175.5');
          await fireEvent(screen.getByTestId('markup-field'), 'blur');
          await fireEvent.press(screen.getByTestId('rounding-50'));
        },
      ],
      [
        <RemindersScreen key="r" />,
        async () => {
          await fireEvent.press(screen.getByTestId('headsup-60'));
        },
      ],
      [
        <SettingsScreen key="s" />,
        async () => {
          await fireEvent.press(screen.getByTestId('settings-keep-awake'));
        },
      ],
    ];
    for (const [element, run] of ui) {
      const view = await renderScreen(element, { db });
      await run();
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 500));
      });
      await act(async () => view.unmount());
      clearClients();
    }

    const expected = {
      unitSystem: 'us',
      temperatureUnit: 'F',
      quietEndMin: 7 * 60 + 15,
      ovenCapacity: 2,
      reheatGapMin: 5,
      markupBps: 17550,
      sellRoundingCents: 50,
      headsUpMin: 60,
      keepAwakeDefault: false,
    };
    expect(await db.repos.settings.get()).toMatchObject(expected);

    // A restart: the store is emptied and hydrated again from the same database.
    useSettings.getState().reset();
    expect(useSettings.getState().settings).toBeNull();
    await useSettings
      .getState()
      .hydrate(db.repos.settings, { unitSystem: 'metric', temperatureUnit: 'C' });
    expect(useSettings.getState().settings).toMatchObject(expected);
    // Locale defaults never overwrite a saved row, and unrelated fields are untouched.
    const after = useSettings.getState().settings!;
    expect(after.createdAt).toBe(settingsBefore.createdAt);
    expect(after.onboardingCompletedAt).toBe(settingsBefore.onboardingCompletedAt);
    expect(after.quietStartMin).toBe(settingsBefore.quietStartMin);
    expect(after.quietHoursEnabled).toBe(settingsBefore.quietHoursEnabled);
    expect(after.currencyOverride).toBe(settingsBefore.currencyOverride);
  });

  it('rapid changes on different screens are all kept, in order (the store queue)', async () => {
    const { db } = await arrange();
    const { update } = useSettings.getState();
    await act(async () => {
      await Promise.all([
        update({ headsUpMin: 30 }),
        update({ quietHoursEnabled: false }),
        update({ headsUpMin: 5 }),
        update({ ovenCapacity: 4 }),
      ]);
    });
    expect(await db.repos.settings.get()).toMatchObject({
      headsUpMin: 5,
      quietHoursEnabled: false,
      ovenCapacity: 4,
    });
  });

  it('a write that fails is not half-applied: the store and the row both keep the old value', async () => {
    const { db } = await arrange();
    jest.spyOn(db.repos.settings, 'update').mockRejectedValueOnce(new Error('disk full'));
    await expect(useSettings.getState().update({ headsUpMin: 30 })).rejects.toThrow('disk full');
    expect(useSettings.getState().settings?.headsUpMin).toBe(10);
    expect((await db.repos.settings.get())?.headsUpMin).toBe(10);
    await expect(useSettings.getState().update({ headsUpMin: 30 })).resolves.toBeTruthy();
  });
});
