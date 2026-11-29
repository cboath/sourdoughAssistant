/** IMPORT-PREVIEW spoken states: DR3-01 (failed title), -06 (error read in full), -07, -08 (one announcement). */
import { act, configure, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Alert, BackHandler } from 'react-native';
import { routerSpies } from '../../../__tests__/helpers/mockRouter';
import { clearClients, renderScreen } from '../../../__tests__/helpers/renderScreen';
import { seedDatabase } from '../../../db/seed';
import { createTestDb, type TestDb } from '../../../db/test-utils';
import { useSettings } from '../../../state/settings';
import { ImportPreviewScreen } from '../components/ImportPreviewScreen';
import { createBackupFile } from '../export';
import { useImportSession } from '../store';
import { createFakeEnv, envHolder, makeBake, seededDb } from './support';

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

const URI = 'file:///cache/picked.json';

beforeEach(() => {
  envHolder.current = createFakeEnv({ now: '2026-12-01T09:00:00.000Z' });
});
afterEach(() => {
  clearClients();
  routerSpies.reset();
  useImportSession.getState().clear();
  jest.restoreAllMocks();
});

async function openWith(text: string, prepare?: (db: TestDb) => Promise<void>) {
  envHolder.current.files.store.set(URI, text);
  useImportSession
    .getState()
    .begin({ intent: 'restore', uri: URI, ownsFile: true, autoConfirm: false });
  const db = await createTestDb();
  await db.repos.settings.ensure({ unitSystem: 'us', temperatureUnit: 'F' });
  await prepare?.(db);
  const view = await renderScreen(<ImportPreviewScreen />, { db });
  await act(async () => {
    await useSettings
      .getState()
      .hydrate(db.repos.settings, { unitSystem: 'us', temperatureUnit: 'F' });
  });
  return { ...view, db };
}

const backup = async (prepare?: (db: TestDb) => Promise<void>) => {
  const source = await seededDb();
  await prepare?.(source);
  return (await createBackupFile(source.db, createFakeEnv())).text;
};

describe('a failed restore (DR3-01)', () => {
  it('says "Restore didn\'t happen" in the header and starts the announcement with it', async () => {
    await openWith(await backup());
    await screen.findByTestId('import-backup-preview');
    envHolder.current.files.failWrites = true;
    jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
      buttons?.find((b) => b.text === 'Replace')?.onPress?.();
    });
    await fireEvent.press(screen.getByTestId('import-restore'));
    const failed = await screen.findByTestId('import-failed');
    expect(routerSpies.options?.title).toBe("Restore didn't happen");
    expect(failed.props.accessibilityLabel).toBe(
      "Restore didn't happen. The app couldn't save a copy of this phone's data first, so it didn't restore anything. Free up some space and try again. Nothing on this phone has changed.",
    );
    expect(failed.props.accessibilityLabel).not.toMatch(/Can't use this file/);
  });
});

describe('a rejected file (DR3-06)', () => {
  it('the container reads the screen title, the reason and "Nothing on this phone has changed."', async () => {
    await openWith('this is not a backup');
    const error = await screen.findByTestId('import-error');
    expect(routerSpies.options?.title).toBe("Can't use this file");
    expect(error.props.accessibilityLabel).toBe(
      "Can't use this file. Couldn't find a recipe. Text import only reads recipes exported from Sourdough Assistant as plain text. Nothing on this phone has changed.",
    );
  });

  it('does not also announce the title, because the message takes focus and reads itself', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await openWith('this is not a backup');
    await screen.findByTestId('import-error');
    expect(announce).not.toHaveBeenCalledWith("Can't use this file");
  });
});

describe('the backup preview announces once (DR3-08)', () => {
  it('title, replace warning and local-bakes warning are one string, not three', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await openWith(await backup(), async (db) => {
      await seededDbBake(db);
    });
    await screen.findByTestId('import-backup-preview');
    // The warnings are never said on their own: only inside the preview's single string.
    const said = announce.mock.calls
      .map(([text]) => text)
      .filter((text) => /in-progress bake/.test(text));
    expect(said).toEqual([
      'Restore backup Restoring replaces everything on this phone. Your planned or in-progress bake on this phone will be replaced, and its reminders removed.',
    ]);
  });

  it('is said again for a second preview in the same session', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    const text = await backup();
    const first = await openWith(text);
    await first.findByTestId('import-backup-preview');
    first.unmount();
    await waitFor(() => expect(envHolder.current.files.store.has(URI)).toBe(false));
    announce.mockClear();
    await openWith(text);
    await screen.findByTestId('import-backup-preview');
    expect(
      announce.mock.calls.filter(([text]) => /^Restore backup Restoring replaces/.test(text)),
    ).toHaveLength(1);
  });
});

async function seededDbBake(db: TestDb) {
  await seedDatabase(db.repos);
  await makeBake(db, { status: 'scheduled' });
}

describe('Android back while restoring (DR3-07)', () => {
  it('is consumed and says so, at most every 2 seconds', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    const add = jest.spyOn(BackHandler, 'addEventListener');
    await openWith(await backup());
    await screen.findByTestId('import-backup-preview');
    let finish: () => void = () => undefined;
    const real = envHolder.current.files.writeText;
    envHolder.current.files.writeText = (uri, content) =>
      new Promise<void>((resolve) => {
        finish = () => resolve(real(uri, content));
      });
    jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
      buttons?.find((b) => b.text === 'Replace')?.onPress?.();
    });
    await fireEvent.press(screen.getByTestId('import-restore'));
    await screen.findByTestId('import-restoring');
    const press = add.mock.calls
      .filter(([event]) => event === 'hardwareBackPress')
      .at(-1)![1] as () => boolean;
    announce.mockClear();
    expect(press()).toBe(true);
    expect(press()).toBe(true);
    expect(announce.mock.calls.filter(([text]) => text === 'Restoring. Please wait.')).toHaveLength(
      1,
    );
    await act(async () => finish());
  });

  it('the checking container is one busy stop with its stage', async () => {
    envHolder.current.files.store.set(URI, 'x');
    useImportSession
      .getState()
      .begin({ intent: 'restore', uri: URI, ownsFile: true, autoConfirm: false });
    let release: (v: string) => void = () => undefined;
    envHolder.current.files.readText = () => new Promise<string>((r) => (release = r));
    const db = await createTestDb();
    await renderScreen(<ImportPreviewScreen />, { db });
    const checking = await screen.findByTestId('import-checking');
    expect(checking.props.accessible).toBe(true);
    expect(checking.props.accessibilityState.busy).toBe(true);
    expect(checking.props.accessibilityLabel).toMatch(/^Checking file…\. /);
    await act(async () => release('{}'));
  });
});
