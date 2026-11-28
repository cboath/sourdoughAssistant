/** SET-BACKUP: idle, export (success and every failure), restore entry, undo row. */
import { act, configure, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { routerSpies } from '../../../__tests__/helpers/mockRouter';
import { clearClients, renderScreen } from '../../../__tests__/helpers/renderScreen';
import { useSnackbarStore } from '../../../state/snackbar';
import { BackupScreen } from '../components/BackupScreen';
import { SettingsDataSection } from '../components/SettingsDataSection';
import { writeSafetyCopy } from '../restore';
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
jest.mock('@shopify/flash-list', () =>
  jest.requireActual('../../../__tests__/helpers/flashListMock'),
);

const picker = jest.requireMock('expo-document-picker') as { getDocumentAsync: jest.Mock };

beforeEach(() => {
  envHolder.current = createFakeEnv({ now: '2026-11-26T18:04:00.000Z' });
  picker.getDocumentAsync.mockReset();
});
afterEach(() => {
  clearClients();
  routerSpies.reset();
  useImportSession.getState().clear();
  useSnackbarStore.setState({ current: null });
  jest.restoreAllMocks();
});

const alerts = () => jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);

describe('SET-BACKUP', () => {
  it('shows the intro, the contents warning and "never" before the first backup', async () => {
    await renderScreen(<BackupScreen />, { db: await seededDb() });
    expect(await screen.findByText(/A backup is one file with everything/)).toBeTruthy();
    expect(
      screen.getByText(/It isn't encrypted, so anyone with the file can read it/),
    ).toBeTruthy();
    expect(await screen.findByTestId('backup-last')).toHaveTextContent(
      "You haven't made a backup file on this phone yet.",
    );
    expect(screen.getByRole('button', { name: 'Export backup' })).toBeTruthy();
    expect(screen.queryByTestId('backup-undo-section')).toBeNull();
  });

  it('exports, shares, then shows "Last backup file" and the snackbar', async () => {
    const db = await seededDb();
    await renderScreen(<BackupScreen />, { db });
    await fireEvent.press(await screen.findByTestId('backup-export'));
    await waitFor(() =>
      expect(useSnackbarStore.getState().current?.message).toBe(
        'Backup file created. Keep it somewhere safe.',
      ),
    );
    expect(envHolder.current.files.shared).toHaveLength(1);
    expect(envHolder.current.files.store.size).toBe(0);
    await waitFor(() =>
      expect(screen.getByTestId('backup-last').props.children).toMatch(/^Last backup file: /),
    );
    expect(await db.repos.meta.get('lastBackupExportedAt')).toBe('2026-11-26T18:04:00.000Z');
  });

  it.each([
    ['write', "The file couldn't be saved. Free up some space on your phone and try again."],
    ['noShare', "Sharing isn't available on this phone."],
  ])('shows an alert and shares nothing when export fails (%s)', async (kind, message) => {
    const spy = alerts();
    if (kind === 'write') envHolder.current.files.failWrites = true;
    else envHolder.current.files.shareAvailableValue = false;
    const db = await seededDb();
    await renderScreen(<BackupScreen />, { db });
    await fireEvent.press(await screen.findByTestId('backup-export'));
    await waitFor(() =>
      expect(spy).toHaveBeenCalledWith("Couldn't create the backup", message, [{ text: 'OK' }]),
    );
    expect(envHolder.current.files.shared).toHaveLength(0);
    expect(await db.repos.meta.get('lastBackupExportedAt')).toBeNull();
    expect(screen.getByRole('button', { name: 'Export backup' })).toBeEnabled();
  });

  it('runs the picker, hands the file over in memory and opens the modal; a cancel does nothing', async () => {
    await renderScreen(<BackupScreen />, { db: await seededDb() });
    picker.getDocumentAsync.mockResolvedValueOnce({ canceled: true, assets: null });
    await fireEvent.press(await screen.findByTestId('backup-restore'));
    await waitFor(() => expect(picker.getDocumentAsync).toHaveBeenCalledTimes(1));
    expect(routerSpies.push).not.toHaveBeenCalled();
    expect(useImportSession.getState().session).toBeNull();

    picker.getDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///cache/b.json', name: 'b.json', size: 1 }],
    });
    await fireEvent.press(screen.getByTestId('backup-restore'));
    await waitFor(() => expect(routerSpies.push).toHaveBeenCalledWith('/import'));
    expect(picker.getDocumentAsync).toHaveBeenLastCalledWith(
      expect.objectContaining({ copyToCacheDirectory: true }),
    );
    expect(useImportSession.getState().session).toMatchObject({
      intent: 'restore',
      uri: 'file:///cache/b.json',
      ownsFile: true,
      autoConfirm: false,
    });
  });

  it('offers Undo last restore when a safety copy exists, and opens the modal on it without a picker', async () => {
    const db = await seededDb();
    const env = envHolder.current;
    await writeSafetyCopy({
      db: db.db,
      meta: db.repos.meta,
      env,
      afterCommit: {
        invalidate: () => undefined,
        reloadSettings: async () => undefined,
        reconcile: async () => undefined,
      },
    });
    await renderScreen(<BackupScreen />, { db });
    const row = await screen.findByTestId('backup-undo');
    expect(screen.getByText(/Puts back this phone's data from before/)).toBeTruthy();
    await fireEvent.press(row);
    expect(picker.getDocumentAsync).not.toHaveBeenCalled();
    expect(routerSpies.push).toHaveBeenCalledWith('/import');
    expect(useImportSession.getState().session).toMatchObject({
      intent: 'undoRestore',
      ownsFile: false,
      autoConfirm: false,
    });
  });
});

describe('Settings, Your data', () => {
  it('links to Backup and restore, and starts a recipe import through the picker', async () => {
    await renderScreen(<SettingsDataSection />, { db: await seededDb() });
    expect(await screen.findByText('No backup file yet')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('settings-backup'));
    expect(routerSpies.push).toHaveBeenCalledWith('/settings/backup');
    picker.getDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///cache/r.json', name: 'r.json' }],
    });
    await fireEvent.press(screen.getByTestId('settings-import-recipe'));
    await waitFor(() => expect(routerSpies.push).toHaveBeenCalledWith('/import'));
    expect(useImportSession.getState().session?.intent).toBe('recipe');
  });

  it('exports a recipe through the picker sheet, with prices off by default', async () => {
    const db = await seededDb();
    await renderScreen(<SettingsDataSection />, { db });
    await fireEvent.press(screen.getByTestId('settings-export-recipe'));
    const pick = await screen.findByTestId('export-pick-5eed0003-0000-4000-8000-000000000001');
    await fireEvent.press(pick);
    expect(await screen.findByText('Export Country loaf')).toBeTruthy();
    expect(screen.getByTestId('export-prices').props.accessibilityState?.checked).toBe(false);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    await fireEvent.press(screen.getByTestId('export-share'));
    await waitFor(() => expect(envHolder.current.files.shared).toHaveLength(1));
    const shared = envHolder.current.files.shared[0]!;
    expect(shared.uri).toMatch(/country-loaf\.sourdough-recipe\.json$/);
    expect(shared.content).not.toContain('packagePriceCents');
  });
});
