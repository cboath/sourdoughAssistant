/** SETTINGS tab root (DS-04 section 4): every setting that shapes schedules, reminders and costs, plus the user's data. */
import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { getAppInfo } from '../../../lib/appInfo';
import { t } from '../../../lib/i18n';
import { href } from '../../../lib/nav';
import { useSettings } from '../../../state/settings';
import {
  ContentColumn,
  Icon,
  ListRow,
  SectionHeader,
  StatusTag,
  Text,
} from '../../../ui/components';
import { useLocale } from '../../../ui/hooks/useLocale';
import { useTheme } from '../../../ui/theme';
import { SettingsDataSection } from '../../backup/components/SettingsDataSection';
import { useDisplayContext } from '../../cost/hooks/useDisplayContext';
import {
  ovenSpoken,
  ovenSummary,
  pricingSummary,
  quietSpoken,
  quietSummary,
  unitsSummary,
} from '../format';
import { useSaveSettings } from '../hooks/useSaveSettings';
import { useReminderStatus } from '../hooks/useReminderStatus';
import type { ReminderState } from '../rows';

const go = (page: string) => href(`/settings/${page}`);

function reminderRow(state: ReminderState, headsUpMin: number) {
  switch (state) {
    case 'on':
      return {
        value:
          headsUpMin > 0
            ? t('settings.reminders.on', { min: headsUpMin })
            : t('settings.reminders.onNoHeadsUp'),
        spoken:
          headsUpMin > 0
            ? t('settings.reminders.on.spoken', { min: headsUpMin })
            : t('settings.reminders.onNoHeadsUp'),
      };
    case 'late':
      return {
        value: t('settings.reminders.onNoHeadsUp'),
        tag: <StatusTag variant="remindersOff" text={t('settings.reminders.late')} />,
        spoken: t('settings.reminders.late.spoken'),
      };
    case 'off':
      return {
        tag: <StatusTag variant="remindersOff" text={t('settings.off')} />,
        spoken: t('settings.off'),
      };
    case 'unset':
      return {
        value: t('settings.reminders.notSetUp'),
        spoken: t('settings.reminders.notSetUp'),
      };
    default:
      return {};
  }
}

export function SettingsScreen() {
  const router = useRouter();
  const { space } = useTheme();
  const { locale } = useLocale();
  const { currency } = useDisplayContext();
  const settings = useSettings((s) => s.settings);
  const save = useSaveSettings();
  const reminders = useReminderStatus();
  if (!settings) return null;

  const rem = reminderRow(reminders, settings.headsUpMin);
  const units = unitsSummary(settings);
  const quiet = quietSummary(settings, locale);
  const oven = ovenSummary(settings, locale);
  const pricing = pricingSummary(settings, currency, locale);
  const version = getAppInfo().version;
  const lead = (name: Parameters<typeof Icon>[0]['name']) => (
    <Icon name={name} color="textSecondary" />
  );

  return (
    <ScrollView
      testID="settings-screen"
      contentContainerStyle={{ paddingBottom: space.xxl }}
      contentInsetAdjustmentBehavior="automatic"
    >
      <SectionHeader title={t('settings.section.baking')} />
      <ListRow
        variant="navigation"
        leading={lead('straighten')}
        title={t('settings.units')}
        value={units}
        accessibilityLabel={`${t('settings.units')}, ${unitsSummary(settings, true)}`}
        onPress={() => router.push(go('units'))}
        divider="inset"
        testID="settings-units"
      />
      <ListRow
        variant="navigation"
        leading={lead('moon')}
        title={t('settings.quiet')}
        value={quiet}
        accessibilityLabel={`${t('settings.quiet')}, ${quietSpoken(settings, locale)}`}
        onPress={() => router.push(go('quiet-hours'))}
        divider="inset"
        testID="settings-quiet"
      />
      <ListRow
        variant="navigation"
        leading={lead('oven')}
        title={t('settings.oven')}
        value={oven}
        accessibilityLabel={`${t('settings.oven')}, ${ovenSpoken(settings, locale)}`}
        onPress={() => router.push(go('oven'))}
        testID="settings-oven"
      />

      <SectionHeader title={t('settings.section.duringBake')} />
      <ListRow
        variant="navigation"
        leading={lead('bell')}
        title={t('settings.reminders')}
        value={rem.value}
        trailing={rem.tag}
        accessibilityLabel={`${t('settings.reminders')}${rem.spoken ? `, ${rem.spoken}` : ''}`}
        onPress={() => router.push(go('reminders'))}
        divider="inset"
        testID="settings-reminders"
      />
      <ListRow
        variant="toggle"
        leading={lead('lightMode')}
        title={t('settings.keepAwake')}
        subtitle={t('settings.keepAwake.sub')}
        accessibilityLabel={t('settings.keepAwake.label')}
        checked={settings.keepAwakeDefault}
        onCheckedChange={(next) => void save({ keepAwakeDefault: next })}
        testID="settings-keep-awake"
      />

      <SectionHeader title={t('settings.section.cost')} />
      <ListRow
        variant="navigation"
        leading={lead('tag')}
        title={t('settings.pricing')}
        value={pricing}
        onPress={() => router.push(go('cost'))}
        testID="settings-pricing"
      />

      <SettingsDataSection />

      <SectionHeader title={t('settings.section.about')} />
      <ListRow
        variant="navigation"
        leading={lead('info')}
        title={t('settings.about')}
        value={t('settings.about.version', { version })}
        onPress={() => router.push(go('about'))}
        testID="settings-about"
      />

      <View>
        <ContentColumn style={{ paddingTop: space.xl }}>
          <Text variant="footnote" color="textSecondary" style={{ textAlign: 'center' }}>
            {t('settings.footer')}
          </Text>
        </ContentColumn>
      </View>
    </ScrollView>
  );
}
