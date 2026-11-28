/**
 * The device seams the backup feature needs, as plain interfaces (no Expo imports), so the whole
 * pipeline runs in Node tests with an in-memory fake. `env.ts` provides the Expo implementation.
 */
export interface FileInfo {
  exists: boolean;
  /** Bytes from the file system, or null when unknown. Never taken from the picker's own value. */
  size: number | null;
}

export interface ShareOptions {
  mimeType: string;
  /** iOS uniform type identifier. */
  uti: string;
  dialogTitle: string;
}

export interface FileOps {
  info(uri: string): Promise<FileInfo>;
  readText(uri: string): Promise<string>;
  writeText(uri: string, content: string): Promise<void>;
  /** Deleting a missing file is not an error. */
  remove(uri: string): Promise<void>;
  ensureDir(uri: string): Promise<void>;
  /** A file URI in the cache directory (exports are written here, then shared and deleted). */
  cacheUri(fileName: string): string;
  /** A file URI in the documents directory (the pre-restore safety copy lives in `backups/`). */
  documentsUri(path: string): string;
  shareAvailable(): Promise<boolean>;
  share(uri: string, options: ShareOptions): Promise<void>;
}

export interface BackupEnv {
  files: FileOps;
  /** Lower-case hex SHA-256 of a string (UTF-8). */
  sha256(text: string): Promise<string>;
  app: { version: string; build: string; platform: 'ios' | 'android' };
  /** The device locale tag and the currency the device itself would use (before any override). */
  locale: { tag: string; deviceCurrency: string };
  nowIso(): string;
}
