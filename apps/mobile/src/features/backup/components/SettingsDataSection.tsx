/**
 * The "Your data" rows of SETTINGS (DS-04 section 4.2 rows 7 to 9): Backup and restore, Import a
 * recipe, Export a recipe. `SettingsScreen` (RN-10) places it between Cost and About.
 */
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import type { ComponentRef } from 'react';
import { t } from '../../../lib/i18n';
import { routes } from '../../../lib/nav';
import { Icon, ListRow, SectionHeader } from '../../../ui/components';
import { useLocale } from '../../../ui/hooks/useLocale';
import { formatFileDate } from '../format';
import { useBackupService, useStartImport } from '../hooks';
import { backupKeys } from '../keys';
import { RecipePickSheet } from './RecipePickSheet';

export function SettingsDataSection() {
  const router = useRouter();
  const { locale } = useLocale();
  const service = useBackupService();
  const importRecipe = useStartImport('recipe');
  const [picking, setPicking] = useState(false);
  const exportRef = useRef<ComponentRef<typeof View>>(null);
  // Looking up the saved copy also removes one that has expired (SEC-RN09-05).
  useQuery({ queryKey: backupKeys.safety(), queryFn: () => service.safetyCopy() });
  const last = useQuery({
    queryKey: backupKeys.lastBackup(),
    queryFn: () => service.lastBackupAt(),
  });

  return (
    <View testID="settings-data">
      <SectionHeader title={t('settings.section.data')} />
      <ListRow
        variant="navigation"
        leading={<Icon name="backup" color="textSecondary" />}
        title={t('settings.backup')}
        subtitle={
          last.data
            ? t('settings.backup.last', { date: formatFileDate(last.data, locale) })
            : last.isPending
              ? undefined
              : t('settings.backup.none')
        }
        onPress={() => router.push(routes.settingsBackup)}
        divider="inset"
        testID="settings-backup"
      />
      <ListRow
        variant="value"
        leading={<Icon name="download" color="textSecondary" />}
        title={t('settings.importRecipe')}
        accessibilityHint={t('settings.importRecipe.hint')}
        disabled={importRecipe.busy}
        onPress={() => void importRecipe.start()}
        divider="inset"
        testID="settings-import-recipe"
      />
      <ListRow
        ref={exportRef}
        variant="value"
        leading={<Icon name="share" color="textSecondary" />}
        title={t('settings.exportRecipe')}
        accessibilityHint={t('settings.exportRecipe.hint')}
        onPress={() => setPicking(true)}
        testID="settings-export-recipe"
      />
      <RecipePickSheet visible={picking} onClose={() => setPicking(false)} openerRef={exportRef} />
    </View>
  );
}
