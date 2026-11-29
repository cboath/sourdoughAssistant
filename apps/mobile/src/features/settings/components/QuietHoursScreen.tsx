/**
 * SET-QUIET (DS-04 section 5). The switch and each valid time write on change. An invalid pair
 * (From equals To) shows its error and is not written; leaving drops it silently.
 */
import { useState } from 'react';
import { t } from '../../../lib/i18n';
import { Text } from '../../../ui/components';
import { useSettings } from '../../../state/settings';
import { useSaveSettings } from '../hooks/useSaveSettings';
import { QuietHoursForm, quietError, type QuietValue } from './QuietHoursForm';
import { Block, SettingsPage } from './SettingsPage';

export function QuietHoursScreen() {
  const settings = useSettings((s) => s.settings);
  const save = useSaveSettings();
  // Draft of the two times, so an invalid pair can be shown without being written.
  const [draft, setDraft] = useState(() =>
    settings ? { start: settings.quietStartMin, end: settings.quietEndMin } : null,
  );
  if (!settings || !draft) return null;

  const value: QuietValue = {
    quietHoursEnabled: settings.quietHoursEnabled,
    quietStartMin: draft.start,
    quietEndMin: draft.end,
  };

  const change = async (patch: Partial<QuietValue>) => {
    const next = { ...value, ...patch };
    setDraft({ start: next.quietStartMin, end: next.quietEndMin });
    if (patch.quietHoursEnabled !== undefined) {
      await save({ quietHoursEnabled: patch.quietHoursEnabled });
      return;
    }
    if (quietError(next)) return;
    const ok = await save({ quietStartMin: next.quietStartMin, quietEndMin: next.quietEndMin });
    // A failed write shows the saved pair again (DS-04 section 0.3 rule 4).
    if (!ok) setDraft({ start: settings.quietStartMin, end: settings.quietEndMin });
  };

  return (
    <SettingsPage title={t('settings.quiet.title')} testID="quiet-screen">
      <Block>
        <Text color="textSecondary">{t('settings.quiet.intro')}</Text>
        <QuietHoursForm value={value} onChange={(patch) => void change(patch)} />
        <Text variant="footnote" color="textSecondary">
          {t('settings.quiet.scope')}
        </Text>
      </Block>
    </SettingsPage>
  );
}
