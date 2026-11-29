import { Alert } from 'react-native';
import { t } from '../../lib/i18n';

/**
 * An error alert for failures the user can't fix (DS-04 sections 9.2 and 12.2): [Share diagnostics]
 * opens DIAG-SHARE, [OK] just closes.
 */
export function alertWithDiagnostics(title: string, message: string, share: () => void): void {
  Alert.alert(title, message, [
    { text: t('common.shareDiagnostics'), onPress: share },
    { text: t('common.ok'), style: 'cancel' },
  ]);
}
