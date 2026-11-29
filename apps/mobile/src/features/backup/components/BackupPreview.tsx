/** IMPORT-PREVIEW for a backup and for undo (DS-04 section 11.5). Counts come from validated data only. */
import { useEffect } from 'react';
import { AccessibilityInfo, ScrollView, View } from 'react-native';
import { t, tp } from '../../../lib/i18n';
import {
  Banner,
  BottomActionBar,
  Button,
  ContentColumn,
  ListRow,
  SectionHeader,
  Text,
} from '../../../ui/components';
import { useLocale } from '../../../ui/hooks/useLocale';
import { useTheme } from '../../../ui/theme';
import { formatFileDate } from '../format';
import type { ShownCounts } from '../restore';
import type { FlowState } from '../useImportFlow';

type BackupState = Extract<FlowState, { phase: 'backup' }>;

function CountRows({ counts, testID }: { counts: ShownCounts; testID: string }) {
  return (
    <View testID={testID}>
      <ListRow
        variant="value"
        title={t('imp.count.recipes')}
        value={String(counts.recipes)}
        accessibilityLabel={`${t('imp.count.recipes')}, ${counts.recipes}`}
      />
      <ListRow
        variant="value"
        title={t('imp.count.pantry')}
        value={String(counts.pantryItems)}
        subtitle={tp('imp.count.prices', counts.priceHistory)}
        accessibilityLabel={`${t('imp.count.pantry')}, ${counts.pantryItems}, ${tp('imp.count.prices', counts.priceHistory)}`}
      />
      <ListRow
        variant="value"
        title={t('imp.count.bakes')}
        value={String(counts.bakes)}
        subtitle={
          counts.openBakes > 0 ? t('imp.count.bakesActive', { count: counts.openBakes }) : undefined
        }
        accessibilityLabel={`${t('imp.count.bakes')}, ${counts.bakes}${counts.openBakes > 0 ? `, ${t('imp.count.bakesActive', { count: counts.openBakes })}` : ''}`}
      />
    </View>
  );
}

export function BackupPreview({
  state,
  undoMode,
  onRestore,
}: {
  state: BackupState;
  undoMode: boolean;
  onRestore: () => void;
}) {
  const { space } = useTheme();
  const { locale } = useLocale();
  const { backup, shown, local, currency, phoneCurrency } = state;
  // One announcement on entering the preview: the title, the replace warning and the local-bakes
  // warning. Separate announcements cut each other off on iOS (DR3-08).
  const spoken = [
    undoMode ? t('imp.title.undo') : t('imp.title.backup'),
    undoMode ? t('imp.undo.warning') : t('imp.backup.replaceWarning'),
    local.openBakes > 0 ? tp('imp.backup.localBakes', local.openBakes) : '',
  ]
    .filter(Boolean)
    .join(' ');
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(spoken);
    // Once per preview.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const date = formatFileDate(backup.exportedAt, locale);
  const platform =
    backup.app.platform === 'ios' ? t('imp.platform.ios') : t('imp.platform.android');
  return (
    <View style={{ flex: 1 }} testID="import-backup-preview">
      <ScrollView contentContainerStyle={{ paddingBottom: space.xxxl * 2 }}>
        <ContentColumn style={{ gap: space.md, paddingTop: space.lg }}>
          <Banner
            variant="warning"
            message={undoMode ? t('imp.undo.warning') : t('imp.backup.replaceWarning')}
            announce={false}
            testID="import-warning"
          />
          <View accessible accessibilityRole="header" style={{ gap: space.xs }}>
            <Text variant="title2" heading>
              {undoMode ? t('imp.undo.from', { date }) : t('imp.backup.from', { date })}
            </Text>
            {undoMode ? null : (
              <Text variant="subhead" color="textSecondary">
                {t('imp.backup.source', {
                  platform,
                  version: backup.app.version,
                  build: backup.app.build || '-',
                })}
              </Text>
            )}
          </View>
        </ContentColumn>

        <SectionHeader title={t('imp.backup.inFile')} />
        <CountRows counts={shown} testID="import-counts-file" />
        <ListRow variant="value" title={t('imp.count.settings')} value={t('imp.count.included')} />
        <SectionHeader title={t('imp.backup.onPhone')} />
        <CountRows counts={local} testID="import-counts-local" />

        <ContentColumn style={{ gap: space.md, paddingTop: space.lg }}>
          {local.openBakes > 0 ? (
            <Banner
              variant="warning"
              message={tp('imp.backup.localBakes', local.openBakes)}
              announce={false}
              testID="import-local-bakes"
            />
          ) : null}
          {shown.openBakes > 0 ? (
            <Banner
              variant="info"
              message={tp('imp.backup.reminders', shown.openBakes)}
              testID="import-reminders"
            />
          ) : null}
          {currency.differs ? (
            <Banner
              variant="info"
              message={t('imp.backup.currency', {
                fileCurrency: currency.fileCurrency,
                phoneCurrency,
              })}
              testID="import-currency"
            />
          ) : null}
          {state.upgraded ? (
            <Text variant="footnote" color="textSecondary" testID="import-upgraded">
              {t('imp.backup.upgraded')}
            </Text>
          ) : null}
          <Text variant="footnote" color="textSecondary">
            {t('imp.backup.safety')}
          </Text>
        </ContentColumn>
      </ScrollView>
      <BottomActionBar>
        <Button
          variant="destructive"
          size="lg"
          fullWidth
          label={undoMode ? t('imp.undo.restore') : t('imp.backup.restore')}
          accessibilityHint={t('imp.restore.hint')}
          onPress={onRestore}
          testID="import-restore"
        />
      </BottomActionBar>
    </View>
  );
}
