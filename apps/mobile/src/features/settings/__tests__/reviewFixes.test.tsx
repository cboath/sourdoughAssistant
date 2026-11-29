/** DR-03 and SEC-RN10 fix loop: spoken text, announcements, dividers and the small guards. */
import { act, configure, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';
import { routerSpies } from '../../../__tests__/helpers/mockRouter';
import { clearClients, renderScreen } from '../../../__tests__/helpers/renderScreen';
import { setDeviceUses24Hour } from '../../../lib/hourCycle';
import { logger } from '../../../lib/logger';
import { useSnackbarStore } from '../../../state/snackbar';
import { Card, ListRow, Stepper } from '../../../ui/components';
import { RouteErrorBoundary } from '../../../ui/components/RouteErrorBoundary';
import { renderWithTheme } from '../../../ui/testing';
import { formatFileDate } from '../../backup/format';
import { createFakeEnv, envHolder } from '../../backup/__tests__/support';
import { setNotificationService } from '../../notifications/instance';
import type { NotificationService } from '../../notifications/service';
import { usePermissions } from '../../notifications/store';
import { AboutScreen } from '../components/AboutScreen';
import { OvenScreen } from '../components/OvenScreen';
import { PricingScreen } from '../components/PricingScreen';
import { RemindersScreen } from '../components/RemindersScreen';
import { SettingsScreen } from '../components/SettingsScreen';
import { ovenSpoken } from '../format';
import { settingsDb } from './support';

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
  logger.clear();
});
afterEach(() => {
  clearClients();
  routerSpies.reset();
  setNotificationService(null);
  setDeviceUses24Hour(null);
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

describe('SET-COST announcements (DR3-05, DR3-11)', () => {
  it('says the example once, after typing settles, and never on the first keystroke', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await renderScreen(<PricingScreen />, { db: await settingsDb() });
    const field = screen.getByTestId('markup-field');
    await fireEvent.changeText(field, '2');
    await fireEvent.changeText(field, '25');
    await fireEvent.changeText(field, '250');
    expect(announce).not.toHaveBeenCalled();
    await waitFor(() => expect(announce).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(announce).toHaveBeenCalledWith('A loaf that costs $1.00 would sell for $3.50.');
  });

  it('Done with a bad value buzzes-and-speaks the error; leaving the field says nothing', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await renderScreen(<PricingScreen />, { db: await settingsDb() });
    const field = screen.getByTestId('markup-field');
    await fireEvent.changeText(field, '');
    await fireEvent(field, 'blur');
    expect(await screen.findAllByText('Enter a markup, or 0 for none.')).toBeTruthy();
    expect(announce).not.toHaveBeenCalledWith(expect.stringContaining('Enter a markup'));
    await fireEvent(field, 'submitEditing');
    expect(announce).toHaveBeenCalledWith('error: Enter a markup, or 0 for none.');
  });

  it('reads the currency by name, not as letters and a symbol', async () => {
    await renderScreen(<PricingScreen />, { db: await settingsDb() });
    const row = screen.getByTestId('pricing-currency');
    expect(row.props.accessibilityLabel).toBe("Currency, US Dollar. From your phone's region.");
    expect(row.props.accessibilityLabel).not.toMatch(/\$|USD/);
  });

  it('the rounding rows have dividers except the last one', async () => {
    await renderScreen(<PricingScreen />, { db: await settingsDb() });
    expect(screen.getByTestId('rounding-0-divider')).toBeTruthy();
    expect(screen.queryByTestId('rounding-100-divider')).toBeNull();
  });
});

describe('spoken values (DR3-12)', () => {
  it('the Oven row, the gap stepper and the example read durations in words', async () => {
    const db = await settingsDb({ ovenCapacity: 2, reheatGapMin: 10 });
    await renderScreen(<SettingsScreen />, { db });
    expect(screen.getByTestId('settings-oven').props.accessibilityLabel).toBe(
      'Oven, 2 loaves at a time, 10 minutes between loads',
    );
    expect(ovenSpoken({ ovenCapacity: 1, reheatGapMin: 0 }, 'en-US')).toBe('1 loaf at a time');
  });

  it('the gap stepper says "10 minutes" and the example label says it in words', async () => {
    await renderScreen(<OvenScreen />, { db: await settingsDb({ reheatGapMin: 10 }) });
    expect(screen.getByTestId('oven-gap-stepper').props.accessibilityValue.text).toBe('10 minutes');
    expect(screen.getByTestId('oven-example').props.accessibilityLabel).toBe(
      'With 2 loaves: 1 loaf, then 1 loaf 10 minutes later.',
    );
    expect(screen.getByTestId('oven-example')).toHaveTextContent(/10 min later/);
  });

  it('Stepper takes a separate spoken value', async () => {
    await renderWithTheme(
      <Stepper
        label="Gap"
        value={10}
        min={0}
        max={20}
        formatValue={(n) => `${n} min`}
        spokenValue={(n) => `${n} minutes`}
        onChange={() => undefined}
      />,
    );
    expect(screen.getByRole('adjustable', { name: 'Gap' }).props.accessibilityValue.text).toBe(
      '10 minutes',
    );
  });
});

describe('SETTINGS rows (DR3-14, DR3-26, DR3-30)', () => {
  it('has hairline dividers on every row but the last of a section', async () => {
    await renderScreen(<SettingsScreen />, { db: await settingsDb() });
    for (const id of ['settings-units', 'settings-quiet', 'settings-reminders']) {
      expect(screen.getByTestId(`${id}-divider`)).toBeTruthy();
    }
    for (const id of [
      'settings-oven',
      'settings-keep-awake',
      'settings-pricing',
      'settings-about',
    ]) {
      expect(screen.queryByTestId(`${id}-divider`)).toBeNull();
    }
    expect(await screen.findByTestId('settings-backup-divider')).toBeTruthy();
    expect(screen.queryByTestId('settings-export-recipe-divider')).toBeNull();
  });

  it('on but late shows "On" with the tag, and reads from a spoken string, not lowercased parts', async () => {
    await renderScreen(<SettingsScreen />, { db: await settingsDb() });
    await act(async () =>
      usePermissions.getState().set({ notifications: 'granted', exactAlarm: 'denied' }),
    );
    expect(screen.getByText('On')).toBeTruthy();
    expect(screen.getByText('May be late')).toBeTruthy();
    expect(screen.getByTestId('settings-reminders').props.accessibilityLabel).toBe(
      'Reminders, On, may be late',
    );
  });
});

describe('ListRow and Card (DR3-09, DR3-14, DR3-15)', () => {
  it('a disclosure row exposes its expanded state', async () => {
    await renderWithTheme(
      <>
        <ListRow title="Open" expanded onPress={() => undefined} testID="open" />
        <ListRow title="Shut" expanded={false} onPress={() => undefined} testID="shut" />
        <ListRow title="Plain" onPress={() => undefined} testID="plain" />
      </>,
    );
    expect(screen.getByTestId('open').props.accessibilityState.expanded).toBe(true);
    expect(screen.getByTestId('shut').props.accessibilityState.expanded).toBe(false);
    expect(screen.getByTestId('plain').props.accessibilityState.expanded).toBeUndefined();
  });

  it('draws a divider only when asked', async () => {
    await renderWithTheme(
      <>
        <ListRow title="A" divider="inset" testID="a" />
        <ListRow title="B" divider="full" testID="b" />
        <ListRow title="C" testID="c" />
      </>,
    );
    expect(screen.getByTestId('a-divider')).toBeTruthy();
    expect(screen.getByTestId('b-divider')).toBeTruthy();
    expect(screen.queryByTestId('c-divider')).toBeNull();
  });

  it('a sunken card is flat: no shadow, the sunken surface', async () => {
    await renderWithTheme(
      <>
        <Card variant="sunken" testID="sunken">
          <ListRow title="x" />
        </Card>
        <Card testID="raised">
          <ListRow title="x" />
        </Card>
      </>,
    );
    const flat = (id: string) => screen.getByTestId(id).props.style;
    const sunken = [flat('sunken')].flat(3).reduce((a, b) => ({ ...a, ...b }), {});
    const raised = [flat('raised')].flat(3).reduce((a, b) => ({ ...a, ...b }), {});
    expect(sunken.shadowOpacity).toBeUndefined();
    expect(sunken.backgroundColor).not.toBe(raised.backgroundColor);
    expect(raised.shadowOpacity ?? raised.elevation).toBeDefined();
  });
});

describe('SET-ABOUT (DR3-24, DR3-27)', () => {
  it('while the policy URL is TBD the row has no browser icon and no "Opens in your browser" hint', async () => {
    await renderScreen(<AboutScreen />, { db: await settingsDb() });
    const row = screen.getByTestId('about-policy');
    expect(row.props.accessibilityHint).toBeUndefined();
    expect(screen.getByTestId('about-policy-divider')).toBeTruthy();
  });
});

describe('SET-REMINDERS (DR3-19, DR3-29, SEC-RN10-05)', () => {
  it('Android shows no alarm value until the first read, and names the brand properly', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    jest
      .spyOn(Platform, 'constants', 'get')
      .mockReturnValue({ ...Platform.constants, Manufacturer: 'HUAWEI' } as never);
    await renderScreen(<RemindersScreen />, { db: await settingsDb() });
    expect(screen.getByTestId('rem-alarms').props.accessibilityLabel).toBe('Alarms and reminders');
    expect(screen.getByTestId('rem-tips-toggle').props.accessibilityLabel).toBe(
      'Tips for Huawei phones',
    );
    await act(async () =>
      usePermissions.getState().set({ notifications: 'granted', exactAlarm: 'granted' }),
    );
    expect(screen.getByTestId('rem-alarms').props.accessibilityLabel).toBe(
      'Alarms and reminders, Allowed',
    );
  });

  it('the brand tips toggle exposes expanded', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await renderScreen(<RemindersScreen />, { db: await settingsDb() });
    expect(screen.getByTestId('rem-tips-toggle').props.accessibilityState.expanded).toBe(false);
    await fireEvent.press(screen.getByTestId('rem-tips-toggle'));
    expect(screen.getByTestId('rem-tips-toggle').props.accessibilityState.expanded).toBe(true);
  });

  it('turning reminders on says it once through the snackbar, not again through the card title', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await renderScreen(<RemindersScreen />, { db: await settingsDb() });
    await act(async () => usePermissions.getState().set({ notifications: 'denied' }));
    announce.mockClear();
    await act(async () =>
      usePermissions.getState().set({ notifications: 'granted', exactAlarm: 'notApplicable' }),
    );
    expect(useSnackbarStore.getState().current?.message).toBe('Reminders on.');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 700));
    });
    expect(announce).not.toHaveBeenCalledWith('Reminders are on');
  });

  it('two quick taps on Send a test reminder schedule one', async () => {
    let finish: (value: boolean) => void = () => undefined;
    service.scheduleTestReminder.mockImplementationOnce(
      () => new Promise<boolean>((resolve) => (finish = resolve)),
    );
    await renderScreen(<RemindersScreen />, { db: await settingsDb() });
    await act(async () =>
      usePermissions.getState().set({ notifications: 'granted', exactAlarm: 'notApplicable' }),
    );
    const button = screen.getByTestId('rem-test');
    // Both presses run before React re-renders: only a ref can stop the second.
    await act(async () => {
      button.props.onClick?.();
      await fireEvent.press(button);
      await fireEvent.press(button);
    });
    expect(service.scheduleTestReminder).toHaveBeenCalledTimes(1);
    await act(async () => finish(true));
    expect(service.scheduleTestReminder).toHaveBeenCalledTimes(1);
  });
});

describe('route error boundary (SEC-RN10-03)', () => {
  it('logs the error once, however many times it re-renders', async () => {
    const retry = jest.fn(async () => undefined);
    await renderScreen(<RouteErrorBoundary error={new Error('boom')} retry={retry} />, {
      db: await settingsDb(),
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Share diagnostics' }));
    await screen.findByTestId('diag-share');
    expect(logger.entries().filter((e) => e.event === 'route.error_boundary')).toHaveLength(1);
  });
});

describe('file dates follow the 12/24 hour setting (DR3-18)', () => {
  it('shows 6:04 PM or 18:04 as the phone is set', () => {
    const iso = '2026-11-20T18:04:00';
    setDeviceUses24Hour(false);
    expect(formatFileDate(iso, 'en-US')).toMatch(/6:04\s?PM/);
    setDeviceUses24Hour(true);
    expect(formatFileDate(iso, 'en-US')).toMatch(/18:04/);
  });
});
