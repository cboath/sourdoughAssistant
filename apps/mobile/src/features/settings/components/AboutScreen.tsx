/** SET-ABOUT (DS-04 section 10.1): version, privacy statement, policy link, Share diagnostics. */
import { Alert, Linking, View } from 'react-native';
import { getAppInfo } from '../../../lib/appInfo';
import { t } from '../../../lib/i18n';
import { PRIVACY_POLICY_URL } from '../../../lib/links';
import { logger } from '../../../lib/logger';
import { Card, Icon, ListRow, SectionHeader, Text } from '../../../ui/components';
import { useTheme } from '../../../ui/theme';
import { useDiagnosticsSheet } from '../../diagnostics/useDiagnosticsSheet';
import { AppGlyph } from './AppGlyph';
import { Block, SettingsPage } from './SettingsPage';

export function AboutScreen() {
  const { space, size } = useTheme();
  const diagnostics = useDiagnosticsSheet();
  const app = getAppInfo();

  const openPolicy = () => {
    if (!PRIVACY_POLICY_URL) {
      // TBD (RE-03): never open a guessed address.
      Alert.alert(t('about.policy.tbd.title'), t('about.policy.tbd'), [{ text: t('common.ok') }]);
      return;
    }
    Linking.openURL(PRIVACY_POLICY_URL).catch((error: unknown) =>
      logger.error('about.policy_open_failed', error),
    );
  };

  return (
    <SettingsPage title={t('about.title')} testID="about-screen">
      <Block gap={space.sm}>
        <View style={{ alignItems: 'center', gap: space.sm }}>
          <AppGlyph size={size.iconHero * 1.5} />
          <Text variant="title2" heading>
            {t('app.name')}
          </Text>
          <Text variant="subhead" color="textSecondary" testID="about-version">
            {app.build
              ? t('about.version', { version: app.version, build: app.build })
              : t('about.version.short', { version: app.version })}
          </Text>
        </View>
      </Block>

      <View>
        <SectionHeader title={t('about.section.privacy')} />
        <Block>
          <Card variant="sunken" testID="about-privacy">
            <View
              accessible
              accessibilityLabel={[
                t('about.privacy.body'),
                t('about.privacy.noNetwork'),
                t('about.privacy.osBackup'),
              ].join(' ')}
              style={{ gap: space.sm }}
            >
              <Text>{t('about.privacy.body')}</Text>
              <Text>{t('about.privacy.noNetwork')}</Text>
              <Text variant="callout" color="textSecondary">
                {t('about.privacy.osBackup')}
              </Text>
            </View>
          </Card>
        </Block>
        <View style={{ paddingTop: space.md }}>
          <ListRow
            variant="value"
            title={t('about.policy')}
            // While the URL is TBD the row opens an alert, so it doesn't promise a browser (DR3-27).
            trailing={
              PRIVACY_POLICY_URL ? <Icon name="openInNew" color="textSecondary" /> : undefined
            }
            accessibilityHint={PRIVACY_POLICY_URL ? t('about.policy.hint') : undefined}
            divider="inset"
            onPress={openPolicy}
            testID="about-policy"
          />
        </View>
      </View>

      <View>
        <SectionHeader title={t('about.section.help')} />
        <ListRow
          ref={diagnostics.openerRef}
          variant="navigation"
          title={t('about.diagnostics')}
          subtitle={t('about.diagnostics.sub')}
          onPress={diagnostics.open}
          testID="about-diagnostics"
        />
      </View>
      {diagnostics.sheet}
    </SettingsPage>
  );
}
