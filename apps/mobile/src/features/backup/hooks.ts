/** React glue: the backup service for the current repositories, and the "pick a file, then open the modal" actions. */
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { t } from '../../lib/i18n';
import { logger } from '../../lib/logger';
import { href } from '../../lib/nav';
import { useRepositories } from '../../state/repositories';
import { useSettings } from '../../state/settings';
import { defaultBackupEnv } from './env';
import { pickFileForImport } from './picker';
import { appAfterCommit, createBackupService, type BackupService } from './service';
import { useImportSession, type ImportIntent } from './store';
import type { BackupEnv } from './files';

export const IMPORT_ROUTE = href('/import');

export function useBackupEnv(): BackupEnv {
  return useMemo(() => defaultBackupEnv(), []);
}

export function useBackupService(): BackupService {
  const repos = useRepositories();
  const queryClient = useQueryClient();
  const env = useBackupEnv();
  return useMemo(
    () =>
      createBackupService(
        repos,
        env,
        appAfterCommit({
          invalidate: () => queryClient.invalidateQueries(),
          reloadSettings: () => useSettings.getState().reload(),
        }),
        () => randomUUID(),
      ),
    [repos, env, queryClient],
  );
}

/**
 * "Pick a file, then open the import modal." A cancelled picker does nothing: no modal flash.
 * `busy` guards against a second tap while the picker is opening.
 */
export function useStartImport(intent: Exclude<ImportIntent, 'undoRestore'>) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const start = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (await pickFileForImport(intent)) router.push(IMPORT_ROUTE);
    } catch (error) {
      logger.error('backup.pick_failed', error);
      Alert.alert(t('backup.err.title'), t('backup.pickFailed'), [{ text: t('common.ok') }]);
    } finally {
      setBusy(false);
    }
  }, [busy, intent, router]);
  return { start, busy };
}

/** Opens the import modal on the safety copy (no picker). `auto` skips the preview and confirm. */
export function useStartUndo() {
  const router = useRouter();
  return useCallback(
    (uri: string, auto: boolean) => {
      useImportSession.getState().begin({
        intent: 'undoRestore',
        uri,
        ownsFile: false,
        autoConfirm: auto,
      });
      router.push(IMPORT_ROUTE);
    },
    [router],
  );
}

/**
 * Runs the 30-day safety-copy expiry once at cold start, so an old pre-restore copy doesn't wait
 * for someone to open Settings (SEC-RN09-05). `safetyCopy()` removes an expired file as it looks.
 */
export function useExpireSafetyCopyAtStart(): void {
  const service = useBackupService();
  useEffect(() => {
    service.safetyCopy().catch((error: unknown) => logger.error('backup.expiry_failed', error));
  }, [service]);
}
