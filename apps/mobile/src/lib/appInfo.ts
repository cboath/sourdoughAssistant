/** App version, build and platform from the Expo config. Imports native modules, so tests mock it. */
import Constants from 'expo-constants';
import { Platform } from 'react-native';

export interface AppInfo {
  version: string;
  /** Empty until the stores assign build numbers. */
  build: string;
  platform: 'ios' | 'android';
}

export function getAppInfo(): AppInfo {
  const config = Constants.expoConfig;
  const platform = Platform.OS === 'ios' ? 'ios' : 'android';
  return {
    version: config?.version ?? '0.0.0',
    build: String(
      (platform === 'ios' ? config?.ios?.buildNumber : config?.android?.versionCode) ?? '',
    ),
    platform,
  };
}
