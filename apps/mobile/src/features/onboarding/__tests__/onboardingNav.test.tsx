/** DR3-02: leaving onboarding never stacks a second Bakes, and Back on step 1 leaves the app. */
import { configure, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { BackHandler } from 'react-native';
import { routerSpies } from '../../../__tests__/helpers/mockRouter';
import { clearClients, renderScreen } from '../../../__tests__/helpers/renderScreen';
import { leaveTo } from '../../../lib/nav';
import { settingsDb } from '../../settings/__tests__/support';
import { QuietScreen } from '../components/QuietScreen';
import { OnboardOvenScreen } from '../components/OvenScreen';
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

afterEach(() => {
  clearClients();
  routerSpies.reset();
  jest.restoreAllMocks();
});

const order = () =>
  [routerSpies.dismissAll, routerSpies.dismissTo].map((f) => f.mock.invocationCallOrder[0]);

describe('leaving onboarding', () => {
  it('Skip pops to the first screen, then to the tabs, and never uses replace', async () => {
    await renderScreen(<WelcomeScreen />, { db: await settingsDb() });
    await fireEvent.press(screen.getByTestId('onboard-skip'));
    await waitFor(() => expect(routerSpies.dismissTo).toHaveBeenCalledWith('/(tabs)/bakes'));
    expect(routerSpies.dismissAll).toHaveBeenCalledTimes(1);
    const [all, to] = order();
    expect(all).toBeLessThan(to!);
    expect(routerSpies.replace).not.toHaveBeenCalled();
  });

  it('Finish setup leaves the same way', async () => {
    await renderScreen(<OnboardOvenScreen />, { db: await settingsDb() });
    await fireEvent.press(screen.getByTestId('onboard-continue'));
    await waitFor(() => expect(routerSpies.dismissTo).toHaveBeenCalledWith('/(tabs)/bakes'));
    expect(routerSpies.replace).not.toHaveBeenCalled();
  });

  it('leaveTo skips dismissAll when there is nothing to dismiss', () => {
    const router = { canDismiss: () => false, dismissAll: jest.fn(), dismissTo: jest.fn() };
    leaveTo(router, '/bakes' as never);
    expect(router.dismissAll).not.toHaveBeenCalled();
    expect(router.dismissTo).toHaveBeenCalledWith('/bakes');
  });

  it('a step that is revealed after onboarding was finished leaves again instead of showing setup', async () => {
    const db = await settingsDb({ onboardingCompletedAt: '2026-11-28T12:00:00.000Z' });
    await renderScreen(<QuietScreen />, { db });
    await waitFor(() => expect(routerSpies.dismissTo).toHaveBeenCalledWith('/(tabs)/bakes'));
  });

  it('an unfinished onboarding does not leave when a step opens', async () => {
    await renderScreen(<QuietScreen />, { db: await settingsDb() });
    expect(routerSpies.dismissTo).not.toHaveBeenCalled();
  });
});

describe('Back on step 1', () => {
  const handler = () => {
    const add = jest.spyOn(BackHandler, 'addEventListener');
    return add;
  };

  it('exits the app, so onboarding shows again next launch', async () => {
    const add = handler();
    const exit = jest.spyOn(BackHandler, 'exitApp').mockImplementation(() => undefined);
    await renderScreen(<WelcomeScreen />, { db: await settingsDb() });
    const press = add.mock.calls.find(
      ([event]) => event === 'hardwareBackPress',
    )![1] as () => boolean;
    expect(press()).toBe(true);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(routerSpies.back).not.toHaveBeenCalled();
    expect(routerSpies.dismissTo).not.toHaveBeenCalled();
  });

  it('steps 2 and 3 leave Back to the stack (they go to the previous step)', async () => {
    const add = handler();
    await renderScreen(<QuietScreen />, { db: await settingsDb() });
    expect(add.mock.calls.some(([event]) => event === 'hardwareBackPress')).toBe(false);
  });
});
