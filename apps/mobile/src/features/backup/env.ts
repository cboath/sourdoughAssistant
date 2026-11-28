/**
 * Expo implementation of `BackupEnv` (file system, share sheet, hashing, app info). Imported by
 * the screens only; the pipeline modules depend on the interfaces in `files.ts`.
 */
import * as Crypto from 'expo-crypto';
import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system/legacy';
import { getLocales } from 'expo-localization';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import type { BackupEnv, FileOps } from './files';

const expoFiles: FileOps = {
  async info(uri) {
    const info = await FileSystem.getInfoAsync(uri);
    return {
      exists: info.exists,
      size: info.exists && typeof info.size === 'number' ? info.size : null,
    };
  },
  readText: (uri) => FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.UTF8 }),
  writeText: (uri, content) =>
    FileSystem.writeAsStringAsync(uri, content, { encoding: FileSystem.EncodingType.UTF8 }),
  async remove(uri) {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  },
  async ensureDir(uri) {
    await FileSystem.makeDirectoryAsync(uri, { intermediates: true });
  },
  cacheUri: (fileName) => `${FileSystem.cacheDirectory ?? ''}${fileName}`,
  documentsUri: (path) => `${FileSystem.documentDirectory ?? ''}${path}`,
  shareAvailable: () => Sharing.isAvailableAsync(),
  share: (uri, options) =>
    Sharing.shareAsync(uri, {
      mimeType: options.mimeType,
      UTI: options.uti,
      dialogTitle: options.dialogTitle,
    }),
};

export function defaultBackupEnv(): BackupEnv {
  const locale = getLocales()[0];
  const config = Constants.expoConfig;
  return {
    files: expoFiles,
    sha256: (text) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text),
    app: {
      version: config?.version ?? '0.0.0',
      build: String(
        Platform.OS === 'ios'
          ? (config?.ios?.buildNumber ?? '')
          : (config?.android?.versionCode ?? ''),
      ),
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
    },
    locale: {
      tag: locale?.languageTag ?? 'en-US',
      deviceCurrency: locale?.currencyCode ?? 'USD',
    },
    nowIso: () => new Date().toISOString(),
  };
}
