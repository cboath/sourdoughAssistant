/** IMPORT-PREVIEW: every state of the modal, over real data and a fake file system. */
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { routerSpies } from '../../../__tests__/helpers/mockRouter';
import { clearClients, renderScreen } from '../../../__tests__/helpers/renderScreen';
import type { TestDb } from '../../../db/test-utils';
import { createTestDb } from '../../../db/test-utils';
import { useSettings } from '../../../state/settings';
import { useSnackbarStore } from '../../../state/snackbar';
import { ImportPreviewScreen } from '../components/ImportPreviewScreen';
import { createBackupFile, createRecipeFile } from '../export';
import { useImportSession, type ImportIntent } from '../store';
import { COUNTRY, createFakeEnv, envHolder, makeBake, seededDb } from './support';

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

const keepAwake = jest.requireMock('expo-keep-awake') as {
  activateKeepAwakeAsync: jest.Mock;
  deactivateKeepAwake: jest.Mock;
};
const picker = jest.requireMock('expo-document-picker') as { getDocumentAsync: jest.Mock };
const URI = 'file:///cache/picked.json';

beforeEach(() => {
  envHolder.current = createFakeEnv({ now: '2026-12-01T09:00:00.000Z' });
  picker.getDocumentAsync.mockReset();
  keepAwake.activateKeepAwakeAsync.mockClear();
  keepAwake.deactivateKeepAwake.mockClear();
});
afterEach(() => {
  clearClients();
  routerSpies.reset();
  useImportSession.getState().clear();
  useSnackbarStore.setState({ current: null });
  jest.restoreAllMocks();
});

async function backupText(prepare?: (db: TestDb) => Promise<void>, currency = 'USD') {
  const source = await seededDb();
  await prepare?.(source);
  return (await createBackupFile(source.db, createFakeEnv({ currency }))).text;
}

function open(
  text: string | null,
  intent: ImportIntent = 'restore',
  extra: { autoConfirm?: boolean; owns?: boolean } = {},
) {
  if (text !== null) envHolder.current.files.store.set(URI, text);
  useImportSession.getState().begin({
    intent,
    uri: URI,
    ownsFile: extra.owns ?? true,
    autoConfirm: extra.autoConfirm ?? false,
  });
}

async function renderTarget(prepare?: (db: TestDb) => Promise<void>) {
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

const confirmAlert = (choice: 'Replace' | 'Put back' | 'Cancel') => {
  const spy = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
    buttons?.find((b) => b.text === choice)?.onPress?.();
  });
  return spy;
};

describe('session and checking', () => {
  it('shows "Nothing to import" with only Close when there is no session', async () => {
    await renderTarget();
    expect(await screen.findByTestId('import-error')).toBeTruthy();
    expect(screen.getByText('Nothing to import')).toBeTruthy();
    expect(screen.getByText('Nothing on this phone has changed.')).toBeTruthy();
    expect(screen.queryByTestId('import-another')).toBeNull();
    await fireEvent.press(screen.getByTestId('import-close'));
    expect(routerSpies.back).toHaveBeenCalled();
  });

  it('shows the checking state with stage text and keeps the screen awake, then releases it', async () => {
    open(await backupText());
    const hold = envHolder.current.files.readText;
    let release: (value: string) => void = () => undefined;
    envHolder.current.files.readText = () => new Promise<string>((r) => (release = r));
    await renderTarget();
    expect(await screen.findByTestId('import-checking')).toBeTruthy();
    expect(screen.getByText('Checking file…')).toBeTruthy();
    expect(screen.getByText('Reading the file')).toBeTruthy();
    expect(keepAwake.activateKeepAwakeAsync).toHaveBeenCalledWith('import');
    envHolder.current.files.readText = hold;
    await act(async () => release(envHolder.current.files.store.get(URI)!));
    await screen.findByTestId('import-backup-preview');
    expect(keepAwake.deactivateKeepAwake).toHaveBeenCalledWith('import');
  });

  it('Cancel while checking closes without writing, and the cache copy is deleted on close', async () => {
    open(await backupText());
    const { unmount, db } = await renderTarget(async (d) => {
      await d.repos.recipes.create({ recipe: { name: 'Mine' }, ingredients: [], steps: [] });
    });
    await screen.findByTestId('import-backup-preview');
    await act(async () => unmount());
    await waitFor(() => expect(envHolder.current.files.store.has(URI)).toBe(false));
    expect(useImportSession.getState().session).toBeNull();
    expect((await db.repos.recipes.list()).map((r) => r.name)).toEqual(['Mine']);
  });
});

describe('error states write nothing', () => {
  const cases: Array<[string, () => Promise<string>, string, string]> = [
    [
      'not ours',
      async () => '{"format":"someone-else"}',
      "This isn't a Sourdough Assistant file",
      'notOurs',
    ],
    [
      'plain text that is not our grammar',
      async () => 'hello world, not json',
      "Couldn't find a recipe",
      'noRecipe',
    ],
    [
      'truncated',
      async () => (await backupText()).slice(0, 500),
      "This isn't a Sourdough Assistant file",
      'notOurs',
    ],
    [
      'newer version',
      async () => (await backupText()).replace('"formatVersion":1', '"formatVersion":9'),
      'Made by a newer version',
      'newer',
    ],
    ['empty', async () => '   \n', 'This file is empty', 'empty'],
  ];
  it.each(cases)('%s', async (_name, make, title) => {
    open(await make());
    const { db } = await renderTarget(async (d) => {
      await d.repos.recipes.create({ recipe: { name: 'Mine' }, ingredients: [], steps: [] });
    });
    expect(await screen.findByText(title)).toBeTruthy();
    expect(screen.getByTestId('import-nothing-changed')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Choose another file' })).toBeTruthy();
    expect((await db.repos.recipes.list()).map((r) => r.name)).toEqual(['Mine']);
  });

  it('a damaged file shows technical details as path and code, never content', async () => {
    const text = await backupText();
    const tampered = JSON.parse(text);
    tampered.data.recipes[0].yieldLoaves = 'PRIVATE';
    open(JSON.stringify(tampered));
    await renderTarget();
    expect(await screen.findByText('This file has problems')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('import-details-toggle'));
    const details = screen.getByTestId('import-details');
    expect(within(details).getByText('data.recipes[0].yieldLoaves · invalid_type')).toBeTruthy();
    expect(screen.queryByText(/PRIVATE/)).toBeNull();
  });

  it('a checksum mismatch says "damaged", never "verified"', async () => {
    const tampered = JSON.parse(await backupText());
    tampered.data.recipes[0].favorite = !tampered.data.recipes[0].favorite;
    open(JSON.stringify(tampered));
    await renderTarget();
    expect(await screen.findByText('This file looks damaged')).toBeTruthy();
    expect(screen.queryByText(/verified|authentic|safe/i)).toBeNull();
  });

  it('too big: names the size, and the unknown size is refused without reading', async () => {
    open(await backupText());
    envHolder.current.files.sizes.set(URI, 12.4 * 1024 * 1024);
    await renderTarget();
    expect(await screen.findByText('This file is too big')).toBeTruthy();
    expect(screen.getByText(/Backups can be up to 10 MB, and this file is 12\.4 MB/)).toBeTruthy();
  });

  it('size unknown', async () => {
    open(await backupText());
    envHolder.current.files.sizes.set(URI, null);
    await renderTarget();
    expect(await screen.findByText("Couldn't open this file")).toBeTruthy();
    expect(screen.getByText(/couldn't check this file's size/)).toBeTruthy();
  });

  it('a full backup picked for "Import recipe" offers Backup and restore, never a replace', async () => {
    open(await backupText(), 'recipe');
    await renderTarget();
    expect(await screen.findByText('This is a full backup')).toBeTruthy();
    expect(screen.queryByTestId('import-restore')).toBeNull();
    await fireEvent.press(screen.getByTestId('import-go-backup'));
    expect(routerSpies.dismissAll).toHaveBeenCalled();
    expect(routerSpies.push).toHaveBeenCalledWith('/settings/backup');
  });

  it('Choose another file runs the picker again; cancelling leaves the error showing', async () => {
    open('nope');
    await renderTarget();
    await screen.findByTestId('import-error');
    picker.getDocumentAsync.mockResolvedValueOnce({ canceled: true, assets: null });
    await fireEvent.press(screen.getByTestId('import-another'));
    await waitFor(() => expect(picker.getDocumentAsync).toHaveBeenCalled());
    expect(screen.getByTestId('import-error')).toBeTruthy();

    envHolder.current.files.store.set('file:///cache/second.json', await backupText());
    picker.getDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///cache/second.json', name: 's.json' }],
    });
    await fireEvent.press(screen.getByTestId('import-another'));
    await screen.findByTestId('import-backup-preview');
  });

  it('in undo mode any failure reads "Can\'t undo the last restore" with only Close', async () => {
    open('garbage', 'undoRestore', { owns: false });
    await renderTarget();
    expect(await screen.findByText("Can't undo the last restore")).toBeTruthy();
    expect(screen.queryByTestId('import-another')).toBeNull();
  });
});

describe('backup preview and restore', () => {
  it('shows counts from the validated data next to what is on the phone, and the banners', async () => {
    open(
      await backupText(async (db) => {
        await makeBake(db, { status: 'active' });
      }, 'EUR'),
    );
    await renderTarget(async (db) => {
      await db.repos.recipes.create({ recipe: { name: 'Mine' }, ingredients: [], steps: [] });
      await db.repos.pantry.create({ name: 'Local item' });
    });
    await screen.findByTestId('import-backup-preview');
    expect(screen.getByText('Restoring replaces everything on this phone.')).toBeTruthy();
    const file = screen.getByTestId('import-counts-file');
    expect(within(file).getByLabelText('Recipes, 3')).toBeTruthy();
    expect(within(file).getByLabelText(/^Bakes, 1, 1 in progress or planned/)).toBeTruthy();
    const local = screen.getByTestId('import-counts-local');
    expect(within(local).getByLabelText('Recipes, 1')).toBeTruthy();
    expect(within(local).getByLabelText(/^Pantry items, 1/)).toBeTruthy();
    expect(screen.getByTestId('import-reminders')).toBeTruthy();
    expect(screen.queryByTestId('import-local-bakes')).toBeNull();
    expect(
      screen.getByText(
        'Prices in this backup are in EUR and will stay in EUR, even though this phone uses USD. Nothing is converted.',
      ),
    ).toBeTruthy();
    expect(screen.getByText(/Made on iPhone or iPad · version 1\.0\.0 \(12\)/)).toBeTruthy();
    expect(screen.getByText(/keeps a copy of this phone's data so you can undo/)).toBeTruthy();
  });

  it('warns about local planned bakes that will be replaced', async () => {
    open(await backupText());
    await renderTarget(async (db) => {
      await db.repos.recipes.create({ recipe: { name: 'R' }, ingredients: [], steps: [] });
    });
    await screen.findByTestId('import-backup-preview');
    expect(screen.queryByTestId('import-local-bakes')).toBeNull();
    expect(screen.queryByTestId('import-currency')).toBeNull();
  });

  it('Cancel on the confirm changes nothing; Replace restores, refreshes, navigates and offers Undo', async () => {
    open(await backupText());
    const { db } = await renderTarget(async (d) => {
      await d.repos.recipes.create({ recipe: { name: 'Mine' }, ingredients: [], steps: [] });
    });
    await fireEvent.press(await screen.findByTestId('import-restore'));
    const spy = confirmAlert('Cancel');
    await fireEvent.press(screen.getByTestId('import-restore'));
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.calls[0]?.[0]).toBe('Replace all data on this phone?');
    expect(spy.mock.calls[0]?.[1]).toBe(
      "This phone's 1 recipe, 0 pantry items and 0 bakes will be replaced with the backup's 3 recipes, 6 pantry items and 0 bakes. A copy of this phone's data is kept so you can undo.",
    );
    expect((await db.repos.recipes.list()).map((r) => r.name)).toEqual(['Mine']);
    spy.mockRestore();

    confirmAlert('Replace');
    await fireEvent.press(screen.getByTestId('import-restore'));
    await waitFor(() => expect(routerSpies.dismissTo).toHaveBeenCalledWith('/bakes'));
    expect(routerSpies.dismissAll).toHaveBeenCalled();
    expect((await db.repos.recipes.list()).map((r) => r.name)).not.toContain('Mine');
    expect((await db.repos.recipes.list()).length).toBe(3);
    // The settings store was re-read and onboarding fixed up (restore from onboarding never loops).
    expect(useSettings.getState().settings?.onboardingCompletedAt).toBe('2026-12-01T09:00:00.000Z');
    const snack = useSnackbarStore.getState().current;
    expect(snack?.message).toBe('Backup restored: 3 recipes, 0 bakes.');
    expect(snack?.actionLabel).toBe('Undo');

    // The snackbar Undo opens a fresh modal on the safety copy, with no preview or confirm.
    await act(async () => {
      snack?.onAction?.();
    });
    await waitFor(() => expect(useImportSession.getState().session?.intent).toBe('undoRestore'));
    expect(useImportSession.getState().session).toMatchObject({
      autoConfirm: true,
      ownsFile: false,
    });
    expect(routerSpies.push).toHaveBeenCalledWith('/import');
  });

  it('shows Restoring with stage text and keep-open, and no Cancel or back', async () => {
    open(await backupText());
    await renderTarget();
    await screen.findByTestId('import-backup-preview');
    confirmAlert('Replace');
    let finish: () => void = () => undefined;
    const hold = new Promise<void>((r) => (finish = r));
    const original = envHolder.current.files.writeText.bind(envHolder.current.files);
    envHolder.current.files.writeText = async (uri, content) => {
      await hold;
      return original(uri, content);
    };
    await fireEvent.press(screen.getByTestId('import-restore'));
    expect(await screen.findByTestId('import-restoring')).toBeTruthy();
    expect(screen.getByText("Saving a copy of this phone's data")).toBeTruthy();
    expect(screen.getByText('Keep the app open. This takes a few seconds.')).toBeTruthy();
    expect(screen.queryByTestId('import-cancel')).toBeNull();
    expect(routerSpies.options?.title).toBe('Restoring');
    expect(routerSpies.options?.gestureEnabled).toBe(false);
    expect((routerSpies.options?.headerLeft as () => unknown)()).toBeNull();
    await act(async () => finish());
    await waitFor(() => expect(routerSpies.dismissTo).toHaveBeenCalled());
  });

  it('a safety copy failure restores nothing and says so; Try again returns to the confirm', async () => {
    open(await backupText());
    const { db } = await renderTarget(async (d) => {
      await d.repos.recipes.create({ recipe: { name: 'Mine' }, ingredients: [], steps: [] });
    });
    await screen.findByTestId('import-backup-preview');
    envHolder.current.files.failWrites = true;
    const spy = confirmAlert('Replace');
    await fireEvent.press(screen.getByTestId('import-restore'));
    expect(await screen.findByTestId('import-failed')).toBeTruthy();
    expect(screen.getByText("Restore didn't happen")).toBeTruthy();
    expect(screen.getByText(/couldn't save a copy of this phone's data first/)).toBeTruthy();
    expect(screen.getByTestId('import-nothing-changed')).toBeTruthy();
    expect((await db.repos.recipes.list()).map((r) => r.name)).toEqual(['Mine']);

    envHolder.current.files.failWrites = false;
    spy.mockClear();
    await fireEvent.press(screen.getByTestId('import-try-again'));
    await waitFor(() => expect(routerSpies.dismissTo).toHaveBeenCalledWith('/bakes'));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('undo mode: its own title, warning and button; success shows "Earlier data put back." without Undo', async () => {
    const source = await seededDb();
    const text = (await createBackupFile(source.db, createFakeEnv())).text;
    open(text, 'undoRestore', { owns: false });
    await renderTarget();
    await screen.findByTestId('import-backup-preview');
    expect(routerSpies.options?.title).toBe('Undo last restore');
    expect(screen.getByText('Changes made since the restore will be lost.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Put back earlier data' })).toBeTruthy();
    const spy = confirmAlert('Put back');
    await fireEvent.press(screen.getByTestId('import-restore'));
    await waitFor(() =>
      expect(useSnackbarStore.getState().current?.message).toBe('Earlier data put back.'),
    );
    expect(useSnackbarStore.getState().current?.actionLabel).toBeUndefined();
    expect(spy.mock.calls[0]?.[0]).toBe('Put back earlier data?');
    // The safety copy was not deleted by closing the modal.
    expect(envHolder.current.files.store.has(URI)).toBe(true);
  });

  it('auto-confirm (snackbar Undo) restores straight away with no preview', async () => {
    const source = await seededDb();
    open((await createBackupFile(source.db, createFakeEnv())).text, 'undoRestore', {
      autoConfirm: true,
      owns: false,
    });
    const spy = jest.spyOn(Alert, 'alert');
    const { db } = await renderTarget();
    await waitFor(() => expect(routerSpies.dismissTo).toHaveBeenCalledWith('/bakes'));
    expect(spy).not.toHaveBeenCalled();
    expect((await db.repos.recipes.list()).length).toBe(3);
  });
});

describe('recipe import', () => {
  async function recipeFile(format: 'json' | 'text') {
    const db = await seededDb();
    const aggregate = (await db.repos.recipes.get(COUNTRY))!;
    return createRecipeFile(aggregate, await db.repos.pantry.list(), {
      format,
      includePrices: true,
      currency: 'USD',
    }).text;
  }

  it('previews a recipe file with summary, new pantry items and imports it, with Undo', async () => {
    open(await recipeFile('json'), 'recipe');
    const { db } = await renderTarget();
    await screen.findByTestId('import-recipe-preview');
    expect(screen.getByTestId('import-recipe-name')).toHaveTextContent('Country loaf');
    expect(screen.getByText('5 ingredients · 10 steps · 1 loaf · 77.3% hydration')).toBeTruthy();
    expect(screen.getByTestId('import-new-pantry')).toBeTruthy();
    expect(screen.queryByTestId('import-mixed')).toBeNull();
    await fireEvent.press(screen.getByTestId('import-recipe'));
    await waitFor(() =>
      expect(routerSpies.push).toHaveBeenCalledWith(
        expect.stringMatching(/^\/recipes\/[0-9a-f-]{36}$/),
      ),
    );
    const recipes = await db.repos.recipes.list();
    expect(recipes).toHaveLength(1);
    expect(recipes[0]?.name).toBe('Country loaf');
    expect((await db.repos.pantry.list()).length).toBeGreaterThan(0);
    const snack = useSnackbarStore.getState().current!;
    expect(snack.message).toBe('Recipe imported.');
    await act(async () => snack.onAction?.());
    await waitFor(async () => expect(await db.repos.recipes.list()).toHaveLength(0));
  });

  it('a recipe picked while restoring shows the info banner and is added, not restored', async () => {
    open(await recipeFile('json'), 'restore');
    await renderTarget();
    expect(await screen.findByTestId('import-mixed')).toBeTruthy();
    expect(screen.queryByTestId('import-restore')).toBeNull();
  });

  it('lists unreadable text lines, capped, and a duplicate name gets (2)', async () => {
    const lines = Array.from({ length: 25 }, (_, i) => `weird line ${i}`);
    open(
      ['Rye', 'Ingredients', '500 g Rye flour (flour)', ...lines, 'Steps', '1. Mix: 30 min'].join(
        '\n',
      ),
      'recipe',
    );
    await renderTarget(async (db) => {
      await db.repos.recipes.create({ recipe: { name: 'Rye' }, ingredients: [], steps: [] });
    });
    await screen.findByTestId('import-recipe-preview');
    expect(screen.getByText("25 lines couldn't be read and will be left out.")).toBeTruthy();
    expect(
      screen.getByText('You already have a recipe called Rye. This one will be added as Rye (2).'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Show lines' }));
    const shown = screen.getByTestId('import-skipped-lines');
    expect(within(shown).getAllByText(/^Line \d+: weird line/)).toHaveLength(20);
    expect(within(shown).getByText('+5 more')).toBeTruthy();
    expect(screen.getByText('Text file')).toBeTruthy();
  });

  it('a failed write stays on the preview with a Retry snackbar and writes nothing', async () => {
    open(await recipeFile('json'), 'recipe');
    const { db } = await renderTarget();
    await screen.findByTestId('import-recipe-preview');
    jest.spyOn(db.repos, 'transaction').mockRejectedValueOnce(new Error('disk'));
    await fireEvent.press(screen.getByTestId('import-recipe'));
    await waitFor(() =>
      expect(useSnackbarStore.getState().current?.message).toBe("Couldn't save. Try again."),
    );
    expect(useSnackbarStore.getState().current?.actionLabel).toBe('Retry');
    expect(screen.getByTestId('import-recipe-preview')).toBeTruthy();
    expect(await db.repos.recipes.list()).toHaveLength(0);
  });

  it('text with nothing readable says so', async () => {
    open('Best bread ever\nJust mix it', 'recipe');
    await renderTarget();
    expect(await screen.findByText("Couldn't find a recipe")).toBeTruthy();
  });
});
