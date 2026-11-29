/** Quiet-hours switch, From and To fields and the window summary (DS-04 section 5.1). Controlled. */
import type { ComponentRef, Ref } from 'react';
import { Pressable, Switch, View } from 'react-native';
import type { Settings } from '../../../db/types';
import { t } from '../../../lib/i18n';
import { Text, TimeField } from '../../../ui/components';
import { useFocusRing } from '../../../ui/hooks/useFocusRing';
import { useAnnounce } from '../../../ui/hooks/useAnnounce';
import { useLocale } from '../../../ui/hooks/useLocale';
import { useTheme } from '../../../ui/theme';
import { quietWindowSpoken, quietWindowText } from '../format';

export type QuietValue = Pick<Settings, 'quietHoursEnabled' | 'quietStartMin' | 'quietEndMin'>;

export interface QuietHoursFormProps {
  /** Focus target for a failed submit (onboarding Continue). */
  toRef?: Ref<ComponentRef<typeof View>>;
  value: QuietValue;
  onChange: (patch: Partial<QuietValue>) => void;
}

/** From equals To is the only invalid pair; `to < from` means overnight (DS-04 section 5.3). */
export const quietError = (v: Pick<QuietValue, 'quietStartMin' | 'quietEndMin'>) =>
  v.quietStartMin === v.quietEndMin ? t('val.quiet.same') : undefined;

export function QuietHoursForm({ value, onChange, toRef }: QuietHoursFormProps) {
  const { space, size, color } = useTheme();
  const focus = useFocusRing();
  const { locale } = useLocale();
  const error = quietError(value);
  const summary = error ? null : quietWindowText(value.quietStartMin, value.quietEndMin, locale);
  const spoken = error ? null : quietWindowSpoken(value.quietStartMin, value.quietEndMin, locale);
  // The summary line is a live region (announced explicitly: iOS ignores the prop).
  useAnnounce(value.quietHoursEnabled ? spoken : null, 1000, true);

  return (
    <View testID="quiet-form">
      {/* Sits in the page's padded column, so it is a plain row, not a full-width ListRow (DR3-13). */}
      <Pressable
        accessibilityRole="switch"
        accessibilityLabel={t('settings.quiet.toggle')}
        accessibilityState={{ checked: value.quietHoursEnabled }}
        onPress={() => onChange({ quietHoursEnabled: !value.quietHoursEnabled })}
        {...focus.handlers}
        style={[
          {
            minHeight: size.touchMin,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: space.md,
          },
          focus.style,
        ]}
        testID="quiet-toggle"
      >
        <Text style={{ flex: 1 }}>{t('settings.quiet.toggle')}</Text>
        <Switch
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          value={value.quietHoursEnabled}
          onValueChange={(quietHoursEnabled) => onChange({ quietHoursEnabled })}
          trackColor={{ true: color.accent, false: color.borderStrong }}
          thumbColor={color.surface}
        />
      </Pressable>
      {value.quietHoursEnabled ? (
        <View style={{ gap: space.lg, paddingTop: space.lg }}>
          <TimeField
            label={t('settings.quiet.from')}
            value={value.quietStartMin}
            onChange={(quietStartMin) => onChange({ quietStartMin })}
            testID="quiet-from"
          />
          <TimeField
            ref={toRef}
            label={t('settings.quiet.to')}
            value={value.quietEndMin}
            error={error}
            onChange={(quietEndMin) => onChange({ quietEndMin })}
            testID="quiet-to"
          />
          {summary ? (
            <Text variant="callout" accessibilityLabel={spoken ?? undefined} testID="quiet-summary">
              {summary}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
