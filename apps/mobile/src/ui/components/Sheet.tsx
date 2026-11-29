import {
  useEffect,
  useMemo,
  useRef,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  AccessibilityInfo,
  Animated,
  PanResponder,
  findNodeHandle,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme';
import { t } from '../../lib/i18n';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { Button } from './Button';
import { Text } from './Text';

/** Drag distance (dp) or speed (dp/ms) that counts as "dismiss". */
const DISMISS_DISTANCE = 96;
const DISMISS_VELOCITY = 0.9;

export interface SheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  testID?: string;
  /**
   * The control that opened the sheet. When the sheet closes, screen-reader focus returns to it
   * (components.md 1.4.7).
   */
  openerRef?: RefObject<unknown>;
  /**
   * The header's text button, for people who can't reach the scrim (VoiceOver): "Done" for pickers
   * and info sheets, "Cancel" for task sheets. Defaults to "Close" (DR3-03).
   */
  closeLabel?: string;
  /** Pinned under the scrolling content, above the home indicator (DIAG-SHARE, EXPORT-RECIPE). */
  footer?: ReactNode;
}

/**
 * Bottom sheet for pickers and short tasks (INGR-PICK, PRICE-UPDATE, unit picker). A component
 * sheet, not a route (architecture section 4), so it is never deep-linkable. Built on `Modal` for
 * both platforms; iOS may later move to a native formSheet without changing this API.
 */
export function Sheet({
  visible,
  onClose,
  title,
  children,
  testID,
  openerRef,
  closeLabel,
  footer,
}: SheetProps) {
  const { color, space, radius, size, layout, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const titleRef = useRef<ComponentRef<typeof View>>(null);
  const reduceMotion = useReducedMotion();
  const dragY = useRef(new Animated.Value(0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Drag the grabber or title down to dismiss (DR1-29). The release goes through `onClose`, so a
  // sheet with a discard check still asks. Plain `Animated` and `PanResponder` (no extra native
  // dependency), driven from JS: the gesture is short and only moves one view.
  const drag = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderMove: (_e, g) => dragY.setValue(Math.max(0, g.dy)),
        onPanResponderRelease: (_e, g) => {
          if (g.dy > DISMISS_DISTANCE || g.vy > DISMISS_VELOCITY) {
            onCloseRef.current();
            dragY.setValue(0);
            return;
          }
          Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start();
        },
        onPanResponderTerminate: () => dragY.setValue(0),
      }),
    [dragY],
  );

  useEffect(() => {
    if (!visible) return undefined;
    // Move screen-reader focus to the title once the modal is mounted.
    const timer = setTimeout(() => {
      const node = titleRef.current ? findNodeHandle(titleRef.current) : null;
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, 100);
    return () => {
      clearTimeout(timer);
      // Closing: put focus back on the control that opened the sheet.
      // Read at close time on purpose: the opener is still mounted and holds the node to refocus.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      const opener = openerRef?.current;
      const target = opener ? findNodeHandle(opener as never) : null;
      if (target) {
        const refocus = setTimeout(() => AccessibilityInfo.setAccessibilityFocus(target), 300);
        // Don't keep a test process (or anything else) alive for a focus nudge.
        (refocus as { unref?: () => void }).unref?.();
      }
    };
  }, [visible, openerRef]);

  // When the content of an open sheet is swapped (RECIPE-PICK to EXPORT-RECIPE), the new title takes focus.
  const shownTitle = useRef<string | null>(null);
  useEffect(() => {
    if (!visible) {
      shownTitle.current = null;
      return undefined;
    }
    const previous = shownTitle.current;
    shownTitle.current = title;
    if (previous === null || previous === title) return undefined;
    const timer = setTimeout(() => {
      const node = titleRef.current ? findNodeHandle(titleRef.current) : null;
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, 100);
    return () => clearTimeout(timer);
  }, [visible, title]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, justifyContent: 'flex-end' }}
        testID={testID}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          onPress={onClose}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: color.scrim,
          }}
        />
        <Animated.View
          testID="sheet-panel"
          accessibilityViewIsModal
          // The two-finger scrub (VoiceOver escape) closes the sheet; the Modal's own back handling
          // doesn't fire for it on iOS.
          onAccessibilityEscape={onClose}
          style={{
            transform: [{ translateY: reduceMotion ? 0 : dragY }],
            // Landscape: keep the sheet a readable width and within the height.
            maxHeight: height * 0.9,
            width: '100%',
            maxWidth: layout.maxContentWidth,
            alignSelf: 'center',
            backgroundColor: isDark ? color.surfaceRaised : color.surface,
            borderTopLeftRadius: radius.xl,
            borderTopRightRadius: radius.xl,
            paddingBottom: insets.bottom,
          }}
        >
          <View {...drag.panHandlers} testID="sheet-drag-area">
            <View
              accessible={false}
              style={{
                alignSelf: 'center',
                width: space.xxl,
                height: space.xs,
                marginTop: space.sm,
                borderRadius: radius.full,
                backgroundColor: color.borderStrong,
                opacity: Platform.OS === 'android' ? 0.4 : 1,
              }}
            />
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                paddingLeft: space.lg,
                paddingRight: space.sm,
                minHeight: size.touchMin,
              }}
            >
              <View
                ref={titleRef}
                accessible
                accessibilityRole="header"
                style={{ flex: 1, paddingVertical: space.md }}
              >
                <Text variant="title2">{title}</Text>
              </View>
              <Button
                variant="text"
                label={closeLabel ?? t('common.close')}
                onPress={onClose}
                testID="sheet-close"
              />
            </View>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" style={{ flexShrink: 1 }}>
            {children}
          </ScrollView>
          {footer ? <View style={{ padding: space.lg }}>{footer}</View> : null}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
