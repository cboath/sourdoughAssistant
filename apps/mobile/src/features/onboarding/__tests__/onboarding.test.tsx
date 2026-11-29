/** Onboarding: each step's states, validation and writes, the root redirect, and the restore path. */
import { act, configure, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import Index from '../../../../app/index';
import { routerSpies } from '../../../__tests__/helpers/mockRouter';
import { clearClients, renderScreen } from '../../../__tests__/helpers/renderScreen';
import { createTestDb } from '../../../db/test-utils';
import { useSettings } from '../../../state/settings';
import { useSnackbarStore } from '../../../state/snackbar';
import { createBackupFile } from '../../backup/export';
import { ImportPreviewScreen } from '../../backup/components/ImportPreviewScreen';
import { useImportSession } from '../../backup/store';
import { createFakeEnv, envHolder, seededDb } from '../../backup/__tests__/support';
import { settingsDb, savedSettings } from '../../settings/__tests__/support';
import { QuietScreen } from '../components/QuietScreen';
import { OnboardOvenScreen } from '../components/OvenScreen';
import { WelcomeScreen } from '../components/WelcomeScreen';
import { rootTarget } from '../redirect';

configure({ asyncUtilTimeout: 5000 });
jest.setTimeout(30_000);

jest.mock(
  'expo-router',
  () => jest.requireActual('../../../__tests__/helpers/mockRouter').mockExpoRouter,
);
jest.mock('../../backup/env', () => ({
  defaultBackupEnv: () => jest.requireActual('../../backup/__tests__/support').envHolder.current,
}));
jest.mock('expo-crypto', () => ({
  randomUUID: () => jest.requireActual('node:crypto').randomUUID(),
}));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn().mockResolvedValue(undefined),
  deactivateKeepAwake: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@shopify/flash-list', () =>
  jest.requireActual('../../../__tests__/helpers/flashListMock'),
);

const picker = jest.requireMock('expo-document-picker') as { getDocumentAsync: jest.Mock };

beforeEach(() => {
  envHolder.current = createFakeEnv({ now: '2026-12-01T09:00:00.000Z' });
  picker.getDocumentAsync.mockReset();
  useSnackbarStore.setState({ current: null });
});
afterEach(() => {
  clearClients();
  routerSpies.reset();
  useImportSession.getState().clear();
  jest.restoreAllMocks();
});

const snackbar = () => useSnackbarStore.getState().current;

describe('root redirect', () => {
  it('goes to onboarding while onboardingCompletedAt is null, and to Bakes once it is set', async () => {
    const db = await settingsDb();
    await renderScreen(<Index />, { db });
    expect(routerSpies.redirect).toHaveBeenCalledWith('/onboarding');

    await act(async () => {
      await useSettings.getState().update({ onboardingCompletedAt: '2026-12-01T09:00:00.000Z' });
    });
    routerSpies.redirect.mockClear();
    await renderScreen(<Index />, { db });
    expect(routerSpies.redirect).toHaveBeenCalledWith('/bakes');
  });

  it('rootTarget is pure: null settings (tests only) go home', () => {
    expect(rootTarget(null)).toBe('/bakes');
    expect(rootTarget({ onboardingCompletedAt: null })).toBe('/onboarding');
    expect(rootTarget({ onboardingCompletedAt: '2026-12-01T09:00:00.000Z' })).toBe('/bakes');
  });
});

describe('step 1: welcome and units', () => {
  it('reads step and title as one heading, preselects the suggested units and says they were suggested', async () => {
    await renderScreen(<WelcomeScreen />, {
      db: await settingsDb({ unitSystem: 'us', temperatureUnit: 'F' }),
    });
    expect(screen.getByText('Step 1 of 3')).toBeTruthy();
    expect(screen.getByText('Bread on time, without the math')).toBeTruthy();
    expect(
      screen.getByRole('header', { name: 'Step 1 of 3. Bread on time, without the math.' }),
    ).toBeTruthy();
    expect(
      screen.getByRole('radio', { name: 'US, ounces and cups' }).props.accessibilityState.checked,
    ).toBe(true);
    expect(screen.getByRole('radio', { name: 'Fahrenheit' }).props.accessibilityState.checked).toBe(
      true,
    );
    expect(screen.getByTestId('onboard-suggested')).toBeTruthy();
    // Nothing is written until Continue.
    expect(routerSpies.push).not.toHaveBeenCalled();
  });

  it('the suggestion note goes away once either value changes', async () => {
    await renderScreen(<WelcomeScreen />, { db: await settingsDb() });
    await fireEvent.press(screen.getByRole('radio', { name: 'Fahrenheit' }));
    expect(screen.queryByTestId('onboard-suggested')).toBeNull();
  });

  it('Continue writes the units and goes to quiet hours; it does not complete onboarding', async () => {
    const db = await settingsDb();
    await renderScreen(<WelcomeScreen />, { db });
    await fireEvent.press(screen.getByRole('radio', { name: 'US, ounces and cups' }));
    await fireEvent.press(screen.getByTestId('onboard-continue'));
    await waitFor(() => expect(routerSpies.push).toHaveBeenCalledWith('/onboarding/quiet-hours'));
    const saved = await savedSettings(db);
    expect(saved.unitSystem).toBe('us');
    expect(saved.onboardingCompletedAt).toBeNull();
  });

  it('Skip setup completes onboarding and writes nothing else, not even an unconfirmed change', async () => {
    const db = await settingsDb();
    await renderScreen(<WelcomeScreen />, { db });
    await fireEvent.press(screen.getByRole('radio', { name: 'US, ounces and cups' }));
    expect(screen.getByTestId('onboard-skip').props.accessibilityHint).toBe(
      'Uses the suggested settings for the rest. You can change them in Settings.',
    );
    await fireEvent.press(screen.getByTestId('onboard-skip'));
    await waitFor(() => expect(routerSpies.dismissTo).toHaveBeenCalledWith('/(tabs)/bakes'));
    const saved = await savedSettings(db);
    expect(saved.onboardingCompletedAt).not.toBeNull();
    expect(saved.unitSystem).toBe('metric');
    expect(saved.quietStartMin).toBe(22 * 60);
  });

  it('a failed write keeps the user on the step with a Retry snackbar', async () => {
    const db = await settingsDb();
    await renderScreen(<WelcomeScreen />, { db });
    jest.spyOn(db.repos.settings, 'update').mockRejectedValueOnce(new Error('disk'));
    await fireEvent.press(screen.getByRole('radio', { name: 'US, ounces and cups' }));
    await fireEvent.press(screen.getByTestId('onboard-continue'));
    await waitFor(() => expect(snackbar()?.actionLabel).toBe('Retry'));
    expect(routerSpies.push).not.toHaveBeenCalled();
    expect(
      screen.getByRole('radio', { name: 'US, ounces and cups' }).props.accessibilityState.checked,
    ).toBe(true);
    await act(async () => snackbar()?.onAction?.());
    await waitFor(async () => expect((await savedSettings(db)).unitSystem).toBe('us'));
  });

  it('"Restore a backup" opens the picker, and cancelling leaves the step as it was', async () => {
    await renderScreen(<WelcomeScreen />, { db: await settingsDb() });
    picker.getDocumentAsync.mockResolvedValueOnce({ canceled: true, assets: null });
    await fireEvent.press(screen.getByTestId('onboard-restore'));
    await waitFor(() => expect(picker.getDocumentAsync).toHaveBeenCalledTimes(1));
    expect(routerSpies.push).not.toHaveBeenCalled();
    expect(useImportSession.getState().session).toBeNull();
  });

  it('a picked file opens the import modal with the restore intent, and writes no settings', async () => {
    const db = await settingsDb();
    await renderScreen(<WelcomeScreen />, { db });
    picker.getDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///cache/picked.json' }],
    });
    await fireEvent.press(screen.getByTestId('onboard-restore'));
    await waitFor(() => expect(routerSpies.push).toHaveBeenCalledWith('/import'));
    expect(useImportSession.getState().session?.intent).toBe('restore');
    expect((await savedSettings(db)).onboardingCompletedAt).toBeNull();
  });
});

describe('step 2: quiet hours', () => {
  it('shows the form with the saved window and goes on with Continue, writing the three values', async () => {
    const db = await settingsDb({ quietStartMin: 23 * 60, quietEndMin: 7 * 60 });
    await renderScreen(<QuietScreen />, { db });
    expect(screen.getByText('Step 2 of 3')).toBeTruthy();
    expect(screen.getByText('Set your quiet hours')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^From, 11 PM/ })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('quiet-toggle'));
    await fireEvent.press(screen.getByTestId('onboard-continue'));
    await waitFor(() => expect(routerSpies.push).toHaveBeenCalledWith('/onboarding/oven'));
    const saved = await savedSettings(db);
    expect(saved.quietHoursEnabled).toBe(false);
    expect(saved.quietStartMin).toBe(23 * 60);
    expect(saved.onboardingCompletedAt).toBeNull();
  });

  it('an invalid window shows the error and does not advance', async () => {
    const db = await settingsDb({ quietStartMin: 360, quietEndMin: 360 });
    await renderScreen(<QuietScreen />, { db });
    expect(screen.getByText("Start and end can't be the same time.")).toBeTruthy();
    await fireEvent.press(screen.getByTestId('onboard-continue'));
    expect(routerSpies.push).not.toHaveBeenCalled();
  });

  it('turning quiet hours off makes the same-time window irrelevant', async () => {
    const db = await settingsDb({ quietStartMin: 360, quietEndMin: 360, quietHoursEnabled: false });
    await renderScreen(<QuietScreen />, { db });
    await fireEvent.press(screen.getByTestId('onboard-continue'));
    await waitFor(() => expect(routerSpies.push).toHaveBeenCalledWith('/onboarding/oven'));
  });

  it('Skip completes onboarding but keeps values confirmed on step 1', async () => {
    const db = await settingsDb({ unitSystem: 'us' });
    await renderScreen(<QuietScreen />, { db });
    await fireEvent.press(screen.getByTestId('quiet-toggle'));
    await fireEvent.press(screen.getByTestId('onboard-skip'));
    await waitFor(() => expect(routerSpies.dismissTo).toHaveBeenCalledWith('/(tabs)/bakes'));
    const saved = await savedSettings(db);
    expect(saved.unitSystem).toBe('us');
    expect(saved.quietHoursEnabled).toBe(true);
    expect(saved.onboardingCompletedAt).not.toBeNull();
  });
});

describe('step 3: oven', () => {
  const bump = (action: 'increment' | 'decrement') =>
    fireEvent(screen.getByTestId('oven-capacity-stepper'), 'accessibilityAction', {
      nativeEvent: { actionName: action },
    });

  it('has no Skip, and Finish writes the capacity and completes onboarding in one update', async () => {
    const db = await settingsDb();
    await renderScreen(<OnboardOvenScreen />, { db });
    expect(screen.getByText('Step 3 of 3')).toBeTruthy();
    expect(screen.queryByTestId('onboard-skip')).toBeNull();
    expect(
      screen.getByRole('adjustable', { name: 'Loaves per oven load' }).props.accessibilityValue
        .text,
    ).toBe('1 loaf');
    await bump('increment');
    await bump('increment');
    const update = jest.spyOn(db.repos.settings, 'update');
    await fireEvent.press(screen.getByTestId('onboard-continue'));
    await waitFor(() => expect(routerSpies.dismissTo).toHaveBeenCalledWith('/(tabs)/bakes'));
    expect(update).toHaveBeenCalledTimes(1);
    const saved = await savedSettings(db);
    expect(saved.ovenCapacity).toBe(3);
    expect(saved.reheatGapMin).toBe(0);
    expect(saved.onboardingCompletedAt).not.toBeNull();
    // No snackbar on success.
    expect(snackbar()).toBeNull();
  });

  it('a failed Finish keeps the user here with their choice, and onboarding stays open', async () => {
    const db = await settingsDb();
    await renderScreen(<OnboardOvenScreen />, { db });
    await bump('increment');
    jest.spyOn(db.repos.settings, 'update').mockRejectedValueOnce(new Error('disk'));
    await fireEvent.press(screen.getByTestId('onboard-continue'));
    await waitFor(() => expect(snackbar()?.actionLabel).toBe('Retry'));
    expect(routerSpies.dismissTo).not.toHaveBeenCalled();
    expect(screen.getByTestId('oven-capacity-stepper').props.accessibilityValue.now).toBe(2);
    expect((await savedSettings(db)).onboardingCompletedAt).toBeNull();
  });
});

describe('restore from onboarding', () => {
  it('a restore on a fresh phone completes onboarding, so the root never loops back', async () => {
    const source = await seededDb();
    const text = (await createBackupFile(source.db, createFakeEnv())).text;
    const uri = 'file:///cache/picked.json';
    envHolder.current.files.store.set(uri, text);
    useImportSession
      .getState()
      .begin({ intent: 'restore', uri, ownsFile: true, autoConfirm: false });

    // A fresh phone: onboarding not completed.
    const db = await createTestDb();
    await db.repos.settings.ensure({ unitSystem: 'metric', temperatureUnit: 'C' });
    await useSettings
      .getState()
      .hydrate(db.repos.settings, { unitSystem: 'metric', temperatureUnit: 'C' });
    expect(rootTarget(useSettings.getState().settings)).toBe('/onboarding');

    await renderScreen(<ImportPreviewScreen />, { db });
    await screen.findByTestId('import-backup-preview');
    jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
      buttons?.find((b) => b.text === 'Replace')?.onPress?.();
    });
    await fireEvent.press(screen.getByTestId('import-restore'));
    await waitFor(() => expect(routerSpies.dismissTo).toHaveBeenCalledWith('/bakes'));

    expect((await db.repos.settings.get())?.onboardingCompletedAt).not.toBeNull();
    expect(useSettings.getState().settings?.onboardingCompletedAt).not.toBeNull();
    expect(rootTarget(useSettings.getState().settings)).toBe('/bakes');
    // And the root route now goes to Bakes.
    routerSpies.redirect.mockClear();
    await renderScreen(<Index />, { db });
    expect(routerSpies.redirect).toHaveBeenCalledWith('/bakes');
  });
});
