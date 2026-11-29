import type { ErrorBoundaryProps } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useDiagnosticsSheet } from '../../features/diagnostics/useDiagnosticsSheet';
import { logger } from '../../lib/logger';
import { t } from '../../lib/i18n';
import { ThemeProvider, useTheme } from '../theme';
import { EmptyState } from './EmptyState';

function Body({ error, retry }: ErrorBoundaryProps) {
  const { color } = useTheme();
  const diagnostics = useDiagnosticsSheet();
  // Once per error: re-renders (opening the diagnostics sheet) must not add entries (SEC-RN10-03).
  useEffect(() => {
    logger.error('route.error_boundary', error);
  }, [error]);
  return (
    <View style={{ flex: 1, backgroundColor: color.background }} testID="route-error">
      <EmptyState
        variant="error"
        title={t('startup.title')}
        action={{ label: t('common.tryAgain'), onPress: () => void retry() }}
        secondaryAction={{ label: t('common.shareDiagnostics'), onPress: diagnostics.open }}
      />
      {diagnostics.sheet}
    </View>
  );
}

/** Export as `ErrorBoundary` from layouts. Brings its own providers because it replaces the subtree. */
export function RouteErrorBoundary(props: ErrorBoundaryProps) {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <Body {...props} />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
