import { Image } from 'react-native';
import splashDark from '../../../../assets/splash-icon-dark.png';
import splash from '../../../../assets/splash-icon.png';
import { useTheme } from '../../../ui/theme';

/** The placeholder scored-boule glyph (DS-04 section 14). Decorative: the app name is live text. */
export function AppGlyph({ size }: { size?: number }) {
  const { size: sizes, isDark } = useTheme();
  const px = size ?? sizes.iconHero * 2;
  return (
    <Image
      accessible={false}
      importantForAccessibility="no"
      accessibilityElementsHidden
      source={isDark ? splashDark : splash}
      style={{ width: px, height: px }}
      resizeMode="contain"
      testID="app-glyph"
    />
  );
}
