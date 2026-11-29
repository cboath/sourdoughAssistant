/** Measurements and temperature (DS-04 sections 2.1 and 5.0). Controlled: Settings writes on change, onboarding keeps a draft. */
import { View } from 'react-native';
import type { Settings } from '../../../db/types';
import { t } from '../../../lib/i18n';
import { SegmentedControl, Text } from '../../../ui/components';
import { haptic } from '../../../ui/haptics';
import { useTheme } from '../../../ui/theme';

export type UnitsValue = Pick<Settings, 'unitSystem' | 'temperatureUnit'>;

export interface UnitsFormProps {
  value: UnitsValue;
  onChange: (patch: Partial<UnitsValue>) => void;
}

export function UnitsForm({ value, onChange }: UnitsFormProps) {
  const { space } = useTheme();
  return (
    <View style={{ gap: space.xl }} testID="units-form">
      <View style={{ gap: space.sm }}>
        <Text variant="headline">{t('settings.units.measure')}</Text>
        <SegmentedControl
          label={t('settings.units.measure')}
          accessibilityHint={t('settings.units.measure.help')}
          testID="units-system"
          value={value.unitSystem}
          onChange={(unitSystem) => {
            haptic('selection');
            onChange({ unitSystem });
          }}
          segments={[
            {
              value: 'metric',
              label: t('onboard.units.metric'),
              accessibilityLabel: t('onboard.units.metric.spoken'),
            },
            {
              value: 'us',
              label: t('onboard.units.us'),
              accessibilityLabel: t('onboard.units.us.spoken'),
            },
          ]}
        />
        <Text variant="footnote" color="textSecondary">
          {t('settings.units.measure.help')}
        </Text>
      </View>
      <View style={{ gap: space.sm }}>
        <Text variant="headline">{t('settings.units.temp')}</Text>
        <SegmentedControl
          label={t('settings.units.temp')}
          accessibilityHint={t('settings.units.temp.help')}
          testID="units-temp"
          value={value.temperatureUnit}
          onChange={(temperatureUnit) => {
            haptic('selection');
            onChange({ temperatureUnit });
          }}
          segments={[
            { value: 'C', label: '°C', accessibilityLabel: t('settings.units.celsius') },
            { value: 'F', label: '°F', accessibilityLabel: t('settings.units.fahrenheit') },
          ]}
        />
        <Text variant="footnote" color="textSecondary">
          {t('settings.units.temp.help')}
        </Text>
      </View>
    </View>
  );
}
