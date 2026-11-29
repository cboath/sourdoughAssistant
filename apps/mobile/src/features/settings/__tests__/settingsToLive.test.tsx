/**
 * QA-06 (RN-10): the live bake reads Settings as they are now. Quiet hours re-evaluate the tags on
 * an existing bake (DS-04 section 5.2, "applies to all bakes, including ones already planned"),
 * and "Keep screen on" is one value shared by Settings and the live view (section 15.1, 5).
 */
import { act, configure, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import { routerSpies } from '../../../__tests__/helpers/mockRouter';
import { clearClients, renderScreen } from '../../../__tests__/helpers/renderScreen';
import type { TestDb } from '../../../db/test-utils';
import type { SettingsPatch } from '../../../db/types';
import { clock } from '../../../lib/clock';
import { useSettings } from '../../../state/settings';
import { useSnackbarStore } from '../../../state/snackbar';
import { LiveBakeScreen } from '../../live/components/LiveBakeScreen';
import { useLiveUi } from '../../live/store';
import { NOW, ZONE, makeBake, seededDb } from '../../live/__tests__/helpers';

configure({ asyncUtilTimeout: 5000 });
jest.setTimeout(30_000);

jest.mock(
  'expo-router',
  () => jest.requireActual('../../../__tests__/helpers/mockRouter').mockExpoRouter,
);
jest.mock('@shopify/flash-list', () =>
  jest.requireActual('../../../__tests__/helpers/flashListMock'),
);
jest.mock('../../notifications/components/ReminderBanners', () => ({
  ReminderBanners: () => null,
}));
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn().mockResolvedValue(undefined),
  deactivateKeepAwake: jest.fn().mockResolvedValue(undefined),
}));

const keepAwake = jest.requireMock('expo-keep-awake') as {
  activateKeepAwakeAsync: jest.Mock;
  deactivateKeepAwake: jest.Mock;
};
const originalNow = clock.now;
const originalZone = clock.zone;

beforeEach(() => {
  clock.zone = () => ZONE;
  clock.now = () => NOW;
  keepAwake.activateKeepAwakeAsync.mockClear();
  keepAwake.deactivateKeepAwake.mockClear();
  jest
    .spyOn(ReactNative, 'useWindowDimensions')
    .mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 1 });
});
afterEach(() => {
  clock.now = originalNow;
  clock.zone = originalZone;
  clearClients();
  routerSpies.reset();
  useSnackbarStore.setState({ current: null, clearances: {} });
  useLiveUi.getState().reset();
  jest.restoreAllMocks();
});

async function arrange(patch: SettingsPatch = {}) {
  const db: TestDb = await seededDb();
  useSettings.getState().reset();
  await useSettings
    .getState()
    .hydrate(db.repos.settings, { unitSystem: 'metric', temperatureUnit: 'C' });
  if (Object.keys(patch).length > 0) await useSettings.getState().update(patch);
  const bake = await makeBake(db);
  await renderScreen(<LiveBakeScreen id={bake.bake.id} />, { db });
  return db;
}

const quietTags = () => screen.queryAllByText('Quiet hours');

describe('quiet hours on a bake that already exists', () => {
  it('the moon tag follows the saved window: on, moved away, and off', async () => {
    await arrange();
    await fireEvent.press(await screen.findByText('Show all steps'));
    await waitFor(() => expect(quietTags().length).toBeGreaterThan(0));
    // 10 PM to 6 AM holds the 3:05 AM feeding. Moving the window to 4 to 5 AM frees it (no other step starts in 10 PM to 6 AM).
    await act(async () => {
      await useSettings.getState().update({ quietStartMin: 4 * 60, quietEndMin: 5 * 60 });
    });
    await waitFor(() => expect(quietTags()).toHaveLength(0));
    await act(async () => {
      await useSettings.getState().update({ quietStartMin: 22 * 60, quietEndMin: 6 * 60 });
    });
    await waitFor(() => expect(quietTags().length).toBeGreaterThan(0));
    await act(async () => {
      await useSettings.getState().update({ quietHoursEnabled: false });
    });
    await waitFor(() => expect(quietTags()).toHaveLength(0));
  });
});

describe('Keep screen on is one setting', () => {
  it('on in Settings: the live view holds the screen awake', async () => {
    await arrange({ keepAwakeDefault: true });
    await waitFor(() => expect(keepAwake.activateKeepAwakeAsync).toHaveBeenCalled());
  });

  it('off in Settings: the live view does not', async () => {
    await arrange({ keepAwakeDefault: false });
    await screen.findByText('Show all steps');
    await act(async () => undefined);
    expect(keepAwake.activateKeepAwakeAsync).not.toHaveBeenCalled();
  });
});
