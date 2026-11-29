import { Platform } from 'react-native';
import type { DiagnosticsDevice } from './build';

/**
 * Phone model and system version from React Native's own constants (no extra native module). iOS
 * reports only phone or pad here; the exact model needs `expo-device` if it is ever wanted.
 */
export function getDiagnosticsDevice(): DiagnosticsDevice {
  // `constants` is typed per platform; the fields read here exist on that platform only.
  const constants = Platform.constants as unknown as Record<string, unknown>;
  if (Platform.OS === 'ios') {
    return {
      os: 'ios',
      osVersion: String(Platform.Version),
      model:
        constants.interfaceIdiom === 'pad'
          ? 'iPad'
          : constants.interfaceIdiom === 'phone'
            ? 'iPhone'
            : 'unknown',
    };
  }
  return {
    os: 'android',
    osVersion: typeof constants.Release === 'string' ? constants.Release : String(Platform.Version),
    model: typeof constants.Model === 'string' ? constants.Model.replace(/\s+/g, '_') : 'unknown',
  };
}
