import DateTimePicker, {
  DateTimePickerAndroid,
  type DateTimePickerChangeEvent,
} from '@react-native-community/datetimepicker';
import { useRef, useState, type ComponentRef, type Ref } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { hourCycleOption } from '../../lib/hourCycle';
import { t } from '../../lib/i18n';
import {
  formatTimeOfDay,
  localDateToMinutes,
  minutesToLocalDate,
  spokenTimeOfDay,
} from '../../lib/timeOfDay';
import { useFocusRing } from '../hooks/useFocusRing';
import { useLocale } from '../hooks/useLocale';
import { useTheme } from '../theme';
import { Button } from './Button';
import { Icon } from './Icon';
import { Sheet } from './Sheet';
import { Text } from './Text';

export interface TimeFieldProps {
  /** React 19: `ref` is a regular prop (focus the field after a failed submit). */
  ref?: Ref<ComponentRef<typeof View>>;
  label: string;
  /** Minutes after midnight. */
  value: number;
  onChange: (minutes: number) => void;
  error?: string;
  disabled?: boolean;
  testID?: string;
}

/** Picker steps of 5 minutes (DS-04 section 5.1). */
const MINUTE_INTERVAL = 5;

/**
 * Time-only counterpart of `DateTimeField` (DS-04 section 5.1): the Android dialog opens
 * directly, iOS shows time wheels in a sheet with a Done button. The value is minutes after
 * midnight, shown in the locale's 12 or 24 hour style.
 */
export function TimeField({
  ref,
  label,
  value,
  onChange,
  error,
  disabled,
  testID,
}: TimeFieldProps) {
  const { color, space, radius, size } = useTheme();
  const { locale } = useLocale();
  const focus = useFocusRing();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Date | null>(null);
  // The pressable doubles as the sheet's opener, so focus returns to it after Done (DR3-17).
  const openerRef = useRef<ComponentRef<typeof View>>(null);
  const setRefs = (node: ComponentRef<typeof View> | null) => {
    openerRef.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  };
  const shown = formatTimeOfDay(value, locale);

  const begin = () => {
    const start = minutesToLocalDate(value);
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: start,
        mode: 'time',
        is24Hour: hourCycleOption().hourCycle === 'h23',
        minuteInterval: MINUTE_INTERVAL,
        onValueChange: (_event: DateTimePickerChangeEvent, date: Date) =>
          onChange(localDateToMinutes(date)),
      });
      return;
    }
    setDraft(start);
    setOpen(true);
  };

  return (
    <View testID={testID} style={{ gap: space.xs }}>
      <Text variant="subhead">{label}</Text>
      <Pressable
        ref={setRefs}
        accessibilityRole="button"
        accessibilityLabel={`${t('settings.quiet.field.spoken', {
          label,
          time: spokenTimeOfDay(value, locale),
        })}${error ? `, ${t('common.error', { message: error })}` : ''}`}
        accessibilityHint={t('settings.quiet.opens')}
        accessibilityState={{ disabled: !!disabled }}
        disabled={disabled}
        onPress={begin}
        {...focus.handlers}
        style={[
          {
            minHeight: size.touchMin,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: space.md,
            borderRadius: radius.sm,
            backgroundColor: color.surfaceSunken,
            borderWidth: error ? 2 : size.borderWidth,
            borderColor: error ? color.danger : color.borderStrong,
          },
          focus.style,
        ]}
      >
        <Text variant="body" numeric>
          {shown}
        </Text>
        <Icon name="clock" color="textSecondary" />
      </Pressable>
      {error ? (
        <View style={{ flexDirection: 'row', gap: space.xs, alignItems: 'center' }}>
          <Icon name="error" size={size.iconSm} color="danger" />
          <Text variant="footnote" color="danger" style={{ flexShrink: 1 }}>
            {error}
          </Text>
        </View>
      ) : null}
      {Platform.OS === 'ios' ? (
        <Sheet
          visible={open}
          onClose={() => setOpen(false)}
          title={label}
          openerRef={openerRef}
          closeLabel={t('common.cancel')}
        >
          {draft ? (
            <View style={{ padding: space.lg, gap: space.lg }}>
              <DateTimePicker
                testID="time-picker"
                value={draft}
                mode="time"
                display="spinner"
                minuteInterval={MINUTE_INTERVAL}
                is24Hour={hourCycleOption().hourCycle === 'h23'}
                accentColor={color.accent}
                onValueChange={(_event: DateTimePickerChangeEvent, date: Date) => setDraft(date)}
              />
              <Button
                size="lg"
                fullWidth
                label={t('common.done')}
                onPress={() => {
                  onChange(localDateToMinutes(draft));
                  setOpen(false);
                }}
              />
            </View>
          ) : null}
        </Sheet>
      ) : null}
    </View>
  );
}
