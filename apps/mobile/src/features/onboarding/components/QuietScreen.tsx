/** ONBOARD-QUIET, step 2 (DS-04 section 3.1). Same form as SET-QUIET, written on Continue. */
import { useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, findNodeHandle, View } from 'react-native';
import { t } from '../../../lib/i18n';
import { useSettings } from '../../../state/settings';
import { haptic } from '../../../ui/haptics';
import {
  QuietHoursForm,
  quietError,
  type QuietValue,
} from '../../settings/components/QuietHoursForm';
import { onboardingRoutes } from '../keys';
import { useOnboardingActions } from '../useOnboardingActions';
import { OnboardingFrame } from './OnboardingFrame';

export function QuietScreen() {
  const settings = useSettings((s) => s.settings);
  const actions = useOnboardingActions();
  const [draft, setDraft] = useState<QuietValue | null>(() =>
    settings
      ? {
          quietHoursEnabled: settings.quietHoursEnabled,
          quietStartMin: settings.quietStartMin,
          quietEndMin: settings.quietEndMin,
        }
      : null,
  );
  const toRef = useRef<ComponentRef<typeof View>>(null);
  if (!draft) return null;

  // An invalid window (From equals To) shows its error and doesn't advance (DS-04 section 3.3).
  const invalid = draft.quietHoursEnabled && quietError(draft) !== undefined;
  return (
    <OnboardingFrame
      step={2}
      title={t('onboard.quiet.title')}
      body={t('onboard.quiet.body')}
      continueLabel={t('onboard.continue')}
      continueBusy={actions.busy}
      onContinue={() => {
        if (!invalid) {
          void actions.next(draft, onboardingRoutes.oven);
          return;
        }
        // A failed Continue buzzes, says why and moves focus to the "To" field (DR3-10).
        haptic('warning');
        AccessibilityInfo.announceForAccessibility(t('val.quiet.same'));
        const node = toRef.current ? findNodeHandle(toRef.current) : null;
        if (node) AccessibilityInfo.setAccessibilityFocus(node);
      }}
      skip={{ label: t('onboard.skip'), onPress: () => void actions.skip() }}
      testID="onboard-quiet"
    >
      <QuietHoursForm
        value={draft}
        toRef={toRef}
        onChange={(patch) => setDraft({ ...draft, ...patch })}
      />
    </OnboardingFrame>
  );
}
