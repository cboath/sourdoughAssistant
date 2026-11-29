/** DR3-04 (RECIPE-PICK swaps its content inside one sheet) and SEC-RN09-05 (expiry also runs at cold start). */
import { configure, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { routerSpies } from '../../../__tests__/helpers/mockRouter';
import { clearClients, renderScreen } from '../../../__tests__/helpers/renderScreen';
import { useExpireSafetyCopyAtStart } from '../hooks';
import { SettingsDataSection } from '../components/SettingsDataSection';
import { writeSafetyCopy } from '../restore';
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

beforeEach(() => {
  envHolder.current = createFakeEnv({ now: '2026-11-26T18:04:00.000Z' });
});
afterEach(() => {
  clearClients();
  routerSpies.reset();
  jest.restoreAllMocks();
});

describe('RECIPE-PICK to EXPORT-RECIPE', () => {
  it('is one sheet: its title, close label and footer change, and no second modal opens', async () => {
    const db = await seededDb();
    await renderScreen(<SettingsDataSection />, { db });
    await fireEvent.press(screen.getByTestId('settings-export-recipe'));
    expect(await screen.findByRole('header', { name: 'Export a recipe' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
    expect(screen.queryByTestId('export-share')).toBeNull();

    await fireEvent.press(
      await screen.findByTestId('export-pick-5eed0003-0000-4000-8000-000000000001'),
    );
    expect(await screen.findByText('Export Country loaf')).toBeTruthy();
    // Same sheet, new content: the list is gone, the form and its pinned Share are there.
    expect(screen.queryByRole('header', { name: 'Export a recipe' })).toBeNull();
    expect(screen.queryByTestId('export-pick-5eed0003-0000-4000-8000-000000000001')).toBeNull();
    expect(screen.getAllByTestId('sheet-panel')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(screen.getByTestId('export-share')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Export Country loaf' })).toBeTruthy();
  });

  it('Cancel closes the whole sheet, and reopening starts at the list again', async () => {
    const db = await seededDb();
    await renderScreen(<SettingsDataSection />, { db });
    await fireEvent.press(screen.getByTestId('settings-export-recipe'));
    await fireEvent.press(
      await screen.findByTestId('export-pick-5eed0003-0000-4000-8000-000000000001'),
    );
    await screen.findByText('Export Country loaf');
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Export Country loaf')).toBeNull());
    await fireEvent.press(screen.getByTestId('settings-export-recipe'));
    expect(await screen.findByRole('header', { name: 'Export a recipe' })).toBeTruthy();
  });
});

function Probe() {
  useExpireSafetyCopyAtStart();
  return null;
}

describe('safety copy expiry at cold start', () => {
  const afterCommit = {
    invalidate: () => undefined,
    reloadSettings: async () => undefined,
    reconcile: async () => undefined,
  };

  it('removes a copy older than 30 days without anyone opening Settings', async () => {
    const db = await seededDb();
    const env = envHolder.current;
    await writeSafetyCopy({ db: db.db, meta: db.repos.meta, env, afterCommit });
    const uri = [...env.files.store.keys()].find((k) => k.includes('pre-restore'))!;
    expect(env.files.store.has(uri)).toBe(true);
    env.clockMs += 31 * 86_400_000;
    await renderScreen(<Probe />, { db });
    await waitFor(() => expect(env.files.store.has(uri)).toBe(false));
    expect(await db.repos.meta.get('lastRestoreSafetyAt')).toBeNull();
  });

  it('keeps a recent copy', async () => {
    const db = await seededDb();
    const env = envHolder.current;
    await writeSafetyCopy({ db: db.db, meta: db.repos.meta, env, afterCommit });
    const uri = [...env.files.store.keys()].find((k) => k.includes('pre-restore'))!;
    env.clockMs += 5 * 86_400_000;
    await renderScreen(<Probe />, { db });
    await new Promise((r) => setTimeout(r, 100));
    expect(env.files.store.has(uri)).toBe(true);
  });
});
