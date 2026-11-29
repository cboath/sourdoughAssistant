/**
 * QA-06 (RN-10): DIAG-SHARE beyond the builder. A cancelled or failed share sheet, the file's
 * lifetime on each platform, hostile data that travels through the real logger, and the device
 * line. Contents are checked on the final text, the same text the preview shows and Share writes.
 */
import { act, configure, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert, Platform } from 'react-native';
import { routerSpies } from '../../../__tests__/helpers/mockRouter';
import { clearClients, renderScreen } from '../../../__tests__/helpers/renderScreen';
import { logger } from '../../../lib/logger';
import { ImportPreviewScreen } from '../../backup/components/ImportPreviewScreen';
import { useImportSession } from '../../backup/store';
import { createFakeEnv, envHolder } from '../../backup/__tests__/support';
import { settingsDb } from '../../settings/__tests__/support';
import { buildDiagnostics, settingsLines } from '../build';
import { DiagnosticsSheet } from '../components/DiagnosticsSheet';
import { getDiagnosticsDevice } from '../device';
import { shareDiagnosticsFile } from '../share';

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
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn().mockResolvedValue(undefined),
  deactivateKeepAwake: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../../../lib/appInfo', () => ({
  getAppInfo: () => ({ version: '1.2.3', build: '7', platform: 'ios' }),
}));
jest.mock('@shopify/flash-list', () =>
  jest.requireActual('../../../__tests__/helpers/flashListMock'),
);

beforeEach(() => {
  envHolder.current = createFakeEnv({ now: '2026-11-28T08:09:00.000Z' });
  logger.clear();
});
afterEach(() => {
  clearClients();
  routerSpies.reset();
  useImportSession.getState().clear();
  jest.restoreAllMocks();
});

const noop = () => undefined;

describe('a cancelled share sheet', () => {
  // expo-sharing resolves (it does not reject) when the sheet is dismissed, on both platforms, so
  // the app cannot tell "cancelled" from "sent". Both end the same way: no alert, no file left.
  it('closes the sheet without an alert, leaves no file, and logs nothing', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const files = envHolder.current.files;
    const share = jest.spyOn(files, 'share').mockResolvedValue(undefined);
    const onClose = jest.fn();
    await renderScreen(<DiagnosticsSheet visible onClose={onClose} />, { db: await settingsDb() });
    const eventsBefore = logger.entries().length;
    await fireEvent.press(screen.getByTestId('diag-share'));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(alert).not.toHaveBeenCalled();
    expect(files.store.size).toBe(0);
    expect(logger.entries()).toHaveLength(eventsBefore);
  });

  it('can be opened and shared again straight away', async () => {
    const files = envHolder.current.files;
    const onClose = jest.fn();
    const view = await renderScreen(<DiagnosticsSheet visible onClose={onClose} />, {
      db: await settingsDb(),
    });
    jest.spyOn(files, 'share').mockResolvedValueOnce(undefined);
    await fireEvent.press(screen.getByTestId('diag-share'));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    await act(async () => view.rerender(<DiagnosticsSheet visible={false} onClose={onClose} />));
    await act(async () => view.rerender(<DiagnosticsSheet visible onClose={onClose} />));
    await fireEvent.press(await screen.findByTestId('diag-share'));
    await waitFor(() => expect(files.shared).toHaveLength(1));
  });

  it('a second chooser opening while one is up (Android "sharing in progress") is reported and can be retried', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const files = envHolder.current.files;
    const onClose = jest.fn();
    await renderScreen(<DiagnosticsSheet visible onClose={onClose} />, { db: await settingsDb() });
    files.failShare = true;
    await fireEvent.press(screen.getByTestId('diag-share'));
    await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
    expect(onClose).not.toHaveBeenCalled();
    expect(files.store.size).toBe(0);
    files.failShare = false;
    await fireEvent.press(screen.getByTestId('diag-share'));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(files.shared).toHaveLength(1);
  });

  it('a double tap while the share is starting opens one share sheet', async () => {
    const files = envHolder.current.files;
    const original = files.share.bind(files);
    const share = jest.spyOn(files, 'share').mockImplementation(async (uri, options) => {
      await new Promise((resolve) => setTimeout(resolve, 150));
      await original(uri, options);
    });
    await renderScreen(<DiagnosticsSheet visible onClose={noop} />, { db: await settingsDb() });
    const button = screen.getByTestId('diag-share');
    await fireEvent.press(button);
    await fireEvent.press(button);
    await waitFor(() => expect(files.shared).toHaveLength(1));
    expect(share).toHaveBeenCalledTimes(1);
  });
});

describe('the file lifetime', () => {
  it('iOS deletes the file once the share sheet has closed', async () => {
    const env = createFakeEnv({ platform: 'ios', now: '2026-11-28T08:09:00.000Z' });
    expect(await shareDiagnosticsFile(env, 'text')).toBe('shared');
    expect(env.files.shared).toHaveLength(1);
    expect(env.files.store.size).toBe(0);
  });

  it('writes plain text under the dated name, and removes it when the write itself fails', async () => {
    const env = createFakeEnv({ now: '2026-11-28T08:09:00.000Z' });
    env.files.failWrites = true;
    expect(await shareDiagnosticsFile(env, 'text')).toBe('failed');
    expect(env.files.store.size).toBe(0);
    expect(logger.entries().at(-1)).toMatchObject({ event: 'diagnostics.share_failed' });
  });

  it('no share sheet on the device: reported, nothing written', async () => {
    const env = createFakeEnv();
    env.files.shareAvailableValue = false;
    expect(await shareDiagnosticsFile(env, 'text')).toBe('noShare');
    expect(env.files.store.size).toBe(0);
  });

  // QA06-RN10-03 / SEC-RN10-01 (fixed): on Android `shareAsync` resolves when the chooser closes,
  // before the chosen app has read the file, so the file stays until the next share.
  it('Android keeps the file after the chooser closes, so the chosen app can still read it', async () => {
    const env = createFakeEnv({ platform: 'android', now: '2026-11-28T08:09:00.000Z' });
    expect(await shareDiagnosticsFile(env, 'text')).toBe('shared');
    expect([...env.files.store.keys()]).toEqual([
      'file:///cache/diagnostics/sourdough-diagnostics-2026-11-28-0809.txt',
    ]);
  });

  it('Android clears the earlier file at the start of the next share', async () => {
    const env = createFakeEnv({ platform: 'android', now: '2026-11-28T08:09:00.000Z' });
    await shareDiagnosticsFile(env, 'first');
    env.clockMs += 60_000;
    await shareDiagnosticsFile(env, 'second');
    expect([...env.files.store.keys()]).toEqual([
      'file:///cache/diagnostics/sourdough-diagnostics-2026-11-28-0810.txt',
    ]);
  });

  it('Android deletes the file at once when the share itself fails', async () => {
    const env = createFakeEnv({ platform: 'android', now: '2026-11-28T08:09:00.000Z' });
    env.files.failShare = true;
    expect(await shareDiagnosticsFile(env, 'text')).toBe('failed');
    expect(env.files.store.size).toBe(0);
  });

  it('iOS writes under cache/diagnostics/ and deletes the file when the sheet closes', async () => {
    const env = createFakeEnv({ platform: 'ios', now: '2026-11-28T08:09:00.000Z' });
    await shareDiagnosticsFile(env, 'text');
    expect(env.files.shared[0]!.uri).toBe(
      'file:///cache/diagnostics/sourdough-diagnostics-2026-11-28-0809.txt',
    );
    expect(env.files.store.size).toBe(0);
  });
});

describe('hostile data that reaches the log through real code', () => {
  it('a rejected import never puts the file name, its path or its contents in the diagnostics', async () => {
    const uri = 'file:///cache/Granny%20Smith%20Secret%20Sourdough%20$12.50.json';
    envHolder.current.files.store.set(
      uri,
      '{"app":"Sourdough Assistant","note":"Grandma\'s secret starter","price":"$12.50"',
    );
    useImportSession
      .getState()
      .begin({ intent: 'restore', uri, ownsFile: true, autoConfirm: false });
    await renderScreen(<ImportPreviewScreen />, { db: await settingsDb() });
    await screen.findByTestId('import-error');

    logger.error(
      'backup.export_failed',
      Object.assign(new Error('Granny Smith costs $12.50 at /var/mobile/Containers/x.json'), {
        name: '/var/mobile/Containers/Granny.json',
        code: 'file:///cache/Granny.json',
      }),
    );
    logger.warn('free text event with spaces and a $ price');
    logger.info('db.checked', {
      'recipe name': 1,
      filePath: 2,
      markupPercent: 3,
      count: 4,
    } as never);

    const text = buildDiagnostics({
      app: { version: '1.2.3', build: '7' },
      device: { os: 'ios', osVersion: '18.1', model: 'phone' },
      entries: logger.entries(),
      settings: null,
      now: '2026-11-28T08:09:00.000Z',
    });
    for (const leak of [
      'Granny',
      'Smith',
      'Secret',
      'Grandma',
      '12.50',
      '$',
      '/var',
      'file:',
      'cache/',
      '.json',
      'recipe name',
      'filePath',
      'markupPercent',
      'free text',
    ]) {
      expect(text).not.toContain(leak);
    }
    expect(text).toContain('db.checked count=4');
    expect(text).toContain('invalid_event');
  });

  it('every line of a long, noisy log is made only of identifiers, numbers and the fixed headings', () => {
    for (let i = 0; i < 700; i += 1) {
      logger.info(i % 3 === 0 ? `ev.${i}` : `bad event ${i}`, { n: i, ok: i % 2 === 0 });
    }
    const text = buildDiagnostics({
      app: { version: '1.2.3', build: '7' },
      device: { os: 'android', osVersion: '15', model: 'Pixel_8' },
      entries: logger.entries(),
      settings: null,
      now: '2026-11-28T08:09:00.000Z',
    });
    const allowed =
      /^(\d{4}-\d\d-\d\dT[\d:.]+Z (debug|info|warn|error) [a-z0-9_.:-]+( [a-z0-9_.:-]+=(-?\d+(\.\d+)?|true|false|null))*|[A-Za-z: ]*|\[[A-Za-z]+\]( \d+)?|[A-Za-z]+(:| =)? ?[0-9A-Za-z._+:TZ-]*|[A-Za-z]+=[0-9A-Za-z._+-]+)$/;
    for (const line of text.split('\n')) expect(line).toMatch(allowed);
    expect(text.split('\n').filter((l) => /^\d{4}-/.test(l))).toHaveLength(500);
  });

  it('the settings it shares are the fixed list, with no money, currency or onboarding time', () => {
    const lines = settingsLines({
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
    });
    expect(lines.map((l) => l.split('=')[0])).toEqual([
      'unitSystem',
      'temperatureUnit',
      'quietHoursEnabled',
      'quietStartMin',
      'quietEndMin',
      'ovenCapacity',
      'reheatGapMin',
      'headsUpMin',
      'keepAwakeDefault',
      'onboardingCompleted',
    ]);
    expect(lines.join('\n')).not.toMatch(/2026|EUR|23456/);
  });
});

describe('the sheet reads the log once per opening', () => {
  it('events logged while it was closed show up the next time, and ones logged while open do not', async () => {
    const onClose = noop;
    const view = await renderScreen(<DiagnosticsSheet visible={false} onClose={onClose} />, {
      db: await settingsDb(),
    });
    logger.info('first.event', { n: 1 });
    await act(async () => view.rerender(<DiagnosticsSheet visible onClose={onClose} />));
    await fireEvent.press(await screen.findByTestId('diag-preview-toggle'));
    expect(screen.getByTestId('diag-preview-text').props.children).toContain('first.event n=1');
    logger.info('second.event', { n: 2 });
    expect(screen.getByTestId('diag-preview-text').props.children).not.toContain('second.event');
    await act(async () => view.rerender(<DiagnosticsSheet visible={false} onClose={onClose} />));
    await act(async () => view.rerender(<DiagnosticsSheet visible onClose={onClose} />));
    // The preview stays expanded from the first opening; it is rebuilt from the log either way.
    await screen.findByTestId('diag-preview-text');
    await waitFor(() =>
      expect(screen.getByTestId('diag-preview-text').props.children).toContain('second.event n=2'),
    );
  });

  it('the preview is one selectable element labelled for a screen reader, with the full text as its value', async () => {
    logger.info('a.b', { n: 1 });
    await renderScreen(<DiagnosticsSheet visible onClose={noop} />, { db: await settingsDb() });
    await fireEvent.press(screen.getByTestId('diag-preview-toggle'));
    const preview = screen.getByTestId('diag-preview-text');
    expect(preview.props.selectable).toBe(true);
    expect(preview.props.accessibilityLabel).toBe('Diagnostics file contents');
    expect(preview.props.accessibilityValue.text).toBe(preview.props.children);
  });
});

describe('the device line', () => {
  const withAndroid = (constants: Record<string, unknown>, version: number | string) => {
    jest.replaceProperty(Platform, 'OS', 'android');
    jest.spyOn(Platform, 'Version', 'get').mockReturnValue(version as never);
    jest.spyOn(Platform, 'constants', 'get').mockReturnValue(constants as never);
  };

  it('Android: the model code with spaces as underscores, and the Android release', () => {
    withAndroid({ Model: 'Pixel 8 Pro', Release: '15' }, 35);
    expect(getDiagnosticsDevice()).toEqual({
      os: 'android',
      osVersion: '15',
      model: 'Pixel_8_Pro',
    });
  });

  it('Android: falls back to the API level and "unknown" when the constants are missing', () => {
    withAndroid({}, 34);
    expect(getDiagnosticsDevice()).toEqual({ os: 'android', osVersion: '34', model: 'unknown' });
  });

  it('a model name that is not a plain identifier (a name someone typed) is not shared', () => {
    const text = buildDiagnostics({
      app: { version: '1.2.3', build: '7' },
      device: { os: 'android', osVersion: '15', model: "Chris's_Phone" },
      entries: [],
      settings: null,
      now: '2026-11-28T08:09:00.000Z',
    });
    expect(text).toContain('model=unknown');
    expect(text).not.toContain('Chris');
  });

  it('iOS reports the idiom and the OS version only', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    jest.spyOn(Platform, 'Version', 'get').mockReturnValue('18.1' as never);
    jest.spyOn(Platform, 'constants', 'get').mockReturnValue({ interfaceIdiom: 'pad' } as never);
    expect(getDiagnosticsDevice()).toEqual({ os: 'ios', osVersion: '18.1', model: 'iPad' });
  });
});
