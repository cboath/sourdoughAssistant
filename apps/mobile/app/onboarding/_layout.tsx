import { Stack } from 'expo-router';
import { Platform } from 'react-native';
import { RouteErrorBoundary } from '../../src/ui/components/RouteErrorBoundary';
import { useStackScreenOptions } from '../../src/ui/navigation';

export { RouteErrorBoundary as ErrorBoundary };

// Step 1 has no header; steps 2 and 3 show a back control only (DS-04 section 1.3).
export default function OnboardingLayout() {
  const options = useStackScreenOptions();
  return (
    <Stack
      screenOptions={{
        ...options,
        title: '',
        // iOS: a transparent bar with just the back chevron on steps 2 and 3 (DS-04 section 1.3).
        headerTransparent: Platform.OS === 'ios',
        headerShadowVisible: false,
        headerBackButtonDisplayMode: 'minimal',
      }}
    />
  );
}
