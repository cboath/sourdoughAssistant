/** SET-OVEN (DS-04 section 6). Steppers write 400 ms after the last tap. */
import { useState } from 'react';
import { View } from 'react-native';
import { t } from '../../../lib/i18n';
import { Stepper, Text } from '../../../ui/components';
import { haptic } from '../../../ui/haptics';
import { useAnnounce } from '../../../ui/hooks/useAnnounce';
import { useLocale } from '../../../ui/hooks/useLocale';
import { useTheme } from '../../../ui/theme';
import { useSettings } from '../../../state/settings';
import { gapSpoken, gapText, ovenExample, ovenExampleSpoken } from '../format';
import { useDebouncedSave } from '../hooks/useSaveSettings';
import { OvenCapacityField } from './OvenCapacityField';
import { Block, SettingsPage } from './SettingsPage';

export const REHEAT_GAP_MAX = 120;
export const REHEAT_GAP_STEP = 5;

export function OvenScreen() {
  const settings = useSettings((s) => s.settings);
  const { space } = useTheme();
  const { locale } = useLocale();
  const [local, setLocal] = useState(() =>
    settings ? { capacity: settings.ovenCapacity, gap: settings.reheatGapMin } : null,
  );
  const { schedule } = useDebouncedSave(400, () => {
    const saved = useSettings.getState().settings;
    if (saved) setLocal({ capacity: saved.ovenCapacity, gap: saved.reheatGapMin });
  });
  const example = local ? ovenExample(local.capacity, local.gap, locale) : null;
  // Announced in words ("10 minutes"), not as the display text.
  const spokenExample = local ? ovenExampleSpoken(local.capacity, local.gap, locale) : null;
  useAnnounce(spokenExample, 1000, true);
  if (!settings || !local) return null;

  return (
    <SettingsPage title={t('settings.oven.title')} testID="oven-screen">
      <Block>
        <Text color="textSecondary">{t('settings.oven.intro')}</Text>
        <OvenCapacityField
          value={local.capacity}
          onChange={(capacity) => {
            setLocal({ ...local, capacity });
            schedule({ ovenCapacity: capacity });
          }}
        />
        <View style={{ gap: space.sm }}>
          <Text variant="headline">{t('settings.oven.gap')}</Text>
          <Stepper
            label={t('settings.oven.gap')}
            value={local.gap}
            min={0}
            max={REHEAT_GAP_MAX}
            step={REHEAT_GAP_STEP}
            formatValue={(n) => gapText(n, locale)}
            spokenValue={(n) => gapSpoken(n, locale)}
            onChange={(gap) => {
              haptic('selection');
              setLocal({ ...local, gap });
              schedule({ reheatGapMin: gap });
            }}
            testID="oven-gap-stepper"
          />
          <Text variant="footnote" color="textSecondary">
            {t('settings.oven.gap.help')}
          </Text>
        </View>
        <Text
          variant="callout"
          accessibilityLabel={spokenExample ?? undefined}
          testID="oven-example"
        >
          {example}
        </Text>
        <Text variant="footnote" color="textSecondary">
          {t('settings.oven.scope')}
        </Text>
      </Block>
    </SettingsPage>
  );
}
