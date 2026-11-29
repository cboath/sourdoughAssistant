import { useEffect } from 'react';
import { AccessibilityInfo, Pressable, View } from 'react-native';
import { useTheme } from '../theme';
import type { ColorTokens } from '../theme/tokens';
import { t } from '../../lib/i18n';
import { firstAnnouncement } from '../../state/announced';
import { Icon, type IconName } from './Icon';
import { IconButton } from './IconButton';
import { Text } from './Text';

export type BannerVariant = 'info' | 'warning' | 'danger' | 'success';

export interface BannerAction {
  label: string;
  onPress: () => void;
  /** Spoken consequence, such as what "Hold ready time" changes. */
  hint?: string;
  /** For an action that expands content ("Show lines"): its open state. */
  expanded?: boolean;
}

export interface BannerProps {
  variant?: BannerVariant;
  message: string;
  /** Up to two text actions. */
  actions?: readonly BannerAction[];
  /** Persistent: it is only removed when resolved or dismissed by the user. */
  onDismiss?: () => void;
  /** 56 pt action targets for the live view. */
  tier?: 'standard' | 'kitchen';
  /** Announced once per session per key; without one, every mount announces. */
  announceKey?: string;
  /** Spoken name of the X when several banners are on screen ("Dismiss reminders warning"). */
  dismissLabel?: string;
  /** `false` when the screen announces this text itself, in one string with its other messages. */
  announce?: boolean;
  testID?: string;
}

const STYLES: Record<
  BannerVariant,
  { bg: keyof ColorTokens; fg: keyof ColorTokens; icon: IconName }
> = {
  info: { bg: 'infoContainer', fg: 'textOnInfoContainer', icon: 'info' },
  warning: { bg: 'warningContainer', fg: 'textOnWarningContainer', icon: 'warning' },
  danger: { bg: 'dangerContainer', fg: 'textOnDangerContainer', icon: 'error' },
  success: { bg: 'successContainer', fg: 'textOnSuccessContainer', icon: 'check' },
};

export function Banner({
  variant = 'info',
  message,
  actions = [],
  onDismiss,
  tier = 'standard',
  announceKey,
  dismissLabel,
  announce = true,
  testID,
}: BannerProps) {
  const { color, space, radius, size } = useTheme();
  const style = STYLES[variant];
  // `role="alert"` does nothing on iOS, so a warning or error is also announced when it first appears.
  const urgent = variant === 'warning' || variant === 'danger';
  useEffect(() => {
    if (announce && urgent && (announceKey === undefined || firstAnnouncement(announceKey))) {
      AccessibilityInfo.announceForAccessibility(message);
    }
    // Only the first appearance announces.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const actionHeight = tier === 'kitchen' ? size.touchKitchen : size.touchMin;
  return (
    <View
      testID={testID}
      style={{
        flexDirection: 'row',
        gap: space.md,
        padding: space.lg,
        borderRadius: radius.md,
        backgroundColor: color[style.bg],
        alignItems: 'flex-start',
      }}
    >
      <Icon name={style.icon} color={style.fg} />
      <View style={{ flex: 1, gap: space.xs }}>
        <Text
          variant="callout"
          color={style.fg}
          accessibilityRole={variant === 'warning' || variant === 'danger' ? 'alert' : undefined}
        >
          {message}
        </Text>
        {actions.length > 0 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {actions.slice(0, 2).map((action) => (
              <Pressable
                key={action.label}
                accessibilityRole="button"
                accessibilityLabel={action.label}
                accessibilityHint={action.hint}
                accessibilityState={
                  action.expanded === undefined ? undefined : { expanded: action.expanded }
                }
                onPress={action.onPress}
                style={{
                  minHeight: actionHeight,
                  justifyContent: 'center',
                  paddingRight: space.md,
                }}
              >
                <Text
                  variant="headline"
                  color={style.fg}
                  style={{ textDecorationLine: 'underline' }}
                >
                  {action.label}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
      {onDismiss ? (
        <IconButton
          icon="close"
          tier={tier}
          accessibilityLabel={dismissLabel ?? t('common.dismiss')}
          onPress={onDismiss}
        />
      ) : null}
    </View>
  );
}
