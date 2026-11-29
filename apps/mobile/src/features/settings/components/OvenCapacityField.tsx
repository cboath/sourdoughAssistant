/** "Loaves per oven load" stepper with its helper (DS-04 sections 3.2 and 6.1). Controlled. */
import { View } from 'react-native';
import { tp } from '../../../lib/i18n';
import { t } from '../../../lib/i18n';
import { Stepper, Text } from '../../../ui/components';
import { haptic } from '../../../ui/haptics';
import { useTheme } from '../../../ui/theme';

export const OVEN_CAPACITY_MAX = 12;

export interface OvenCapacityFieldProps {
  value: number;
  onChange: (next: number) => void;
}

export function OvenCapacityField({ value, onChange }: OvenCapacityFieldProps) {
  const { space } = useTheme();
  return (
    <View style={{ gap: space.sm }} testID="oven-capacity">
      <Text variant="headline">{t('settings.oven.capacity')}</Text>
      <Stepper
        label={t('settings.oven.capacity')}
        value={value}
        min={1}
        max={OVEN_CAPACITY_MAX}
        formatValue={(n) => tp('settings.oven.capacity.value', n)}
        onChange={(next) => {
          haptic('selection');
          onChange(next);
        }}
        testID="oven-capacity-stepper"
      />
      <Text variant="footnote" color="textSecondary">
        {t('settings.oven.capacity.help')}
      </Text>
    </View>
  );
}
