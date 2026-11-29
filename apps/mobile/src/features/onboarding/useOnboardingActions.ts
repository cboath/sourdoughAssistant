import { useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import type { SettingsPatch } from '../../db/types';
import { clock } from '../../lib/clock';
import { leaveTo } from '../../lib/nav';
import { haptic } from '../../ui/haptics';
import { useSaveSettings } from '../settings/hooks/useSaveSettings';
import { onboardingRoutes } from './keys';

/**
 * The writes of DS-04 section 1.2. `next` saves the step's values, then goes to the next step;
 * `finish` saves them together with `onboardingCompletedAt`; `skip` writes only the completion
 * time, so values already confirmed with Continue stay and nothing is written over them. A failed
 * write keeps the user on the step with a Retry snackbar.
 */
export function useOnboardingActions() {
  const router = useRouter();
  const save = useSaveSettings();
  // One step action at a time: a second tap while the first is writing does nothing, so Continue
  // can't push a step twice (QA06-RN10-02). `busy` drives the button's spinner.
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const once = useCallback(async (action: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await action();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, []);

  const completionPatch = useCallback(
    (): SettingsPatch => ({ onboardingCompletedAt: new Date(clock.now()).toISOString() }),
    [],
  );

  const next = useCallback(
    (patch: SettingsPatch, to: (typeof onboardingRoutes)[keyof typeof onboardingRoutes]) =>
      once(async () => {
        if (await save(patch)) router.push(to);
      }),
    [once, router, save],
  );

  const finish = useCallback(
    (patch: SettingsPatch = {}) =>
      once(async () => {
        if (await save({ ...patch, ...completionPatch() })) {
          haptic('success');
          leaveTo(router, onboardingRoutes.home);
        }
      }),
    [completionPatch, once, router, save],
  );

  const skip = useCallback(
    () =>
      once(async () => {
        if (await save(completionPatch())) leaveTo(router, onboardingRoutes.home);
      }),
    [completionPatch, once, router, save],
  );

  return { next, finish, skip, busy };
}
