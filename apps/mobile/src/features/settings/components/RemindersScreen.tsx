/** SET-REMINDERS (DS-04 section 8): permission status, delivery health, heads-up, test reminder. */
import { useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { t, type MessageKey } from '../../../lib/i18n';
import { showSnackbar } from '../../../state/snackbar';
import { useSettings } from '../../../state/settings';
import { Button, Card, Icon, ListRow, SectionHeader, Text } from '../../../ui/components';
import type { IconName } from '../../../ui/components/Icon';
import { haptic } from '../../../ui/haptics';
import { useAnnounce } from '../../../ui/hooks/useAnnounce';
import { useTheme } from '../../../ui/theme';
import type { ColorTokens } from '../../../ui/theme/tokens';
import {
  getBatteryOptimizationStatus,
  manufacturerGroup,
  openBatteryOptimizationSettings,
  type BatteryOptimizationStatus,
} from '../../notifications/batteryOptimization';
import { getNotificationService } from '../../notifications/instance';
import {
  openAppSettings,
  requestExactAlarm,
  turnOnReminders,
} from '../../notifications/permissions';
import { usePermissions } from '../../notifications/store';
import { HEADS_UP_OPTIONS, headsUpLabel, headsUpSpoken } from '../format';
import { useSaveSettings } from '../hooks/useSaveSettings';
import { useReminderStatus } from '../hooks/useReminderStatus';
import type { ReminderState } from '../rows';
import { Block, SettingsPage } from './SettingsPage';

interface CardCopy {
  icon: IconName;
  tone: keyof ColorTokens;
  title: string;
  body: string;
  action?: { label: string; run: () => void };
}

function cardFor(state: ReminderState): CardCopy | null {
  switch (state) {
    case 'on':
      return {
        icon: 'bellActive',
        tone: 'success',
        title: t('rem.status.on'),
        body: t('rem.status.on.body'),
      };
    case 'late':
      return {
        icon: 'alarm',
        tone: 'warning',
        title: t('rem.status.late'),
        body: t('rem.status.late.body'),
        action: { label: t('rem.allowAlarms'), run: () => void requestExactAlarm() },
      };
    case 'off':
      return {
        icon: 'bellOff',
        tone: 'warning',
        title: t('rem.status.off'),
        body: t('rem.status.off.body'),
        action: { label: t('rem.openSettings'), run: () => void openAppSettings() },
      };
    case 'unset':
      return {
        icon: 'bell',
        tone: 'textSecondary',
        title: t('rem.status.unset'),
        body: t('rem.status.unset.body'),
        action: { label: t('rem.turnOn'), run: () => void turnOnReminders() },
      };
    default:
      return null;
  }
}

function DeliverySection({
  exactAlarm,
}: {
  exactAlarm: 'granted' | 'denied' | 'unknown' | 'notApplicable';
}) {
  const { space } = useTheme();
  const [battery, setBattery] = useState<BatteryOptimizationStatus>('unknown');
  const [tipsOpen, setTipsOpen] = useState(false);
  useEffect(() => {
    void getBatteryOptimizationStatus().then(setBattery);
  }, []);
  // `Manufacturer` exists in the Android constants only.
  const manufacturer = (Platform.constants as unknown as { Manufacturer?: string }).Manufacturer;
  const group = manufacturerGroup(manufacturer);
  const tipsTitle =
    group === 'other'
      ? t('rem.battery.tipsOther')
      : t('rem.battery.tips', { brand: t(`rem.brand.${group}` as MessageKey) });
  return (
    <View testID="rem-delivery">
      <SectionHeader title={t('rem.delivery')} />
      <ListRow
        variant="value"
        title={t('rem.alarms')}
        // No value until the first read: "Not allowed" would be a guess (DR3-19).
        value={
          exactAlarm === 'unknown'
            ? undefined
            : exactAlarm === 'granted'
              ? t('rem.allowed')
              : t('rem.notAllowed')
        }
        onPress={() => void requestExactAlarm()}
        testID="rem-alarms"
      />
      <ListRow
        variant="value"
        title={t('rem.battery')}
        value={
          battery === 'unknown'
            ? undefined
            : battery === 'restricted'
              ? t('rem.battery.restricted')
              : t('rem.battery.unrestricted')
        }
        subtitle={battery === 'unrestricted' ? undefined : t('rem.battery.on')}
        onPress={() => void openBatteryOptimizationSettings()}
        testID="rem-battery"
      />
      <ListRow
        variant="value"
        title={tipsTitle}
        expanded={tipsOpen}
        trailing={<Icon name={tipsOpen ? 'chevronUp' : 'chevronDown'} color="textSecondary" />}
        accessibilityLabel={tipsTitle}
        onPress={() => setTipsOpen((v) => !v)}
        testID="rem-tips-toggle"
      />
      {tipsOpen ? (
        <Block gap={space.sm}>
          <Text testID="rem-tips">{t(`rem.tips.${group}`)}</Text>
        </Block>
      ) : null}
    </View>
  );
}

export function RemindersScreen() {
  const { space, size } = useTheme();
  const settings = useSettings((s) => s.settings);
  const save = useSaveSettings();
  const exactAlarm = usePermissions((s) => s.exactAlarm);
  // Turning reminders on shows "Reminders on." and says it; the title change would be a second
  // announcement for the same event, so it is muted until the state moves away again (DR3-29).
  const [muteTitle, setMuteTitle] = useState(false);
  const state = useReminderStatus(() => {
    setMuteTitle(true);
    showSnackbar({ message: t('rem.nowOn') });
  });
  const testing = useRef(false);
  const [testingShown, setTestingShown] = useState(false);
  const card = cardFor(state);
  useEffect(() => {
    if (state !== 'on' && state !== 'late') setMuteTitle(false);
  }, [state]);
  // The title change after returning from system settings is announced once. A short debounce
  // gives the mute above time to cancel it when the snackbar says the same thing.
  useAnnounce(muteTitle ? null : card?.title, 400, true, 'debounce');
  if (!settings) return null;

  const granted = state === 'on' || state === 'late';
  const sendTest = async () => {
    // A ref, not state: two taps in one frame must not schedule two reminders (SEC-RN10-05).
    if (testing.current) return;
    testing.current = true;
    setTestingShown(true);
    let ok = false;
    try {
      ok = (await getNotificationService()?.scheduleTestReminder()) ?? false;
    } finally {
      testing.current = false;
      setTestingShown(false);
    }
    haptic(ok ? 'success' : 'warning');
    showSnackbar({ message: t(ok ? 'rem.test.sent' : 'rem.test.failed') });
  };

  return (
    <SettingsPage title={t('rem.title')} testID="reminders-screen">
      {card ? (
        <Block>
          <Card testID="rem-status">
            <View style={{ gap: space.md }}>
              <View
                accessible
                accessibilityLabel={`${card.title}. ${card.body}`}
                style={{ gap: space.sm }}
              >
                <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
                  <Icon name={card.icon} size={size.iconLg} color={card.tone} />
                  <Text variant="title3" heading style={{ flex: 1 }}>
                    {card.title}
                  </Text>
                </View>
                <Text variant="callout" color="textSecondary">
                  {card.body}
                </Text>
              </View>
              {card.action ? (
                <Button
                  variant="tonal"
                  label={card.action.label}
                  onPress={card.action.run}
                  testID="rem-status-action"
                />
              ) : null}
            </View>
          </Card>
        </Block>
      ) : null}

      {Platform.OS === 'android' ? <DeliverySection exactAlarm={exactAlarm} /> : null}
      {Platform.OS === 'ios' ? (
        <Block>
          <Text variant="footnote" color="textSecondary" testID="rem-ios-focus">
            {t('rem.ios.focus')}
          </Text>
        </Block>
      ) : null}

      <View>
        <View accessibilityRole="radiogroup" accessibilityLabel={t('rem.headsUp')}>
          <SectionHeader title={t('rem.headsUp')} />
          {HEADS_UP_OPTIONS.map((min) => (
            <ListRow
              key={min}
              variant="selectable"
              selectionMode="single"
              title={headsUpLabel(min)}
              accessibilityLabel={headsUpSpoken(min)}
              checked={settings.headsUpMin === min}
              onPress={() => {
                if (settings.headsUpMin === min) return;
                haptic('selection');
                void save({ headsUpMin: min });
              }}
              divider={min === HEADS_UP_OPTIONS[HEADS_UP_OPTIONS.length - 1] ? 'none' : 'inset'}
              testID={`headsup-${min}`}
            />
          ))}
        </View>
        <View style={{ paddingTop: space.sm }}>
          <Block gap={space.xs}>
            <Text variant="footnote" color="textSecondary">
              {t('rem.headsUp.help')}
            </Text>
            <Text variant="footnote" color="textSecondary">
              {t('rem.headsUp.scope')}
            </Text>
          </Block>
        </View>
      </View>

      <View>
        <SectionHeader title={t('rem.check')} />
        <Block>
          <Button
            variant="outline"
            label={t('rem.test')}
            disabled={!granted}
            loading={testingShown}
            accessibilityHint={granted ? undefined : t('rem.test.disabledHint')}
            onPress={() => void sendTest()}
            testID="rem-test"
          />
        </Block>
      </View>
    </SettingsPage>
  );
}
