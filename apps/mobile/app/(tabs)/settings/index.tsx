import { Stack } from 'expo-router';
import { ScrollView } from 'react-native';
import { SettingsDataSection } from '../../../src/features/backup/components/SettingsDataSection';
import { t } from '../../../src/lib/i18n';
import { ContentColumn, Text } from '../../../src/ui/components';
import { useTheme } from '../../../src/ui/theme';

/**
 * Minimal Settings root for M6: only the "Your data" rows exist so far. RN-10 rebuilds this screen
 * (baking, reminders, cost, about) around `SettingsDataSection`.
 */
export default function SettingsScreen() {
  const { space } = useTheme();
  return (
    <>
      <Stack.Screen options={{ title: t('tabs.settings') }} />
      <ScrollView contentContainerStyle={{ paddingBottom: space.xxl }}>
        <SettingsDataSection />
        <ContentColumn style={{ paddingTop: space.xl }}>
          <Text variant="footnote" color="textSecondary" style={{ textAlign: 'center' }}>
            {t('settings.footer')}
          </Text>
        </ContentColumn>
      </ScrollView>
    </>
  );
}
