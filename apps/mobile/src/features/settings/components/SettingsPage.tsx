/** Shared frame of the SET-* sub-screens: header title, scroll, centered column (DS-04 section 0.3). */
import { Stack } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { ContentColumn } from '../../../ui/components';
import { useTheme } from '../../../ui/theme';

export function SettingsPage({
  title,
  children,
  testID,
}: {
  title: string;
  children: ReactNode;
  testID?: string;
}) {
  const { space } = useTheme();
  return (
    <>
      <Stack.Screen options={{ title }} />
      <ScrollView
        testID={testID}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: space.xxl }}
      >
        <View style={{ paddingTop: space.lg, gap: space.xl }}>{children}</View>
      </ScrollView>
    </>
  );
}

/** Padded, centered block for the text and fields of a settings page (list rows go outside it). */
export function Block({ children, gap }: { children: ReactNode; gap?: number }) {
  const { space } = useTheme();
  return <ContentColumn style={{ gap: gap ?? space.xl }}>{children}</ContentColumn>;
}
