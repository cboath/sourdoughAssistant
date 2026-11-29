/** SET-REMINDERS on Android (Delivery section), the battery seam, and that every new route loads. */
import { act, configure, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Linking, Platform } from 'react-native';
import * as settingsIndex from '../../../../app/(tabs)/settings/index';
import * as units from '../../../../app/(tabs)/settings/units';
import * as quiet from '../../../../app/(tabs)/settings/quiet-hours';
import * as oven from '../../../../app/(tabs)/settings/oven';
import * as cost from '../../../../app/(tabs)/settings/cost';
import * as reminders from '../../../../app/(tabs)/settings/reminders';
import * as about from '../../../../app/(tabs)/settings/about';
import * as obLayout from '../../../../app/onboarding/_layout';
import * as obIndex from '../../../../app/onboarding/index';
import * as obQuiet from '../../../../app/onboarding/quiet-hours';
import * as obOven from '../../../../app/onboarding/oven';
import * as rootIndex from '../../../../app/index';
import { routerSpies } from '../../../__tests__/helpers/mockRouter';
import { clearClients, renderScreen } from '../../../__tests__/helpers/renderScreen';
import { setNotificationService } from '../../notifications/instance';
import {
  getBatteryOptimizationStatus,
  manufacturerGroup,
  openBatteryOptimizationSettings,
  setBatteryOptimizationModule,
} from '../../notifications/batteryOptimization';
import type { NotificationService } from '../../notifications/service';
import { usePermissions } from '../../notifications/store';
import { RemindersScreen } from '../components/RemindersScreen';
import { settingsDb } from './support';

configure({ asyncUtilTimeout: 5000 });
jest.setTimeout(30_000);

jest.mock(
  'expo-router',
  () => jest.requireActual('../../../__tests__/helpers/mockRouter').mockExpoRouter,
);
jest.mock('expo-notifications', () =>
  jest
    .requireActual('../../notifications/__tests__/expoNotificationsMock')
    .createExpoNotificationsMock(),
);
jest.mock('expo-crypto', () => ({
  randomUUID: () => jest.requireActual('node:crypto').randomUUID(),
}));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('@shopify/flash-list', () =>
  jest.requireActual('../../../__tests__/helpers/flashListMock'),
);

const service = {
  refreshPermissions: jest.fn(async () => undefined),
  scheduleTestReminder: jest.fn(async () => true),
  reconcile: jest.fn(async () => null),
} as unknown as jest.Mocked<NotificationService>;

beforeEach(() => {
  usePermissions.getState().reset();
  setNotificationService(service);
});
afterEach(() => {
  clearClients();
  routerSpies.reset();
  setNotificationService(null);
  setBatteryOptimizationModule(null);
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

describe('manufacturerGroup', () => {
  it.each([
    ['samsung', 'samsung'],
    ['Xiaomi', 'xiaomi'],
    ['Redmi', 'xiaomi'],
    ['POCO', 'xiaomi'],
    ['OnePlus', 'oneplus'],
    ['OPPO', 'oneplus'],
    ['realme', 'oneplus'],
    ['HUAWEI', 'huawei'],
    ['HONOR', 'huawei'],
    ['Google', 'google'],
    ['Motorola', 'other'],
    [undefined, 'other'],
  ] as const)('%s is %s', (raw, group) => {
    expect(manufacturerGroup(raw)).toBe(group);
  });
});

describe('battery optimization seam', () => {
  it('is unknown until a native module is provided, then reports restricted or unrestricted', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    expect(await getBatteryOptimizationStatus()).toBe('unknown');
    setBatteryOptimizationModule({ isIgnoringBatteryOptimizations: async () => true });
    expect(await getBatteryOptimizationStatus()).toBe('unrestricted');
    setBatteryOptimizationModule({ isIgnoringBatteryOptimizations: async () => false });
    expect(await getBatteryOptimizationStatus()).toBe('restricted');
    setBatteryOptimizationModule({
      isIgnoringBatteryOptimizations: async () => {
        throw new Error('no');
      },
    });
    expect(await getBatteryOptimizationStatus()).toBe('unknown');
  });

  it('opens the system page with an intent, and falls back to app settings', async () => {
    const sendIntent = jest.spyOn(Linking, 'sendIntent').mockResolvedValueOnce(undefined);
    await openBatteryOptimizationSettings();
    expect(sendIntent).toHaveBeenCalledWith(
      'android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS',
    );
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    sendIntent.mockRejectedValueOnce(new Error('no activity'));
    await openBatteryOptimizationSettings();
    expect(openSettings).toHaveBeenCalled();
  });
});

describe('SET-REMINDERS on Android', () => {
  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'android');
    jest
      .spyOn(Platform, 'constants', 'get')
      .mockReturnValue({ ...Platform.constants, Manufacturer: 'samsung' } as never);
  });

  it('shows the Delivery section with alarms and battery rows, and no Focus footnote', async () => {
    await renderScreen(<RemindersScreen />, { db: await settingsDb() });
    await act(async () =>
      usePermissions.getState().set({ notifications: 'granted', exactAlarm: 'denied' }),
    );
    expect(screen.getByTestId('rem-delivery')).toBeTruthy();
    expect(screen.queryByTestId('rem-ios-focus')).toBeNull();
    expect(screen.getByTestId('rem-alarms').props.accessibilityLabel).toBe(
      'Alarms and reminders, Not allowed',
    );
    expect(screen.getByText('Reminders may be late')).toBeTruthy();
  });

  it('expands the tips for the phone brand in place', async () => {
    await renderScreen(<RemindersScreen />, { db: await settingsDb() });
    expect(screen.queryByTestId('rem-tips')).toBeNull();
    const toggle = screen.getByTestId('rem-tips-toggle');
    expect(toggle.props.accessibilityLabel).toBe('Tips for Samsung phones');
    await fireEvent.press(toggle);
    expect(screen.getByTestId('rem-tips')).toHaveTextContent(/Sleeping apps/);
  });

  it('the battery row opens the system page', async () => {
    const sendIntent = jest.spyOn(Linking, 'sendIntent').mockResolvedValue(undefined);
    await renderScreen(<RemindersScreen />, { db: await settingsDb() });
    await fireEvent.press(screen.getByTestId('rem-battery'));
    await waitFor(() => expect(sendIntent).toHaveBeenCalled());
  });
});

describe('route modules', () => {
  // A route file that fails to import (or has no default export) crashes the app at startup.
  it.each([
    ['settings index', settingsIndex],
    ['units', units],
    ['quiet-hours', quiet],
    ['oven', oven],
    ['cost', cost],
    ['reminders', reminders],
    ['about', about],
    ['onboarding layout', obLayout],
    ['onboarding index', obIndex],
    ['onboarding quiet-hours', obQuiet],
    ['onboarding oven', obOven],
    ['root index', rootIndex],
  ] as const)('%s has a default export', (_name, route) => {
    expect(typeof route.default).toBe('function');
  });
});
