import { useEffect, useRef } from 'react';
import { AccessibilityInfo } from 'react-native';

/**
 * Announces `text` to screen readers when it changes. `accessibilityLiveRegion` does nothing on
 * iOS and repeats on Android, so live regions here are announced explicitly on both platforms.
 *
 * - `throttle` (default): the first change is said at once, then at most once per `throttleMs`
 *   (the latest text wins). For discrete controls: steppers, time pickers.
 * - `debounce`: nothing is said until `throttleMs` after the last change. For text typed key by
 *   key, so one sentence is read after typing settles (DS-04 section 7.5).
 *
 * `skipInitial` says nothing for the text already there when the screen opens.
 */
export function useAnnounce(
  text: string | null | undefined,
  throttleMs = 1000,
  skipInitial = false,
  mode: 'throttle' | 'debounce' = 'throttle',
): void {
  const last = useRef<string | null>(null);
  const lastAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (skipInitial && last.current === null && text) {
      last.current = text;
      return undefined;
    }
    if (!text || text === last.current) return undefined;
    const send = () => {
      last.current = text;
      lastAt.current = Date.now();
      AccessibilityInfo.announceForAccessibility(text);
    };
    if (mode === 'debounce') {
      timer.current = setTimeout(send, throttleMs);
      return () => {
        if (timer.current) clearTimeout(timer.current);
      };
    }
    const wait = lastAt.current + throttleMs - Date.now();
    if (wait <= 0) {
      send();
      return undefined;
    }
    timer.current = setTimeout(send, wait);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [text, throttleMs, skipInitial, mode]);
}
