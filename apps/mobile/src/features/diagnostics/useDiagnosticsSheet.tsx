import {
  useCallback,
  useRef,
  useState,
  type ComponentRef,
  type ReactElement,
  type RefObject,
} from 'react';
import type { View } from 'react-native';
import { DiagnosticsSheet } from './components/DiagnosticsSheet';

/**
 * "Share diagnostics" from anywhere (About, backup and export errors, route error screens):
 * call `open()` and render `sheet` once in the screen.
 */
export function useDiagnosticsSheet(): {
  open: () => void;
  sheet: ReactElement;
  openerRef: RefObject<ComponentRef<typeof View> | null>;
} {
  const [visible, setVisible] = useState(false);
  const openerRef = useRef<ComponentRef<typeof View>>(null);
  const open = useCallback(() => setVisible(true), []);
  const sheet = (
    <DiagnosticsSheet visible={visible} onClose={() => setVisible(false)} openerRef={openerRef} />
  );
  return { open, sheet, openerRef };
}
