import type { Href } from 'expo-router';
import type { Settings } from '../../db/types';
import { href } from '../../lib/nav';

export const ONBOARDING_ROUTE = href('/onboarding');
export const HOME_ROUTE = href('/bakes');

/**
 * Where the app root goes (DS-04 section 1): onboarding until `onboardingCompletedAt` is set, then
 * Bakes. A restore keeps the backup's value or sets it to now, so a restored phone never loops back.
 * Settings are hydrated before any route renders, so `null` only happens in tests; it goes home.
 */
export function rootTarget(settings: Pick<Settings, 'onboardingCompletedAt'> | null): Href {
  return settings && settings.onboardingCompletedAt === null ? ONBOARDING_ROUTE : HOME_ROUTE;
}
