/** SETTINGS root and its sub-screens: rows, validation and persistence (DS-04 sections 4 to 8). */
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { routerSpies } from '../../../__tests__/helpers/mockRouter';
import { clearClients, renderScreen } from '../../../__tests__/helpers/renderScreen';
import type { SettingsPatch } from '../../../db/types';
import { useSettings } from '../../../state/settings';
import { useSnackbarStore } from '../../../state/snackbar';
import { setNotificationService } from '../../notifications/instance';
import type { NotificationService } from '../../notifications/service';
import { usePermissions } from '../../notifications/store';
import { COUNTRY, createFakeEnv, envHolder } from '../../backup/__tests__/support';
import { seedDatabase } from '../../../db/seed';
import { OvenScreen } from '../components/OvenScreen';
import { PricingScreen } from '../components/PricingScreen';
import { QuietHoursScreen } from '../components/QuietHoursScreen';
import { RemindersScreen } from '../components/RemindersScreen';
import { SettingsScreen } from '../components/SettingsScreen';
import { UnitsScreen } from '../components/UnitsScreen';
import { savedSettings, settingsDb } from './support';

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
jest.mock('expo-notifications', () =>
  jest
    .requireActual('../../notifications/__tests__/expoNotificationsMock')
    .createExpoNotificationsMock(),
);
jest.mock('../../../lib/appInfo', () => ({
  getAppInfo: () => ({ version: '1.2.3', build: '7', platform: 'ios' }),
}));
jest.mock('@shopify/flash-list', () =>
  jest.requireActual('../../../__tests__/helpers/flashListMock'),
);

const service = {
  refreshPermissions: jest.fn(async () => undefined),
  scheduleTestReminder: jest.fn(async () => true),
  reconcile: jest.fn(async () => null),
} as unknown as jest.Mocked<NotificationService>;

beforeEach(() => {
  envHolder.current = createFakeEnv();
  usePermissions.getState().reset();
  setNotificationService(service);
  useSnackbarStore.setState({ current: null });
});
afterEach(() => {
  clearClients();
  routerSpies.reset();
  setNotificationService(null);
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

const snackbar = () => useSnackbarStore.getState().current;

async function open(ui: React.ReactElement, patch: SettingsPatch = {}) {
  const db = await settingsDb(patch);
  await renderScreen(ui, { db });
  return db;
}

describe('SETTINGS root', () => {
  it('shows each row with its value and the privacy footer', async () => {
    await open(<SettingsScreen />);
    expect(screen.getByText('Metric · °C')).toBeTruthy();
    expect(screen.getByText('10:00 PM–6:00 AM')).toBeTruthy();
    expect(screen.getByText('1 loaf at a time')).toBeTruthy();
    expect(screen.getByText(/200% markup/)).toBeTruthy();
    expect(screen.getByText('Version 1.2.3')).toBeTruthy();
    expect(screen.getByText('Everything you enter stays on this phone.')).toBeTruthy();
    // The Your data rows are part of the screen (RN-09).
    expect(await screen.findByTestId('settings-backup')).toBeTruthy();
    expect(screen.getByTestId('settings-import-recipe')).toBeTruthy();
    expect(screen.getByTestId('settings-export-recipe')).toBeTruthy();
  });

  it('reads the units, quiet hours and reminders in words for a screen reader', async () => {
    await open(<SettingsScreen />);
    expect(screen.getByTestId('settings-units').props.accessibilityLabel).toBe(
      'Units, Metric, Celsius',
    );
    expect(screen.getByTestId('settings-quiet').props.accessibilityLabel).toBe(
      'Quiet hours, 10 PM to 6 AM, overnight',
    );
  });

  it('shows Off when quiet hours are off, and the oven gap and rounding when set', async () => {
    await open(<SettingsScreen />, {
      quietHoursEnabled: false,
      ovenCapacity: 2,
      reheatGapMin: 10,
      sellRoundingCents: 25,
    });
    expect(screen.getByText('Off')).toBeTruthy();
    expect(screen.getByText('2 loaves at a time · 10 min between loads')).toBeTruthy();
    expect(screen.getByText('200% markup · round up to $0.25')).toBeTruthy();
  });

  it.each([
    ['unknown', 'unknown', 'Reminders'],
    ['granted', 'notApplicable', 'Reminders, On, 10 minute heads-up'],
    ['denied', 'notApplicable', 'Reminders, Off'],
    ['undetermined', 'notApplicable', 'Reminders, Not set up'],
    ['granted', 'denied', 'Reminders, On, may be late'],
  ] as const)(
    'Reminders row for %s notifications and %s alarms',
    async (notifications, exactAlarm, label) => {
      await open(<SettingsScreen />);
      await act(async () => usePermissions.getState().set({ notifications, exactAlarm }));
      expect(screen.getByTestId('settings-reminders').props.accessibilityLabel).toBe(label);
      if (notifications === 'denied') expect(screen.getByText('Off')).toBeTruthy();
      if (exactAlarm === 'denied') expect(screen.getByText('May be late')).toBeTruthy();
    },
  );

  it('Keep screen on is one switch that saves, and is the same value the live view uses', async () => {
    const db = await open(<SettingsScreen />);
    const row = screen.getByTestId('settings-keep-awake');
    expect(row.props.accessibilityLabel).toBe('Keep screen on during bakes');
    expect(row.props.accessibilityState.checked).toBe(true);
    await fireEvent.press(row);
    await waitFor(async () => expect((await savedSettings(db)).keepAwakeDefault).toBe(false));
    expect(useSettings.getState().settings?.keepAwakeDefault).toBe(false);
    expect(snackbar()).toBeNull();
  });

  it('a failed write reverts the switch, says so, and Retry saves the same value', async () => {
    const db = await open(<SettingsScreen />);
    jest.spyOn(db.repos.settings, 'update').mockRejectedValueOnce(new Error('disk'));
    await fireEvent.press(screen.getByTestId('settings-keep-awake'));
    await waitFor(() => expect(snackbar()?.message).toBe("Couldn't save. Try again."));
    expect(screen.getByTestId('settings-keep-awake').props.accessibilityState.checked).toBe(true);
    expect((await savedSettings(db)).keepAwakeDefault).toBe(true);
    await act(async () => snackbar()?.onAction?.());
    await waitFor(async () => expect((await savedSettings(db)).keepAwakeDefault).toBe(false));
  });

  it.each([
    ['settings-units', '/settings/units'],
    ['settings-quiet', '/settings/quiet-hours'],
    ['settings-oven', '/settings/oven'],
    ['settings-reminders', '/settings/reminders'],
    ['settings-pricing', '/settings/cost'],
    ['settings-backup', '/settings/backup'],
    ['settings-about', '/settings/about'],
  ])('%s opens %s', async (testID, path) => {
    await open(<SettingsScreen />);
    await fireEvent.press(await screen.findByTestId(testID));
    expect(routerSpies.push).toHaveBeenCalledWith(path);
  });
});

describe('SET-UNITS', () => {
  it('saves each choice as it changes and spells the segments out for a screen reader', async () => {
    const db = await open(<UnitsScreen />);
    expect(screen.getByRole('radio', { name: 'Metric, grams and milliliters' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'US, ounces and cups' }));
    await waitFor(async () => expect((await savedSettings(db)).unitSystem).toBe('us'));
    await fireEvent.press(screen.getByRole('radio', { name: 'Fahrenheit' }));
    await waitFor(async () => expect((await savedSettings(db)).temperatureUnit).toBe('F'));
    expect(
      screen.getByRole('radio', { name: 'US, ounces and cups' }).props.accessibilityState.checked,
    ).toBe(true);
    expect(screen.getByText(/Nothing you've saved is converted or changed/)).toBeTruthy();
  });
});

describe('SET-QUIET', () => {
  const pick = (date: Date) =>
    fireEvent(
      screen.getByTestId('time-picker'),
      'valueChange',
      { nativeEvent: { timestamp: date.getTime(), utcOffset: 0 } },
      date,
    );

  it('shows the window summary, and hides (not disables) the fields when turned off', async () => {
    const db = await open(<QuietHoursScreen />);
    expect(screen.getByTestId('quiet-summary')).toHaveTextContent('8 h, overnight');
    expect(screen.getByRole('button', { name: /^From, 10 PM/ })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('quiet-toggle'));
    await waitFor(async () => expect((await savedSettings(db)).quietHoursEnabled).toBe(false));
    expect(screen.queryByTestId('quiet-from')).toBeNull();
    // The times are kept for when it is turned back on.
    expect((await savedSettings(db)).quietStartMin).toBe(22 * 60);
  });

  it('writes a new From time chosen in the picker', async () => {
    const db = await open(<QuietHoursScreen />);
    await fireEvent.press(screen.getByRole('button', { name: /^From, 10 PM/ }));
    await pick(new Date(2000, 0, 1, 21, 30));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await waitFor(async () => expect((await savedSettings(db)).quietStartMin).toBe(21 * 60 + 30));
    expect(screen.getByTestId('quiet-summary')).toHaveTextContent('8 h 30 min, overnight');
  });

  it('From equal to To shows the error and writes nothing', async () => {
    const db = await open(<QuietHoursScreen />);
    await fireEvent.press(screen.getByRole('button', { name: /^To, 6 AM/ }));
    await pick(new Date(2000, 0, 1, 22, 0));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(await screen.findByText("Start and end can't be the same time.")).toBeTruthy();
    expect((await savedSettings(db)).quietEndMin).toBe(6 * 60);
  });

  it('a same-day window is not called overnight', async () => {
    await open(<QuietHoursScreen />, { quietStartMin: 13 * 60, quietEndMin: 16 * 60 });
    expect(screen.getByTestId('quiet-summary')).toHaveTextContent('3 h');
    expect(screen.getByTestId('quiet-summary')).not.toHaveTextContent('overnight');
  });
});

describe('SET-OVEN', () => {
  const step = (id: string, action: 'increment' | 'decrement') =>
    fireEvent(screen.getByTestId(id), 'accessibilityAction', {
      nativeEvent: { actionName: action },
    });

  it('writes the capacity once, after the last tap, and keeps the example live', async () => {
    const db = await open(<OvenScreen />);
    const update = jest.spyOn(db.repos.settings, 'update');
    expect(screen.getByTestId('oven-example')).toHaveTextContent(
      'With 2 loaves: 1 loaf, then 1 loaf right after.',
    );
    await step('oven-capacity-stepper', 'increment');
    await step('oven-capacity-stepper', 'increment');
    expect(screen.getByTestId('oven-example')).toHaveTextContent('Up to 3 loaves bake together.');
    await waitFor(async () => expect((await savedSettings(db)).ovenCapacity).toBe(3));
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('the gap moves in 5 minute steps and reads "No gap" at 0', async () => {
    const db = await open(<OvenScreen />);
    expect(screen.getByTestId('oven-gap-stepper').props.accessibilityValue.text).toBe('No gap');
    await step('oven-gap-stepper', 'increment');
    await step('oven-gap-stepper', 'increment');
    expect(screen.getByTestId('oven-gap-stepper').props.accessibilityValue.text).toBe('10 minutes');
    expect(screen.getByTestId('oven-example')).toHaveTextContent(
      'With 2 loaves: 1 loaf, then 1 loaf 10 min later.',
    );
    await waitFor(async () => expect((await savedSettings(db)).reheatGapMin).toBe(10));
  });

  it('a failed write shows the saved value again and offers Retry', async () => {
    const db = await open(<OvenScreen />, { ovenCapacity: 2 });
    jest.spyOn(db.repos.settings, 'update').mockRejectedValueOnce(new Error('disk'));
    await step('oven-capacity-stepper', 'increment');
    await waitFor(() => expect(snackbar()?.actionLabel).toBe('Retry'));
    await waitFor(() =>
      expect(screen.getByTestId('oven-capacity-stepper').props.accessibilityValue.now).toBe(2),
    );
  });

  it('writes a pending change when the screen closes', async () => {
    const db = await open(<OvenScreen />);
    await step('oven-capacity-stepper', 'increment');
    await act(async () => screen.unmount());
    await waitFor(async () => expect((await savedSettings(db)).ovenCapacity).toBe(2));
  });
});

describe('SET-COST', () => {
  const type = async (text: string) => {
    const field = screen.getByTestId('markup-field');
    await fireEvent.changeText(field, text);
    await fireEvent(field, 'blur');
  };

  it('shows the saved markup, the rounding list and the read-only currency', async () => {
    await open(<PricingScreen />);
    expect(screen.getByTestId('markup-field').props.value).toBe('200');
    expect(screen.getByTestId('markup-field').props.accessibilityLabel).toBe('Markup, percent');
    expect(screen.getByLabelText('Round the suggested price up to')).toBeTruthy();
    for (const label of ['No rounding', '$0.05', '$0.10', '$0.25', '$0.50', '$1.00']) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.getByTestId('pricing-currency').props.accessibilityLabel).toContain(
      'Currency, US Dollar',
    );
  });

  it('uses the generic example until a recipe has a complete cost, and follows the draft markup', async () => {
    await open(<PricingScreen />);
    expect(screen.getByText('A loaf that costs $1.00 would sell for $3.00.')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('markup-field'), '100');
    expect(screen.getByText('A loaf that costs $1.00 would sell for $2.00.')).toBeTruthy();
  });

  it('uses the first favorite recipe: the PRD loaf costs $1.39 and sells for $4.17', async () => {
    const db = await settingsDb();
    await renderScreen(<PricingScreen />, {
      db,
      prepare: async ({ repos }) => {
        await seedDatabase(repos);
        await repos.recipes.update(COUNTRY, { recipe: { favorite: true } });
      },
    });
    expect(
      await screen.findByText('Country loaf costs $1.39 a loaf. Suggested price: $4.17.'),
    ).toBeTruthy();
  });

  it('without a favorite it uses the most recently updated recipe', async () => {
    const db = await settingsDb();
    await renderScreen(<PricingScreen />, { db, seed: true });
    expect(await screen.findByText(/^Cheddar jalapeño loaf costs \$3\.59 a loaf/)).toBeTruthy();
  });

  it('writes a valid markup on blur', async () => {
    const db = await open(<PricingScreen />);
    await type('150.5');
    await waitFor(async () => expect((await savedSettings(db)).markupBps).toBe(15050));
    expect(screen.queryByText(/Use at most/)).toBeNull();
  });

  it.each([
    ['', 'Enter a markup, or 0 for none.'],
    ['abc', 'Enter a number like 200.'],
    ['-5', "Markup can't be negative."],
    ['10001', 'Use 10,000% or less.'],
    ['12.55', 'Use at most 1 decimal place.'],
  ])('rejects "%s" with its message and does not write it', async (text, message) => {
    const db = await open(<PricingScreen />);
    await type(text);
    expect(await screen.findAllByText(message)).toBeTruthy();
    expect((await savedSettings(db)).markupBps).toBe(20000);
  });

  it('accepts 0 for no markup and 10,000 as the maximum', async () => {
    const db = await open(<PricingScreen />);
    await type('0');
    await waitFor(async () => expect((await savedSettings(db)).markupBps).toBe(0));
    await type('10000');
    await waitFor(async () => expect((await savedSettings(db)).markupBps).toBe(1_000_000));
  });

  it('writes the rounding step when a radio is tapped', async () => {
    const db = await open(<PricingScreen />);
    await fireEvent.press(screen.getByTestId('rounding-25'));
    await waitFor(async () => expect((await savedSettings(db)).sellRoundingCents).toBe(25));
    expect(screen.getByTestId('rounding-25').props.accessibilityState.checked).toBe(true);
    expect(screen.getByText('A loaf that costs $1.00 would sell for $3.00.')).toBeTruthy();
  });

  it('offers whole currency units for a currency with no decimals', async () => {
    const db = await settingsDb({ currencyOverride: 'JPY' });
    await renderScreen(<PricingScreen />, { db });
    expect(screen.getByTestId('rounding-500')).toBeTruthy();
    expect(screen.queryByTestId('rounding-25')).toBeNull();
  });

  it('a failed markup write shows the saved value again', async () => {
    const db = await open(<PricingScreen />);
    jest.spyOn(db.repos.settings, 'update').mockRejectedValueOnce(new Error('disk'));
    await type('250');
    await waitFor(() => expect(snackbar()?.actionLabel).toBe('Retry'));
    await waitFor(() => expect(screen.getByTestId('markup-field').props.value).toBe('200'));
  });
});

describe('SET-REMINDERS', () => {
  const granted = () =>
    usePermissions.getState().set({ notifications: 'granted', exactAlarm: 'notApplicable' });

  it('asks the OS for the permission state when it opens', async () => {
    await open(<RemindersScreen />);
    expect(service.refreshPermissions).toHaveBeenCalled();
  });

  it.each([
    ['granted', 'Reminders are on', null],
    ['denied', 'Reminders are off', 'Open settings'],
    ['undetermined', "Reminders aren't set up yet", 'Turn on reminders'],
  ] as const)('the status card for %s', async (notifications, title, action) => {
    await open(<RemindersScreen />);
    await act(async () =>
      usePermissions.getState().set({ notifications, exactAlarm: 'notApplicable' }),
    );
    expect(screen.getByText(title)).toBeTruthy();
    if (action) expect(screen.getByRole('button', { name: action })).toBeTruthy();
    else expect(screen.queryByTestId('rem-status-action')).toBeNull();
  });

  it('shows nothing about the state until the first permission read', async () => {
    await open(<RemindersScreen />);
    expect(screen.queryByTestId('rem-status')).toBeNull();
  });

  it('on iOS it explains Time Sensitive and has no Delivery section', async () => {
    await open(<RemindersScreen />);
    expect(screen.getByTestId('rem-ios-focus')).toBeTruthy();
    expect(screen.queryByTestId('rem-delivery')).toBeNull();
  });

  it('heads-up is a radio group that saves on tap, with Off as 0', async () => {
    const db = await open(<RemindersScreen />);
    expect(screen.getByLabelText('Heads-up before each step')).toBeTruthy();
    expect(screen.getByTestId('headsup-10').props.accessibilityState.checked).toBe(true);
    await fireEvent.press(screen.getByTestId('headsup-30'));
    await waitFor(async () => expect((await savedSettings(db)).headsUpMin).toBe(30));
    await fireEvent.press(screen.getByTestId('headsup-0'));
    await waitFor(async () => expect((await savedSettings(db)).headsUpMin).toBe(0));
    expect(screen.getByText('Applies to bakes you plan from now on.')).toBeTruthy();
  });

  it('the test reminder is disabled until reminders are on, then schedules one', async () => {
    await open(<RemindersScreen />);
    expect(screen.getByTestId('rem-test').props.accessibilityState.disabled).toBe(true);
    await act(async () => granted());
    await fireEvent.press(screen.getByTestId('rem-test'));
    await waitFor(() => expect(service.scheduleTestReminder).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(snackbar()?.message).toMatch(/^Test reminder in 10 seconds/));
  });

  it('says so when the test reminder could not be scheduled', async () => {
    service.scheduleTestReminder.mockResolvedValueOnce(false);
    await open(<RemindersScreen />);
    await act(async () => granted());
    await fireEvent.press(screen.getByTestId('rem-test'));
    await waitFor(() =>
      expect(snackbar()?.message).toBe("Couldn't schedule the test reminder. Try again."),
    );
  });

  it('returning from system settings with the permission granted announces it and rebuilds', async () => {
    await open(<RemindersScreen />);
    await act(async () => usePermissions.getState().set({ notifications: 'denied' }));
    await act(async () => granted());
    expect(snackbar()?.message).toBe('Reminders on.');
    expect(service.reconcile).toHaveBeenCalledWith({ mode: 'rebuild' });
    expect(screen.getByText('Reminders are on')).toBeTruthy();
  });

  it('keeps the Android alarm card for exact-alarm denial', async () => {
    await open(<RemindersScreen />);
    await act(async () =>
      usePermissions.getState().set({ notifications: 'granted', exactAlarm: 'denied' }),
    );
    expect(screen.getByText('Reminders may be late')).toBeTruthy();
    expect(
      within(screen.getByTestId('rem-status')).getByText('Allow on-time reminders'),
    ).toBeTruthy();
  });
});
