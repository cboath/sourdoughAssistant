/** QA-06 gap tests for the screens: currency banner and store, cancelled picker from Settings. */
import { configure, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { routerSpies } from '../../../__tests__/helpers/mockRouter';
import { clearClients, renderScreen } from '../../../__tests__/helpers/renderScreen';
import { createTestDb } from '../../../db/test-utils';
import { useSettings } from '../../../state/settings';
import { useSnackbarStore } from '../../../state/snackbar';
import { ImportPreviewScreen } from '../components/ImportPreviewScreen';
import { SettingsDataSection } from '../components/SettingsDataSection';
import { createBackupFile } from '../export';
import { useImportSession } from '../store';
import { createFakeEnv, envHolder, seededDb } from './support';

configure({ asyncUtilTimeout: 5000 });
jest.setTimeout(30_000);

jest.mock(
  'expo-router',
  () => jest.requireActual('../../../__tests__/helpers/mockRouter').mockExpoRouter,
);
jest.mock('../env', () => ({
  defaultBackupEnv: () => jest.requireActual('./support').envHolder.current,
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
const URI = 'file:///cache/picked.json';

beforeEach(() => {
  envHolder.current = createFakeEnv({ now: '2026-12-01T09:00:00.000Z' });
  picker.getDocumentAsync.mockReset();
});
afterEach(() => {
  clearClients();
  routerSpies.reset();
  useImportSession.getState().clear();
  useSnackbarStore.setState({ current: null });
  jest.restoreAllMocks();
});

async function backupFrom(currency: string, override?: string): Promise<string> {
  const source = await seededDb();
  if (override) await source.repos.settings.update({ currencyOverride: override });
  return (await createBackupFile(source.db, createFakeEnv({ currency }))).text;
}

async function openPreview(text: string) {
  envHolder.current.files.store.set(URI, text);
  useImportSession
    .getState()
    .begin({ intent: 'restore', uri: URI, ownsFile: true, autoConfirm: false });
  const db = await createTestDb();
  await db.repos.settings.ensure({ unitSystem: 'us', temperatureUnit: 'F' });
  await renderScreen(<ImportPreviewScreen />, { db });
  await useSettings
    .getState()
    .hydrate(db.repos.settings, { unitSystem: 'us', temperatureUnit: 'F' });
  await screen.findByTestId('import-backup-preview');
  return db;
}

describe('currency banner', () => {
  it('EUR backup on a USD phone: banner shown, and after Replace the store reads EUR', async () => {
    const db = await openPreview(await backupFrom('EUR'));
    expect(screen.getByTestId('import-currency')).toBeTruthy();
    expect(screen.getByText(/Prices in this backup are in EUR and will stay in EUR/)).toBeTruthy();
    jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
      buttons?.find((b) => b.text === 'Replace')?.onPress?.();
    });
    await fireEvent.press(screen.getByTestId('import-restore'));
    await waitFor(() => expect(routerSpies.dismissTo).toHaveBeenCalledWith('/bakes'));
    expect((await db.repos.settings.get())?.currencyOverride).toBe('EUR');
    expect(useSettings.getState().settings?.currencyOverride).toBe('EUR');
  });

  it('USD backup on a USD phone: no banner', async () => {
    await openPreview(await backupFrom('USD'));
    expect(screen.queryByTestId('import-currency')).toBeNull();
  });

  it('a backup whose own override is EUR on a USD phone: banner shown', async () => {
    await openPreview(await backupFrom('USD', 'EUR'));
    expect(screen.getByTestId('import-currency')).toBeTruthy();
  });

  it('a backup whose own override equals this phone currency: no banner', async () => {
    await openPreview(await backupFrom('USD', 'USD'));
    expect(screen.queryByTestId('import-currency')).toBeNull();
  });
});

describe('cancelled picker from Settings, Your data', () => {
  it('Import recipe: cancelling opens no modal and writes no session', async () => {
    await renderScreen(<SettingsDataSection />, { db: await seededDb() });
    picker.getDocumentAsync.mockResolvedValueOnce({ canceled: true, assets: null });
    await fireEvent.press(await screen.findByTestId('settings-import-recipe'));
    await waitFor(() => expect(picker.getDocumentAsync).toHaveBeenCalledTimes(1));
    expect(routerSpies.push).not.toHaveBeenCalledWith('/import');
    expect(useImportSession.getState().session).toBeNull();
    expect(useSnackbarStore.getState().current).toBeNull();
  });

  it('Import recipe: a picker that throws shows an alert, no modal, and keeps the screen', async () => {
    await renderScreen(<SettingsDataSection />, { db: await seededDb() });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    picker.getDocumentAsync.mockRejectedValueOnce(new Error('provider crashed'));
    await fireEvent.press(await screen.findByTestId('settings-import-recipe'));
    await waitFor(() => expect(picker.getDocumentAsync).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(alert).toHaveBeenCalled());
    expect(useImportSession.getState().session).toBeNull();
    expect(screen.getByTestId('settings-import-recipe')).toBeTruthy();
  });
});
