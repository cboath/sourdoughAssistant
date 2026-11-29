/** Shared layout of the three steps (DS-04 section 1.3): step label, title, body, form, footnote, pinned bar. */
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, type ComponentRef, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  findNodeHandle,
  ScrollView,
  View,
  useWindowDimensions,
} from 'react-native';
import { t } from '../../../lib/i18n';
import { BottomActionBar, Button, ContentColumn, Text } from '../../../ui/components';
import { leaveTo } from '../../../lib/nav';
import { useSettings } from '../../../state/settings';
import { useTheme } from '../../../ui/theme';
import { onboardingRoutes } from '../keys';

export interface OnboardingFrameProps {
  step: 1 | 2 | 3;
  title: string;
  body: string;
  children: ReactNode;
  /** Content above the step label (the glyph on step 1). */
  hero?: ReactNode;
  continueLabel: string;
  onContinue: () => void;
  continueBusy?: boolean;
  /** Step 3 has no Skip: Finish is the same thing with the value shown. */
  skip?: { label: string; onPress: () => void };
  testID?: string;
}

export const ONBOARDING_STEPS = 3;

export function OnboardingFrame({
  step,
  title,
  body,
  children,
  hero,
  continueLabel,
  onContinue,
  continueBusy,
  skip,
  testID,
}: OnboardingFrameProps) {
  const { space } = useTheme();
  const router = useRouter();
  const { height } = useWindowDimensions();
  // Onboarding that is already complete has nothing to show: if Back ever reveals a step after it
  // was finished (a stack with the tabs above it), leave again instead of showing the setup (DR3-02).
  // Read when focus arrives, not on every settings change, so Finish doesn't navigate twice.
  useFocusEffect(
    useCallback(() => {
      if (useSettings.getState().settings?.onboardingCompletedAt) {
        leaveTo(router, onboardingRoutes.home);
      }
    }, [router]),
  );
  const headingRef = useRef<ComponentRef<typeof View>>(null);
  const label = t('onboard.step', { n: step, total: ONBOARDING_STEPS });

  // Focus lands on the step label and title as one heading (DS-04 section 1.5).
  useEffect(() => {
    const timer = setTimeout(() => {
      const node = headingRef.current ? findNodeHandle(headingRef.current) : null;
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, 100);
    return () => clearTimeout(timer);
  }, []);

  return (
    <View style={{ flex: 1 }} testID={testID}>
      <Stack.Screen options={{ title: '', headerShown: step !== 1 }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingTop: step === 1 ? space.xxxl : space.xxl,
          paddingBottom: space.lg,
        }}
      >
        <ContentColumn style={{ gap: space.md }}>
          {/* The glyph hides in short landscape windows so the form is visible without scrolling. */}
          {height >= 480 ? hero : null}
          <View
            ref={headingRef}
            accessible
            accessibilityRole="header"
            accessibilityLabel={t('onboard.step.spoken', {
              n: step,
              total: ONBOARDING_STEPS,
              title,
            })}
            style={{ gap: space.xs }}
          >
            <Text variant="caption" color="textSecondary" testID="onboard-step">
              {label}
            </Text>
            <Text variant="title1">{title}</Text>
          </View>
          <Text color="textSecondary">{body}</Text>
          <View style={{ paddingTop: space.md, gap: space.xl }}>{children}</View>
          <Text variant="footnote" color="textSecondary" style={{ paddingTop: space.xl }}>
            {t('onboard.changeLater')}
          </Text>
        </ContentColumn>
      </ScrollView>
      <BottomActionBar>
        <Button
          size="lg"
          fullWidth
          label={continueLabel}
          loading={continueBusy}
          onPress={onContinue}
          testID="onboard-continue"
        />
        {skip ? (
          <Button
            variant="text"
            fullWidth
            label={skip.label}
            accessibilityHint={t('onboard.skip.hint')}
            onPress={skip.onPress}
            testID="onboard-skip"
          />
        ) : null}
      </BottomActionBar>
    </View>
  );
}
