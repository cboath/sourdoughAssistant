/** ONBOARD-WELCOME, step 1 (DS-04 section 2): welcome, units, and the way in for a backup. */
import { useCallback, useMemo, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { BackHandler, View } from 'react-native';
import { getDeviceLocaleDefaults } from '../../../lib/deviceLocale';
import { t } from '../../../lib/i18n';
import { useSettings } from '../../../state/settings';
import { Button, Text } from '../../../ui/components';
import { useTheme } from '../../../ui/theme';
import { useStartImport } from '../../backup/hooks';
import { AppGlyph } from '../../settings/components/AppGlyph';
import { UnitsForm, type UnitsValue } from '../../settings/components/UnitsForm';
import { onboardingRoutes } from '../keys';
import { useOnboardingActions } from '../useOnboardingActions';
import { OnboardingFrame } from './OnboardingFrame';

export function WelcomeScreen() {
  const { space } = useTheme();
  const settings = useSettings((s) => s.settings);
  const actions = useOnboardingActions();
  const restore = useStartImport('restore');
  const [draft, setDraft] = useState<UnitsValue | null>(() =>
    settings
      ? { unitSystem: settings.unitSystem, temperatureUnit: settings.temperatureUnit }
      : null,
  );
  // The "suggested from your region" note shows only while both values are what the region
  // suggests: it goes away once either changes, and never shows for values confirmed earlier
  // (QA06-RN10-04).
  const suggestion = useMemo(() => getDeviceLocaleDefaults(), []);
  const [touched, setTouched] = useState(false);
  // Step 1 has nothing behind it: Back leaves the app, and onboarding shows again next launch
  // (DS-04 section 1.4). Without this, the stack under it could land on the tabs unfinished.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        BackHandler.exitApp();
        return true;
      });
      return () => subscription.remove();
    }, []),
  );
  if (!draft) return null;

  return (
    <OnboardingFrame
      step={1}
      title={t('onboard.welcome.title')}
      body={t('onboard.welcome.body')}
      hero={
        <View style={{ alignItems: 'center', paddingBottom: space.md }}>
          <AppGlyph />
        </View>
      }
      continueLabel={t('onboard.continue')}
      continueBusy={actions.busy}
      onContinue={() => void actions.next(draft, onboardingRoutes.quiet)}
      skip={{ label: t('onboard.skipSetup'), onPress: () => void actions.skip() }}
      testID="onboard-welcome"
    >
      <Text variant="title3" heading>
        {t('onboard.units.heading')}
      </Text>
      <UnitsForm
        value={draft}
        onChange={(patch) => {
          setTouched(true);
          setDraft({ ...draft, ...patch });
        }}
      />
      {!touched &&
      draft.unitSystem === suggestion.unitSystem &&
      draft.temperatureUnit === suggestion.temperatureUnit ? (
        <Text variant="footnote" color="textSecondary" testID="onboard-suggested">
          {t('onboard.units.suggested')}
        </Text>
      ) : null}
      <View style={{ alignItems: 'center' }}>
        <Button
          variant="text"
          leadingIcon="restore"
          label={t('onboard.restore')}
          loading={restore.busy}
          onPress={() => void restore.start()}
          testID="onboard-restore"
        />
      </View>
    </OnboardingFrame>
  );
}
