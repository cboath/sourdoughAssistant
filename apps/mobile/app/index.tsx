import { Redirect } from 'expo-router';
import { rootTarget } from '../src/features/onboarding/redirect';
import { useSettings } from '../src/state/settings';

// Onboarding shows until it has been completed or skipped (DS-04 section 1). A restore sets
// `onboardingCompletedAt`, so a restored phone goes straight to Bakes.
export default function Index() {
  const settings = useSettings((s) => s.settings);
  return <Redirect href={rootTarget(settings)} />;
}
