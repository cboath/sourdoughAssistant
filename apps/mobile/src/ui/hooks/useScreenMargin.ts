import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme';

/**
 * Horizontal content margins (tokens.md section 4): `screenMargin`, or `screenMarginWide` from 600
 * wide, plus the left and right safe-area insets so landscape content clears the notch.
 */
export function useScreenMargin() {
  const { layout } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const base = width >= layout.wideBreakpoint ? layout.screenMarginWide : layout.screenMargin;
  return { base, left: base + insets.left, right: base + insets.right };
}

/**
 * Margins for full-width rows and headers whose background spans the screen but whose content sits
 * in the centered `maxContentWidth` column, so landscape and tablet lists line up with the text
 * and buttons around them (DR3-13). Equal to `useScreenMargin` on a phone in portrait.
 */
export function useColumnMargin() {
  const { layout } = useTheme();
  const { width } = useWindowDimensions();
  const margin = useScreenMargin();
  const extra = Math.max(0, (width - layout.maxContentWidth) / 2);
  return { left: margin.left + extra, right: margin.right + extra };
}
