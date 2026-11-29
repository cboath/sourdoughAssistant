/** DR3-10 (a failed Continue on step 2 buzzes, speaks and moves focus) and QA06-RN10-02 (busy). */
import { configure, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { routerSpies } from '../../../__tests__/helpers/mockRouter';
import { clearClients, renderScreen } from '../../../__tests__/helpers/renderScreen';
import { settingsDb } from '../../settings/__tests__/support';
import { QuietScreen } from '../components/QuietScreen';
import { WelcomeScreen } from '../components/WelcomeScreen';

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
jest.mock('expo-haptics', () => ({
  selectionAsync: jest.fn(),
  notificationAsync: jest.fn(),
  impactAsync: jest.fn(),
  NotificationFeedbackType: { Success: 'success', Warning: 'warning' },
  ImpactFeedbackStyle: { Light: 'light' },
}));

afterEach(() => {
  clearClients();
  routerSpies.reset();
  jest.restoreAllMocks();
});

it('Continue with From equal to To buzzes, announces the reason and does not advance', async () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  await renderScreen(<QuietScreen />, {
    db: await settingsDb({ quietStartMin: 360, quietEndMin: 360 }),
  });
  await fireEvent.press(screen.getByTestId('onboard-continue'));
  expect(announce).toHaveBeenCalledWith("Start and end can't be the same time.");
  const haptics = jest.requireMock('expo-haptics') as { notificationAsync: jest.Mock };
  expect(haptics.notificationAsync).toHaveBeenCalledWith('warning');
  expect(routerSpies.push).not.toHaveBeenCalled();
});

it('the Continue button shows busy while the step is being written', async () => {
  const db = await settingsDb();
  const real = db.repos.settings.update.bind(db.repos.settings);
  jest.spyOn(db.repos.settings, 'update').mockImplementation(async (patch) => {
    await new Promise((resolve) => setTimeout(resolve, 200));
    return real(patch);
  });
  await renderScreen(<WelcomeScreen />, { db });
  await fireEvent.press(screen.getByTestId('onboard-continue'));
  await waitFor(() =>
    expect(screen.getByTestId('onboard-continue').props.accessibilityState.busy).toBe(true),
  );
  await waitFor(() => expect(routerSpies.push).toHaveBeenCalledTimes(1));
});
