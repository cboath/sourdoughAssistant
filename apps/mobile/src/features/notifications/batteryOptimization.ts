/**
 * Android battery-optimization seam for SET-REMINDERS (DS-04 section 8.1 item 2).
 *
 * NATIVE HANDOFF (android-engineer, AN-01): `getBatteryOptimizationStatus` needs
 * `PowerManager.isIgnoringBatteryOptimizations(packageName)`, which Expo modules don't expose.
 * Until a module provides it the status is `unknown` and the screen shows the row without a value.
 * Opening the system page uses `Linking.sendIntent`, which needs no native code.
 */
import { Linking, Platform } from 'react-native';
import { logger } from '../../lib/logger';

export type BatteryOptimizationStatus = 'restricted' | 'unrestricted' | 'unknown';

export interface BatteryOptimizationModule {
  /** True when the app is exempt from battery optimization. */
  isIgnoringBatteryOptimizations(): Promise<boolean>;
}

/** Set by the native module once AN-01 provides it. */
let nativeModule: BatteryOptimizationModule | null = null;
export function setBatteryOptimizationModule(module: BatteryOptimizationModule | null): void {
  nativeModule = module;
}

export async function getBatteryOptimizationStatus(): Promise<BatteryOptimizationStatus> {
  if (Platform.OS !== 'android' || !nativeModule) return 'unknown';
  try {
    return (await nativeModule.isIgnoringBatteryOptimizations()) ? 'unrestricted' : 'restricted';
  } catch (error) {
    logger.error('notif.battery_status_failed', error);
    return 'unknown';
  }
}

export async function openBatteryOptimizationSettings(): Promise<void> {
  try {
    await Linking.sendIntent('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS');
  } catch (error) {
    logger.error('notif.battery_settings_failed', error);
    await Linking.openSettings().catch(() => undefined);
  }
}

export type Manufacturer = 'samsung' | 'xiaomi' | 'oneplus' | 'huawei' | 'google' | 'other';

/** `Platform.constants.Manufacturer` to one of the bundled tip sets. */
export function manufacturerGroup(raw: string | undefined): Manufacturer {
  const m = (raw ?? '').toLowerCase();
  if (m.includes('samsung')) return 'samsung';
  if (/xiaomi|redmi|poco/.test(m)) return 'xiaomi';
  if (/oneplus|oppo|realme/.test(m)) return 'oneplus';
  if (/huawei|honor/.test(m)) return 'huawei';
  if (m.includes('google')) return 'google';
  return 'other';
}
