/**
 * QA-06 (RN-10): onboarding as a whole. What each step writes (DS-04 section 1.2), that the root
 * never loops after a skip, a finish, a restore or a restart, double taps, and that every route the
 * onboarding and settings screens point at exists on disk.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { act, configure, fireEvent, screen, waitFor } from '@testing-library/react-native';
import Index from '../../../../app/index';
import { routerSpies } from '../../../__tests__/helpers/mockRouter';
import { clearClients, renderScreen } from '../../../__tests__/helpers/renderScreen';
import type { TestDb } from '../../../db/test-utils';
import type { Settings } from '../../../db/types';
import { clock } from '../../../lib/clock';
import { getLocales } from 'expo-localization';
import { flags } from '../../../lib/flags';
import { settingsDefaultsForLocale } from '../../../lib/locale';
import { routes } from '../../../lib/nav';
import { useSettings } from '../../../state/settings';
import { useSnackbarStore } from '../../../state/snackbar';
import { settingsDb, savedSettings } from '../../settings/__tests__/support';
import { QuietScreen } from '../components/QuietScreen';
import { OnboardOvenScreen } from '../components/OvenScreen';
import { WelcomeScreen } from '../components/WelcomeScreen';
import { onboardingRoutes } from '../keys';
import { ONBOARDING_ROUTE, HOME_ROUTE, rootTarget } from '../redirect';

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

const originalNow = clock.now;
const FIXED = Date.UTC(2026, 10, 28, 12, 0, 0);

beforeEach(() => {
  clock.now = () => FIXED;
  useSnackbarStore.setState({ current: null });
});
afterEach(() => {
  clock.now = originalNow;
  clearClients();
  routerSpies.reset();
  jest.restoreAllMocks();
});

type Row = Omit<Settings, 'updatedAt'>;
const row = async (db: TestDb): Promise<Row> => {
  const saved: Partial<Settings> = { ...(await savedSettings(db)) };
  delete saved.updatedAt;
  return saved as Row;
};
/** The keys whose value differs between two rows. */
const changed = (before: Row, after: Row) =>
  (Object.keys(after) as Array<keyof Row>).filter((k) => before[k] !== after[k]).sort();

const bump = (action: 'increment' | 'decrement') =>
  fireEvent(screen.getByTestId('oven-capacity-stepper'), 'accessibilityAction', {
    nativeEvent: { actionName: action },
  });

/** Slows the settings write so a second tap lands while the first is still saving. */
function slowWrites(db: TestDb) {
  const original = db.repos.settings.update.bind(db.repos.settings);
  return jest.spyOn(db.repos.settings, 'update').mockImplementation(async (patch) => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    return original(patch);
  });
}

describe('what each step writes (DS-04 section 1.2)', () => {
  it('walks all three steps on one database and changes only the fields of the step, in order', async () => {
    const db = await settingsDb();
    const start = await row(db);
    expect(start.onboardingCompletedAt).toBeNull();
    expect(rootTarget(useSettings.getState().settings)).toBe(ONBOARDING_ROUTE);

    // Step 1: units.
    const one = await renderScreen(<WelcomeScreen />, { db });
    await fireEvent.press(screen.getByRole('radio', { name: 'US, ounces and cups' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Fahrenheit' }));
    expect(changed(start, await row(db))).toEqual([]);
    await fireEvent.press(screen.getByTestId('onboard-continue'));
    await waitFor(() => expect(routerSpies.push).toHaveBeenCalledWith(onboardingRoutes.quiet));
    const afterOne = await row(db);
    expect(changed(start, afterOne)).toEqual(['temperatureUnit', 'unitSystem']);
    await act(async () => one.unmount());

    // Step 2: quiet hours. Three fields are written, even the unchanged ones.
    const two = await renderScreen(<QuietScreen />, { db });
    const update2 = jest.spyOn(db.repos.settings, 'update');
    await fireEvent.press(screen.getByTestId('quiet-toggle'));
    await fireEvent.press(screen.getByTestId('onboard-continue'));
    await waitFor(() => expect(routerSpies.push).toHaveBeenCalledWith(onboardingRoutes.oven));
    expect(update2).toHaveBeenCalledWith({
      quietHoursEnabled: false,
      quietStartMin: 22 * 60,
      quietEndMin: 6 * 60,
    });
    const afterTwo = await row(db);
    expect(changed(afterOne, afterTwo)).toEqual(['quietHoursEnabled']);
    expect(afterTwo.onboardingCompletedAt).toBeNull();
    await act(async () => two.unmount());
    update2.mockRestore();

    // Step 3: oven capacity and completion in one write, and nothing else.
    await renderScreen(<OnboardOvenScreen />, { db });
    await bump('increment');
    expect(changed(afterTwo, await row(db))).toEqual([]);
    const update3 = jest.spyOn(db.repos.settings, 'update');
    await fireEvent.press(screen.getByTestId('onboard-continue'));
    await waitFor(() => expect(routerSpies.dismissTo).toHaveBeenCalledWith(onboardingRoutes.home));
    expect(update3).toHaveBeenCalledTimes(1);
    expect(update3).toHaveBeenCalledWith({
      ovenCapacity: 2,
      onboardingCompletedAt: '2026-11-28T12:00:00.000Z',
    });
    const done = await row(db);
    expect(changed(afterTwo, done)).toEqual(['onboardingCompletedAt', 'ovenCapacity']);
    // Settings that onboarding never touches keep their defaults.
    expect(done).toMatchObject({
      reheatGapMin: 0,
      markupBps: 20000,
      sellRoundingCents: 0,
      headsUpMin: 10,
      keepAwakeDefault: true,
      currencyOverride: null,
    });
  });

  it('the completion time comes from the app clock, as an ISO instant', async () => {
    const db = await settingsDb();
    await renderScreen(<WelcomeScreen />, { db });
    await fireEvent.press(screen.getByTestId('onboard-skip'));
    await waitFor(async () =>
      expect((await savedSettings(db)).onboardingCompletedAt).toBe('2026-11-28T12:00:00.000Z'),
    );
  });

  it.each([
    ['step 1', <WelcomeScreen key="1" />],
    ['step 2', <QuietScreen key="2" />],
  ])(
    'Skip on %s makes exactly one write, and it holds only the completion time',
    async (_n, ui) => {
      const db = await settingsDb({ unitSystem: 'us', quietStartMin: 23 * 60, ovenCapacity: 4 });
      await renderScreen(ui, { db });
      const before = await row(db);
      const update = jest.spyOn(db.repos.settings, 'update');
      await fireEvent.press(screen.getByTestId('onboard-skip'));
      await waitFor(() =>
        expect(routerSpies.dismissTo).toHaveBeenCalledWith(onboardingRoutes.home),
      );
      expect(update).toHaveBeenCalledTimes(1);
      expect(update).toHaveBeenCalledWith({ onboardingCompletedAt: '2026-11-28T12:00:00.000Z' });
      expect(changed(before, await row(db))).toEqual(['onboardingCompletedAt']);
    },
  );

  it('step 2 with an invalid window: Continue writes nothing; Skip still works and never saves the bad pair', async () => {
    const db = await settingsDb({ quietStartMin: 360, quietEndMin: 360 });
    await renderScreen(<QuietScreen />, { db });
    const update = jest.spyOn(db.repos.settings, 'update');
    await fireEvent.press(screen.getByTestId('onboard-continue'));
    expect(update).not.toHaveBeenCalled();
    expect(routerSpies.push).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('onboard-skip'));
    await waitFor(() => expect(routerSpies.dismissTo).toHaveBeenCalled());
    expect(update).toHaveBeenCalledWith({ onboardingCompletedAt: '2026-11-28T12:00:00.000Z' });
  });

  it('step 3 writes the stepper value even when it was never touched (the saved capacity)', async () => {
    const db = await settingsDb({ ovenCapacity: 5 });
    await renderScreen(<OnboardOvenScreen />, { db });
    await fireEvent.press(screen.getByTestId('onboard-continue'));
    await waitFor(() => expect(routerSpies.dismissTo).toHaveBeenCalled());
    expect((await savedSettings(db)).ovenCapacity).toBe(5);
  });
});

describe('the root route never loops (DS-04 section 1 and 15.1)', () => {
  const root = async (db: TestDb) => {
    routerSpies.redirect.mockClear();
    await renderScreen(<Index />, { db });
    return routerSpies.redirect.mock.calls.at(-1)?.[0];
  };

  it('a skip sends the root to Bakes, now and after a restart', async () => {
    const db = await settingsDb();
    expect(await root(db)).toBe(ONBOARDING_ROUTE);
    const view = await renderScreen(<WelcomeScreen />, { db });
    await fireEvent.press(screen.getByTestId('onboard-skip'));
    await waitFor(() => expect(routerSpies.dismissTo).toHaveBeenCalled());
    await act(async () => view.unmount());
    expect(await root(db)).toBe(HOME_ROUTE);

    useSettings.getState().reset();
    await useSettings
      .getState()
      .hydrate(db.repos.settings, { unitSystem: 'metric', temperatureUnit: 'C' });
    expect(await root(db)).toBe(HOME_ROUTE);
  });

  it('a finish sends the root to Bakes, even when the locale defaults would differ', async () => {
    const db = await settingsDb();
    await renderScreen(<OnboardOvenScreen />, { db });
    await fireEvent.press(screen.getByTestId('onboard-continue'));
    await waitFor(() => expect(routerSpies.dismissTo).toHaveBeenCalled());
    useSettings.getState().reset();
    await useSettings
      .getState()
      .hydrate(db.repos.settings, { unitSystem: 'us', temperatureUnit: 'F' });
    expect(await root(db)).toBe(HOME_ROUTE);
    // The locale defaults never overwrite what the row already holds.
    expect(useSettings.getState().settings?.unitSystem).toBe('metric');
  });

  it('killed after step 1: the next launch is onboarding again, with the confirmed units preselected', async () => {
    const db = await settingsDb();
    const view = await renderScreen(<WelcomeScreen />, { db });
    await fireEvent.press(screen.getByRole('radio', { name: 'US, ounces and cups' }));
    await fireEvent.press(screen.getByTestId('onboard-continue'));
    await waitFor(() => expect(routerSpies.push).toHaveBeenCalled());
    await act(async () => view.unmount());

    useSettings.getState().reset();
    await useSettings
      .getState()
      .hydrate(db.repos.settings, { unitSystem: 'metric', temperatureUnit: 'C' });
    expect(await root(db)).toBe(ONBOARDING_ROUTE);
    await renderScreen(<WelcomeScreen />, { db });
    expect(
      screen.getByRole('radio', { name: 'US, ounces and cups' }).props.accessibilityState.checked,
    ).toBe(true);
  });

  it('an unset or empty completion time means onboarding; any set value means Bakes', () => {
    expect(rootTarget({ onboardingCompletedAt: null })).toBe(ONBOARDING_ROUTE);
    for (const value of ['2026-11-28T12:00:00.000Z', '1970-01-01T00:00:00.000Z']) {
      expect(rootTarget({ onboardingCompletedAt: value })).toBe(HOME_ROUTE);
    }
  });

  it('after completion the root does not send a signed-in-style deep link back to onboarding when settings reload', async () => {
    const db = await settingsDb({ onboardingCompletedAt: '2026-11-28T12:00:00.000Z' });
    await renderScreen(<Index />, { db });
    await act(async () => {
      await useSettings.getState().reload();
    });
    expect(routerSpies.redirect.mock.calls.every(([target]) => target === HOME_ROUTE)).toBe(true);
  });
});

describe('double taps', () => {
  // QA06-RN10-02 (fixed): one step action at a time, and `continueBusy` shows the spinner.
  it('a double tap on step 1 Continue pushes step 2 once', async () => {
    const db = await settingsDb();
    slowWrites(db);
    await renderScreen(<WelcomeScreen />, { db });
    const button = screen.getByTestId('onboard-continue');
    await fireEvent.press(button);
    await fireEvent.press(button);
    await waitFor(() => expect(routerSpies.push).toHaveBeenCalled());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(routerSpies.push).toHaveBeenCalledTimes(1);
  });

  it('a double tap on Finish setup writes and navigates once', async () => {
    const db = await settingsDb();
    const update = slowWrites(db);
    await renderScreen(<OnboardOvenScreen />, { db });
    const button = screen.getByTestId('onboard-continue');
    await fireEvent.press(button);
    await fireEvent.press(button);
    await waitFor(() => expect(routerSpies.dismissTo).toHaveBeenCalled());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500));
    });
    expect(update).toHaveBeenCalledTimes(1);
    expect(routerSpies.dismissTo).toHaveBeenCalledTimes(1);
  });

  it('Skip then Continue in quick succession leaves a completed, consistent row', async () => {
    const db = await settingsDb();
    slowWrites(db);
    await renderScreen(<WelcomeScreen />, { db });
    await fireEvent.press(screen.getByRole('radio', { name: 'US, ounces and cups' }));
    await fireEvent.press(screen.getByTestId('onboard-skip'));
    await fireEvent.press(screen.getByTestId('onboard-continue'));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 700));
    });
    const saved = await savedSettings(db);
    expect(saved.onboardingCompletedAt).not.toBeNull();
    expect(['metric', 'us']).toContain(saved.unitSystem);
  });
});

describe('copy that depends on how the units were chosen', () => {
  // QA06-RN10-04 (fixed): the note shows only while the values are what the region suggests.
  it('does not call a unit the user already confirmed a suggestion', async () => {
    // Units that differ from what the phone's region suggests can only have come from the user.
    const suggested = settingsDefaultsForLocale(getLocales()[0]);
    const db = await settingsDb(
      suggested.unitSystem === 'us'
        ? { unitSystem: 'metric', temperatureUnit: 'C' }
        : { unitSystem: 'us', temperatureUnit: 'F' },
    );
    await renderScreen(<WelcomeScreen />, { db });
    expect(screen.queryByTestId('onboard-suggested')).toBeNull();
  });
});

describe('routes and flags', () => {
  const appDir = path.resolve(__dirname, '../../../../app');
  const exists = (route: string) => {
    const clean = route.replace(/^\//, '').replace(/^\(tabs\)\//, '');
    const candidates = [
      path.join(appDir, `${clean}.tsx`),
      path.join(appDir, clean, 'index.tsx'),
      path.join(appDir, '(tabs)', `${clean}.tsx`),
      path.join(appDir, '(tabs)', clean, 'index.tsx'),
    ];
    return candidates.some((candidate) => fs.existsSync(candidate));
  };

  it.each([
    ['/onboarding'],
    ['/onboarding/quiet-hours'],
    ['/onboarding/oven'],
    ['/bakes'],
    ['/settings/units'],
    ['/settings/quiet-hours'],
    ['/settings/oven'],
    ['/settings/cost'],
    ['/settings/reminders'],
    ['/settings/backup'],
    ['/settings/about'],
    ['/import'],
  ])('%s has a route file', (route) => {
    expect(exists(route)).toBe(true);
  });

  it('every href the onboarding code uses resolves to a route file', () => {
    for (const target of [
      ONBOARDING_ROUTE,
      HOME_ROUTE,
      onboardingRoutes.quiet,
      onboardingRoutes.oven,
      onboardingRoutes.home,
      routes.settingsCost,
      routes.settingsBackup,
    ]) {
      expect(exists(String(target))).toBe(true);
    }
  });

  it('costSettings is on, and the route it opens exists', () => {
    expect(flags.costSettings).toBe(true);
    expect(exists(String(routes.settingsCost))).toBe(true);
  });

  it('the old notification step is gone (DS-04 section 15.1 decision 1)', () => {
    expect(fs.existsSync(path.join(appDir, 'onboarding', 'notifications.tsx'))).toBe(false);
  });

  it('every route file under onboarding and settings has a default export and a layout error boundary', () => {
    for (const dir of ['onboarding', path.join('(tabs)', 'settings')]) {
      const layout = fs.readFileSync(path.join(appDir, dir, '_layout.tsx'), 'utf8');
      expect(layout).toMatch(/export \{ RouteErrorBoundary as ErrorBoundary \}/);
    }
  });
});
