import { Stack } from 'expo-router';
import { Platform } from 'react-native';
import { SettingsScreen } from '../../../src/features/settings/components/SettingsScreen';
import { t } from '../../../src/lib/i18n';

export default function SettingsRoute() {
  return (
    <>
      <Stack.Screen
        options={{ title: t('settings.title'), headerLargeTitle: Platform.OS === 'ios' }}
      />
      <SettingsScreen />
    </>
  );
}
