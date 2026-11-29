/** SET-UNITS (DS-04 section 5.0). Writes on every change. */
import { t } from '../../../lib/i18n';
import { Text } from '../../../ui/components';
import { useSettings } from '../../../state/settings';
import { useSaveSettings } from '../hooks/useSaveSettings';
import { Block, SettingsPage } from './SettingsPage';
import { UnitsForm } from './UnitsForm';

export function UnitsScreen() {
  const settings = useSettings((s) => s.settings);
  const save = useSaveSettings();
  if (!settings) return null;
  return (
    <SettingsPage title={t('settings.units.title')} testID="units-screen">
      <Block>
        <UnitsForm
          value={{ unitSystem: settings.unitSystem, temperatureUnit: settings.temperatureUnit }}
          onChange={(patch) => void save(patch)}
        />
        <Text variant="footnote" color="textSecondary">
          {t('settings.units.scope')}
        </Text>
      </Block>
    </SettingsPage>
  );
}
