/** Routes of the onboarding stack (DS-04 section 0.1). */
import { href } from '../../lib/nav';

export const onboardingRoutes = {
  quiet: href('/onboarding/quiet-hours'),
  oven: href('/onboarding/oven'),
  home: href('/(tabs)/bakes'),
} as const;
