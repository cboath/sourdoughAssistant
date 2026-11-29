/** ONBOARD-OVEN, step 3 (DS-04 section 3.2). The reheat gap is left to Settings. */
import { useState } from 'react';
import { t } from '../../../lib/i18n';
import { useSettings } from '../../../state/settings';
import { OvenCapacityField } from '../../settings/components/OvenCapacityField';
import { useOnboardingActions } from '../useOnboardingActions';
import { OnboardingFrame } from './OnboardingFrame';

export function OnboardOvenScreen() {
  const settings = useSettings((s) => s.settings);
  const actions = useOnboardingActions();
  const [capacity, setCapacity] = useState<number | null>(settings?.ovenCapacity ?? null);
  if (capacity === null) return null;

  return (
    <OnboardingFrame
      step={3}
      title={t('onboard.oven.title')}
      body={t('onboard.oven.body')}
      continueLabel={t('onboard.finish')}
      continueBusy={actions.busy}
      onContinue={() => void actions.finish({ ovenCapacity: capacity })}
      testID="onboard-oven"
    >
      <OvenCapacityField value={capacity} onChange={setCapacity} />
    </OnboardingFrame>
  );
}
