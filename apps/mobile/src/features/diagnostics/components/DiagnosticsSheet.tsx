/** DIAG-SHARE (DS-04 section 10.2): what is in the file, what never is, a preview, and Share. */
import { useMemo, useState, type RefObject } from 'react';
import { Alert, Platform, ScrollView, useWindowDimensions, View } from 'react-native';
import { t } from '../../../lib/i18n';
import { logger } from '../../../lib/logger';
import { getAppInfo } from '../../../lib/appInfo';
import { useSettings } from '../../../state/settings';
import { Button, Icon, ListRow, SectionHeader, Sheet, Text } from '../../../ui/components';
import { useScreenMargin } from '../../../ui/hooks/useScreenMargin';
import { useTheme } from '../../../ui/theme';
import { useBackupEnv } from '../../backup/hooks';
import { buildDiagnostics } from '../build';
import { getDiagnosticsDevice } from '../device';
import { shareDiagnosticsFile } from '../share';
import type { IconName } from '../../../ui/components/Icon';
import type { MessageKey } from '../../../lib/i18n';

const INCLUDED: readonly MessageKey[] = [
  'diag.inc.app',
  'diag.inc.device',
  'diag.inc.events',
  'diag.inc.settings',
];
const EXCLUDED: readonly MessageKey[] = [
  'diag.exc.names',
  'diag.exc.notes',
  'diag.exc.prices',
  'diag.exc.files',
];

function Bullet({ icon, text }: { icon: IconName; text: string }) {
  const { space } = useTheme();
  const margin = useScreenMargin();
  return (
    <View
      accessible
      accessibilityLabel={text}
      style={{
        flexDirection: 'row',
        gap: space.md,
        alignItems: 'flex-start',
        paddingLeft: margin.left,
        paddingRight: margin.right,
        paddingVertical: space.xs,
      }}
    >
      <Icon name={icon} color="textSecondary" />
      <Text style={{ flex: 1 }}>{text}</Text>
    </View>
  );
}

export interface DiagnosticsSheetProps {
  visible: boolean;
  onClose: () => void;
  openerRef?: RefObject<unknown>;
}

export function DiagnosticsSheet({ visible, onClose, openerRef }: DiagnosticsSheetProps) {
  const { color, space, radius } = useTheme();
  const { height } = useWindowDimensions();
  const margin = useScreenMargin();
  const env = useBackupEnv();
  const settings = useSettings((s) => s.settings);
  const [expanded, setExpanded] = useState(false);
  const [sharing, setSharing] = useState(false);

  // Built when the sheet opens, so the preview is exactly what Share writes.
  const text = useMemo(
    () => {
      if (!visible) return '';
      const app = getAppInfo();
      return buildDiagnostics({
        app,
        device: getDiagnosticsDevice(),
        entries: logger.entries(),
        settings,
        now: new Date().toISOString(),
      });
    },
    // The sheet reads the log once per opening; later events are not part of this file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visible],
  );
  const hasEvents = useMemo(
    () => text.includes('[Events] ') && !text.includes('[Events] 0'),
    [text],
  );

  const share = async () => {
    if (sharing) return;
    setSharing(true);
    const result = await shareDiagnosticsFile(env, text);
    setSharing(false);
    if (result === 'shared') onClose();
    else
      Alert.alert(t('diag.title'), t(result === 'noShare' ? 'diag.noShare' : 'diag.err'), [
        { text: t('common.ok') },
      ]);
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('diag.title')}
      openerRef={openerRef}
      closeLabel={t('common.done')}
      footer={
        <Button
          size="lg"
          fullWidth
          label={t('diag.share')}
          loading={sharing}
          onPress={() => void share()}
          testID="diag-share"
        />
      }
      testID="diag-sheet"
    >
      <View style={{ paddingBottom: space.lg }}>
        <View style={{ paddingLeft: margin.left, paddingRight: margin.right }}>
          <Text>{t('diag.body')}</Text>
        </View>
        <SectionHeader title={t('diag.included')} />
        {INCLUDED.map((key) => (
          <Bullet key={key} icon="check" text={t(key)} />
        ))}
        {!hasEvents ? (
          <View style={{ paddingLeft: margin.left, paddingRight: margin.right }}>
            <Text variant="footnote" color="textSecondary" testID="diag-empty">
              {t('diag.empty')}
            </Text>
          </View>
        ) : null}
        <SectionHeader title={t('diag.never')} />
        {EXCLUDED.map((key) => (
          <Bullet key={key} icon="block" text={t(key)} />
        ))}
        <ListRow
          variant="value"
          title={t('diag.preview')}
          expanded={expanded}
          trailing={<Icon name={expanded ? 'chevronUp' : 'chevronDown'} color="textSecondary" />}
          accessibilityLabel={t('diag.preview')}
          onPress={() => setExpanded((v) => !v)}
          testID="diag-preview-toggle"
        />
        {expanded ? (
          <View
            style={{
              marginLeft: margin.left,
              marginRight: margin.right,
              padding: space.md,
              maxHeight: height / 2,
              borderRadius: radius.sm,
              backgroundColor: color.surfaceSunken,
            }}
          >
            <PreviewText text={text} />
          </View>
        ) : null}
      </View>
    </Sheet>
  );
}

function PreviewText({ text }: { text: string }) {
  return (
    <ScrollView nestedScrollEnabled>
      <Text
        variant="footnote"
        selectable
        accessibilityLabel={t('diag.previewLabel')}
        accessibilityValue={{ text }}
        style={{ fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) }}
        testID="diag-preview-text"
      >
        {text}
      </Text>
    </ScrollView>
  );
}
