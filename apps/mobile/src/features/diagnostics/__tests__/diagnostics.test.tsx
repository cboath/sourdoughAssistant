/** DIAG-SHARE: what the file holds (never prices, names or notes), the sheet's states, and where it opens from. */
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { routerSpies } from '../../../__tests__/helpers/mockRouter';
import { clearClients, renderScreen } from '../../../__tests__/helpers/renderScreen';
import { seedDatabase } from '../../../db/seed';
import type { Settings } from '../../../db/types';
import { logger, type LogEntry } from '../../../lib/logger';
import { useSettings } from '../../../state/settings';
import { RouteErrorBoundary } from '../../../ui/components/RouteErrorBoundary';
import { BackupScreen } from '../../backup/components/BackupScreen';
import { BackupExportError } from '../../backup/build';
import * as exporter from '../../backup/export';
import { createFakeEnv, envHolder } from '../../backup/__tests__/support';
import { AboutScreen } from '../../settings/components/AboutScreen';
import { settingsDb } from '../../settings/__tests__/support';
import { buildDiagnostics, diagnosticsFileName, settingsLines } from '../build';
import { DiagnosticsSheet } from '../components/DiagnosticsSheet';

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
jest.mock('../../../lib/appInfo', () => ({
  getAppInfo: () => ({ version: '1.2.3', build: '7', platform: 'ios' }),
}));

beforeEach(() => {
  envHolder.current = createFakeEnv({ now: '2026-11-28T08:09:00.000Z' });
  logger.clear();
});
afterEach(() => {
  clearClients();
  routerSpies.reset();
  jest.restoreAllMocks();
});

const SETTINGS: Settings = {
  id: 'settings',
  unitSystem: 'us',
  temperatureUnit: 'F',
  quietHoursEnabled: true,
  quietStartMin: 1320,
  quietEndMin: 360,
  ovenCapacity: 2,
  reheatGapMin: 10,
  markupBps: 23456,
  sellRoundingCents: 25,
  headsUpMin: 15,
  keepAwakeDefault: true,
  currencyOverride: 'EUR',
  onboardingCompletedAt: '2026-11-01T00:00:00.000Z',
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
  deletedAt: null,
} as Settings;

const input = (entries: LogEntry[] = []) => ({
  app: { version: '1.2.3', build: '7' },
  device: { os: 'ios' as const, osVersion: '18.1', model: 'phone' },
  entries,
  settings: SETTINGS,
  now: '2026-11-28T08:09:00.000Z',
});

describe('the diagnostics text', () => {
  it('has app, phone, the non-money settings and the events, in plain lines', () => {
    const entry: LogEntry = {
      at: Date.UTC(2026, 10, 28, 8, 0, 0),
      level: 'error',
      event: 'backup.export_failed',
      fields: { count: 3, retry: true },
      errorName: 'RepositoryError',
      errorCode: 'notFound',
    };
    const text = buildDiagnostics(input([entry]));
    expect(text).toContain('version=1.2.3');
    expect(text).toContain('build=7');
    expect(text).toContain('os=ios');
    expect(text).toContain('ovenCapacity=2');
    expect(text).toContain('quietStartMin=1320');
    expect(text).toContain('[Events] 1');
    expect(text).toContain(
      '2026-11-28T08:00:00Z error backup.export_failed error=RepositoryError code=notFound count=3 retry=true',
    );
  });

  it('leaves out every money setting: markup, rounding and currency', () => {
    const text = buildDiagnostics(input());
    for (const forbidden of [
      '23456',
      'markup',
      'Markup',
      'rounding',
      'sellRounding',
      'currency',
      'EUR',
      '25',
    ]) {
      // "25" is checked as a value, not a substring of times or versions.
      if (forbidden === '25') expect(settingsLines(SETTINGS).join('\n')).not.toMatch(/=25\b/);
      else expect(text).not.toContain(forbidden);
    }
  });

  it('keeps names, notes, prices and file names out even if an entry carries them (defense in depth)', () => {
    const hostile = [
      {
        at: 1,
        level: 'info',
        // Not a plain identifier: free text can't pass as an event name.
        event: 'Country loaf with the 12.99 flour',
        fields: {
          priceCents: 1299,
          markupBps: 20000,
          recipeName: 7,
          notes: 1,
          fileUri: 2,
          amount: 3,
          'free text': 4,
          ok_count: 5,
        } as unknown as Record<string, number>,
        errorName: 'Secret recipe name',
        errorCode: 'my note',
      },
    ] as LogEntry[];
    const text = buildDiagnostics(input(hostile));
    expect(text).toContain('unknown');
    expect(text).toContain('ok_count=5');
    for (const leak of [
      'Country',
      '12.99',
      '1299',
      '20000',
      'recipeName',
      'notes',
      'fileUri',
      'free text',
      'Secret',
      'my note',
    ]) {
      expect(text).not.toContain(leak);
    }
  });

  it('survives a log that is not loaded yet and caps the events at 500', () => {
    expect(buildDiagnostics({ ...input(), settings: null })).toContain('settings: not loaded');
    const many = Array.from({ length: 700 }, (_, i): LogEntry => ({
      at: i,
      level: 'info',
      event: `e${i}`,
    }));
    const text = buildDiagnostics(input(many));
    expect(text).toContain('[Events] 500');
    expect(text).not.toContain(' e0\n');
    expect(text).toContain(' e699\n');
  });

  it('cuts every timestamp to whole seconds (SEC-RN10-02)', () => {
    const entry: LogEntry = {
      at: Date.UTC(2026, 10, 28, 8, 0, 7, 987),
      level: 'info',
      event: 'x.y',
    };
    const text = buildDiagnostics(input([entry]));
    expect(text).toContain('Made: 2026-11-28T08:09:00Z');
    expect(text).toContain('2026-11-28T08:00:07Z info x.y');
    expect(text).not.toMatch(/\d{2}\.\d{3}Z/);
  });

  it('names the file by UTC time', () => {
    expect(diagnosticsFileName('2026-11-28T08:09:00.000Z')).toBe(
      'sourdough-diagnostics-2026-11-28-0809.txt',
    );
  });
});

describe('DIAG-SHARE sheet', () => {
  const noop = () => undefined;

  it('lists what is and is never included, and says when there are no events', async () => {
    await renderScreen(<DiagnosticsSheet visible onClose={noop} />, { db: await settingsDb() });
    for (const line of [
      'App version and build',
      'Phone model and system version',
      'Your settings, like oven capacity and quiet hours',
    ]) {
      expect(screen.getByText(line)).toBeTruthy();
    }
    for (const line of [
      'Recipe, step and ingredient names',
      'Notes',
      'Prices',
      'Names or contents of files you imported',
    ]) {
      expect(screen.getByText(line)).toBeTruthy();
    }
    expect(screen.getByTestId('diag-empty')).toBeTruthy();
    expect(screen.queryByTestId('diag-preview-text')).toBeNull();
  });

  it('the preview is exactly the text that Share writes, and the file is deleted afterwards', async () => {
    logger.warn('reminders.scheduled', { count: 4 });
    const onClose = jest.fn();
    await renderScreen(<DiagnosticsSheet visible onClose={onClose} />, { db: await settingsDb() });
    expect(screen.queryByTestId('diag-empty')).toBeNull();
    await fireEvent.press(screen.getByTestId('diag-preview-toggle'));
    const preview = screen.getByTestId('diag-preview-text');
    expect(preview.props.selectable).toBe(true);
    const shown = preview.props.children as string;
    expect(shown).toContain('reminders.scheduled count=4');

    await fireEvent.press(screen.getByTestId('diag-share'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const files = envHolder.current.files;
    expect(files.shared).toHaveLength(1);
    expect(files.shared[0]!.content).toBe(shown);
    expect(files.shared[0]!.fileName).toBe('sourdough-diagnostics-2026-11-28-0809.txt');
    expect(files.store.size).toBe(0);
  });

  it('holds no prices, recipe or ingredient names, store names or notes from a full database', async () => {
    const db = await settingsDb({ markupBps: 31337, sellRoundingCents: 50 });
    await seedDatabase(db.repos);
    await db.repos.recipes.create({
      recipe: { name: 'Granny Smith Rye', notes: 'Secret family note about the oven' },
      ingredients: [],
      steps: [],
    });
    await db.repos.pantry.create({
      name: 'Vintage Spelt',
      packagePriceCents: 987,
      packageSize: 1000,
      packageUnit: 'g',
      store: 'Corner Mill Co-op',
    });
    // Real app events as they are logged, plus careless ones that try to smuggle content in.
    logger.info('db.checked', { recipes: (await db.repos.recipes.list()).length });
    logger.error('backup.export_failed', new Error('Granny Smith Rye costs $9.87'));
    logger.warn('bad', { priceCents: 987, name: 1 } as never);

    await renderScreen(<DiagnosticsSheet visible onClose={noop} />, { db });
    await fireEvent.press(screen.getByTestId('diag-preview-toggle'));
    const text = screen.getByTestId('diag-preview-text').props.children as string;

    const recipes = await db.repos.recipes.list();
    const pantry = await db.repos.pantry.list();
    const secrets = [
      ...recipes.map((r) => r.name),
      ...pantry.map((p) => p.name),
      ...pantry.flatMap((p) => (p.store ? [p.store] : [])),
      'Secret family note',
      '9.87',
      '987',
      '31337',
      'Granny',
      'Spelt',
      'Corner Mill',
    ];
    for (const secret of secrets) expect(text).not.toContain(secret);
    // The error's class survives; its message (which echoed a name and a price) does not.
    expect(text).toContain('backup.export_failed error=Error');
  });

  it.each([
    ['noShare', "Sharing isn't available on this phone."],
    ['failed', "Couldn't create the diagnostics file. Try again."],
  ])('%s shows an alert, keeps the sheet open and leaves no file', async (kind, message) => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const files = envHolder.current.files;
    if (kind === 'noShare') files.shareAvailableValue = false;
    else files.failWrites = true;
    const onClose = jest.fn();
    await renderScreen(<DiagnosticsSheet visible onClose={onClose} />, { db: await settingsDb() });
    await fireEvent.press(screen.getByTestId('diag-share'));
    await waitFor(() =>
      expect(alert).toHaveBeenCalledWith('Share diagnostics', message, [{ text: 'OK' }]),
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(files.shared).toHaveLength(0);
    expect(files.store.size).toBe(0);
  });

  it('opens from About, with a version, the privacy statement and a policy row that never opens a guessed link', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await renderScreen(<AboutScreen />, { db: await settingsDb() });
    expect(screen.getByTestId('about-version')).toHaveTextContent('Version 1.2.3 (7)');
    expect(screen.getByText(/There's no account, no ads and no analytics\./)).toBeTruthy();
    expect(screen.getByText("The app doesn't connect to the internet.")).toBeTruthy();
    expect(screen.getByText(/iCloud or Google/)).toBeTruthy();
    // The policy URL is TBD (A8): the row says so, and invents no link or contact email.
    await fireEvent.press(screen.getByTestId('about-policy'));
    expect(alert).toHaveBeenCalledWith(
      'Privacy policy',
      "The privacy policy isn't published yet. It will be linked here before release.",
      [{ text: 'OK' }],
    );
    await fireEvent.press(screen.getByTestId('about-diagnostics'));
    expect(await screen.findByTestId('diag-share')).toBeTruthy();
  });
});

describe('where Share diagnostics is offered', () => {
  it('an export failure the user cannot fix offers it; a full disk does not', async () => {
    const db = await settingsDb();
    await renderScreen(<BackupScreen />, { db });
    jest.spyOn(exporter, 'exportBackup').mockRejectedValueOnce(new BackupExportError('invalid'));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await fireEvent.press(await screen.findByTestId('backup-export'));
    await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
    const buttons = alert.mock.calls[0]![2]!;
    expect(buttons.map((b) => b.text)).toEqual(['Share diagnostics', 'OK']);
    await act(async () => buttons[0]!.onPress?.());
    expect(await screen.findByTestId('diag-share')).toBeTruthy();

    jest.spyOn(exporter, 'exportBackup').mockRejectedValueOnce(new BackupExportError('write'));
    alert.mockClear();
    await fireEvent.press(screen.getByTestId('backup-export'));
    await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
    expect(alert.mock.calls[0]![2]).toEqual([{ text: 'OK' }]);
  });

  it('a route error screen offers it too', async () => {
    const retry = jest.fn(async () => undefined);
    await renderScreen(<RouteErrorBoundary error={new Error('boom')} retry={retry} />, {
      db: await settingsDb(),
    });
    const error = screen.getByTestId('route-error');
    await fireEvent.press(within(error).getByRole('button', { name: 'Share diagnostics' }));
    expect(await screen.findByTestId('diag-share')).toBeTruthy();
  });

  it('the settings store is not needed to open it (an error before settings load)', async () => {
    const db = await settingsDb();
    useSettings.getState().reset();
    await renderScreen(<DiagnosticsSheet visible onClose={() => undefined} />, { db });
    await fireEvent.press(screen.getByTestId('diag-preview-toggle'));
    expect(screen.getByTestId('diag-preview-text').props.children).toContain(
      'settings: not loaded',
    );
  });
});
