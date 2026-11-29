/** SET-BACKUP (DS-04 section 9): export a backup, restore one, undo the last restore. */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { t } from '../../../lib/i18n';
import { logger } from '../../../lib/logger';
import { showSnackbar } from '../../../state/snackbar';
import { Button, ContentColumn, Icon, ListRow, SectionHeader, Text } from '../../../ui/components';
import { haptic } from '../../../ui/haptics';
import { alertWithDiagnostics } from '../../diagnostics/alert';
import { useDiagnosticsSheet } from '../../diagnostics/useDiagnosticsSheet';
import { useLocale } from '../../../ui/hooks/useLocale';
import { useTheme } from '../../../ui/theme';
import { BackupExportError, type BackupExportCode } from '../build';
import { formatFileDate } from '../format';
import { useBackupService, useStartImport, useStartUndo } from '../hooks';
import { backupKeys } from '../keys';
import { SAFETY_MAX_AGE_DAYS } from '../limits';

const EXPORT_ERROR = {
  noData: 'backup.err.invalid',
  write: 'backup.err.write',
  tooBig: 'backup.err.tooBig',
  invalid: 'backup.err.invalid',
  noShare: 'backup.err.noShare',
} as const satisfies Record<BackupExportCode, string>;

export function BackupScreen() {
  const { space } = useTheme();
  const { locale } = useLocale();
  const service = useBackupService();
  const queryClient = useQueryClient();
  const restore = useStartImport('restore');
  const startUndo = useStartUndo();
  const [exporting, setExporting] = useState(false);
  const diagnostics = useDiagnosticsSheet();

  const last = useQuery({
    queryKey: backupKeys.lastBackup(),
    queryFn: () => service.lastBackupAt(),
  });
  const safety = useQuery({ queryKey: backupKeys.safety(), queryFn: () => service.safetyCopy() });

  const safetyCopy = safety.data ?? null;

  const doExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      await service.exportBackup(t('backup.title'));
      haptic('success');
      await queryClient.invalidateQueries({ queryKey: backupKeys.all });
      showSnackbar({ message: t('backup.exported') });
    } catch (error) {
      haptic('warning');
      const code: BackupExportCode = error instanceof BackupExportError ? error.code : 'write';
      if (!(error instanceof BackupExportError)) logger.error('backup.export_failed', error);
      // Only failures the user can't fix on their own offer diagnostics (DS-04 section 9.2).
      if (code === 'write' || code === 'noShare') {
        Alert.alert(t('backup.err.title'), t(EXPORT_ERROR[code]), [{ text: t('common.ok') }]);
      } else {
        alertWithDiagnostics(t('backup.err.title'), t(EXPORT_ERROR[code]), diagnostics.open);
      }
    } finally {
      setExporting(false);
    }
  };

  const lastText = last.data
    ? t('backup.last', { date: formatFileDate(last.data, locale) })
    : last.isSuccess || last.isError
      ? t('backup.never')
      : null;

  return (
    <View style={{ flex: 1 }} testID="backup-screen">
      <Stack.Screen options={{ title: t('backup.title') }} />
      <ScrollView contentContainerStyle={{ paddingBottom: space.xxl }}>
        <ContentColumn style={{ paddingTop: space.lg }}>
          <Text>{t('backup.intro')}</Text>
        </ContentColumn>

        <SectionHeader title={t('backup.section.backUp')} />
        <ContentColumn style={{ gap: space.md }}>
          <Button
            fullWidth
            label={exporting ? t('backup.preparing') : t('backup.export')}
            loading={exporting}
            disabled={restore.busy}
            accessibilityHint={t('backup.export.hint')}
            onPress={() => void doExport()}
            testID="backup-export"
          />
          <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
            <Icon name="info" color="textSecondary" />
            <Text variant="footnote" color="textSecondary" style={{ flex: 1 }}>
              {t('backup.contents')}
            </Text>
          </View>
          {lastText ? (
            <Text variant="footnote" color="textSecondary" testID="backup-last">
              {lastText}
            </Text>
          ) : null}
        </ContentColumn>

        <SectionHeader title={t('backup.section.restore')} />
        <ContentColumn style={{ gap: space.md }}>
          <Button
            fullWidth
            variant="outline"
            label={t('backup.restore')}
            disabled={exporting}
            loading={restore.busy}
            accessibilityHint={t('backup.restore.hint')}
            onPress={() => void restore.start()}
            testID="backup-restore"
          />
          <Text variant="footnote" color="textSecondary">
            {t('backup.restore.help')}
          </Text>
        </ContentColumn>

        {safetyCopy ? (
          <View testID="backup-undo-section">
            <SectionHeader title={t('backup.section.undo')} />
            <ListRow
              variant="navigation"
              title={t('backup.undo')}
              subtitle={t('backup.undo.sub', { date: formatFileDate(safetyCopy.at, locale) })}
              accessibilityHint={t('backup.undo.hint')}
              onPress={() => startUndo(safetyCopy.uri, false)}
              testID="backup-undo"
            />
            <ContentColumn style={{ paddingTop: space.sm }}>
              <Text variant="footnote" color="textSecondary">
                {t('backup.undo.expires', { days: SAFETY_MAX_AGE_DAYS })}
              </Text>
            </ContentColumn>
          </View>
        ) : null}
      </ScrollView>
      {diagnostics.sheet}
    </View>
  );
}
