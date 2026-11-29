import { t } from '../../lib/i18n';
import { logger } from '../../lib/logger';
import type { BackupEnv } from '../backup/files';
import { diagnosticsFileName } from './build';

export type DiagnosticsShareResult = 'shared' | 'noShare' | 'failed';

/** Cache folder for shared diagnostics, apart from the backup exports. */
export const DIAGNOSTICS_DIR = 'diagnostics';

/**
 * Writes the text to `cache/diagnostics/`, opens the share sheet and cleans up (DS-04 section
 * 10.2 item 5). On iOS the file goes once the sheet closes. On Android `shareAsync` can resolve
 * before Gmail or Drive has read the file, so it stays until the NEXT share clears the folder
 * (SEC-RN10-01, as SEC-RN09-04 did for exports). A failed share deletes it at once. Nothing is
 * sent anywhere by the app itself.
 */
export async function shareDiagnosticsFile(
  env: BackupEnv,
  text: string,
): Promise<DiagnosticsShareResult> {
  const dir = env.files.cacheUri(DIAGNOSTICS_DIR);
  const uri = env.files.cacheUri(`${DIAGNOSTICS_DIR}/${diagnosticsFileName(env.nowIso())}`);
  let wrote = false;
  let shared = false;
  try {
    if (!(await env.files.shareAvailable())) return 'noShare';
    // An earlier file (kept on Android) goes first.
    await env.files.remove(dir).catch(() => undefined);
    await env.files.ensureDir(dir);
    wrote = true;
    await env.files.writeText(uri, text);
    await env.files.share(uri, {
      mimeType: 'text/plain',
      uti: 'public.plain-text',
      dialogTitle: t('diag.dialogTitle'),
    });
    shared = true;
    return 'shared';
  } catch (error) {
    logger.error('diagnostics.share_failed', error);
    return 'failed';
  } finally {
    if (wrote && (env.app.platform === 'ios' || !shared)) {
      await env.files.remove(uri).catch(() => undefined);
    }
  }
}
