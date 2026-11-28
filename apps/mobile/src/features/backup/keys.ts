/** Query keys for the backup feature. The device-local facts the Backup screen shows. */
export const backupKeys = {
  all: ['backup'] as const,
  lastBackup: () => ['backup', 'last'] as const,
  safety: () => ['backup', 'safety'] as const,
};
