import type { ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { useFocusRing } from '../hooks/useFocusRing';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useTheme } from '../theme';

export interface CardProps {
  /** `sunken`: a read-only information block (`surfaceSunken`, no elevation), never tappable. */
  variant?: 'raised' | 'sunken';
  children: ReactNode;
  /** Makes the whole card one pressable focus stop. Then `accessibilityLabel` is required. */
  onPress?: () => void;
  /** Long press and the matching screen-reader actions (a context menu with no long-press-only paths). */
  onLongPress?: () => void;
  accessibilityActions?: ReadonlyArray<{ name: string; label: string }>;
  onAccessibilityAction?: (name: string) => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function Card({
  variant = 'raised',
  children,
  onPress,
  onLongPress,
  accessibilityActions,
  onAccessibilityAction,
  accessibilityLabel,
  accessibilityHint,
  style,
  testID,
}: CardProps) {
  const { color, radius, space, elevation, isDark, size } = useTheme();
  const reduceMotion = useReducedMotion();
  const focus = useFocusRing();
  const sunken = variant === 'sunken' && !onPress;
  const base: ViewStyle = {
    backgroundColor: sunken ? color.surfaceSunken : isDark ? color.surfaceRaised : color.surface,
    borderRadius: radius.md,
    padding: space.lg,
    ...(sunken
      ? null
      : isDark
        ? { borderWidth: size.borderWidth, borderColor: color.border }
        : elevation.level1),
  };
  if (!onPress) {
    return (
      <View testID={testID} style={[base, style]}>
        {children}
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityActions={accessibilityActions ? [...accessibilityActions] : undefined}
      onAccessibilityAction={
        onAccessibilityAction ? (e) => onAccessibilityAction(e.nativeEvent.actionName) : undefined
      }
      {...focus.handlers}
      style={({ pressed }) => [
        base,
        style,
        pressed && !reduceMotion ? { transform: [{ scale: 0.98 }] } : null,
        focus.style,
      ]}
    >
      {children}
    </Pressable>
  );
}
