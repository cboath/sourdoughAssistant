/** SET-COST (DS-04 section 7): markup, price rounding, a live example and the read-only currency. */
import { currencyDisplayText, formatMoney, sellPriceCents } from '@sourdough/core';
import { useMemo, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import { t } from '../../../lib/i18n';
import { useSettings } from '../../../state/settings';
import { Card, ListRow, SectionHeader, Text, TextField } from '../../../ui/components';
import { haptic } from '../../../ui/haptics';
import { useAnnounce } from '../../../ui/hooks/useAnnounce';
import { useDisplayContext } from '../../cost/hooks/useDisplayContext';
import { currencyName } from '../../pantry/format';
import { useRecipeCost } from '../../cost/hooks/useRecipeCost';
import { useRecipes } from '../../recipes/hooks/useRecipes';
import { roundingLabel, roundingSteps } from '../format';
import { useSaveSettings } from '../hooks/useSaveSettings';
import { markupFieldText, parseMarkup } from '../markup';
import { Block, SettingsPage } from './SettingsPage';

export function PricingScreen() {
  const settings = useSettings((s) => s.settings);
  const { locale, currency } = useDisplayContext();
  const save = useSaveSettings();
  const [text, setText] = useState(() =>
    settings ? markupFieldText(settings.markupBps, locale) : '',
  );
  const [error, setError] = useState<string | undefined>();

  // The example recipe: first favorite, else the most recently updated (DS-04 section 7.1 item 4).
  const recipes = useRecipes();
  const exampleId = useMemo(() => {
    const list = recipes.data ?? [];
    const favorite = list.find((r) => r.favorite);
    if (favorite) return favorite;
    return [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  }, [recipes.data]);
  const cost = useRecipeCost(exampleId?.id ?? '');

  const draft = parseMarkup(text, locale);
  const markupBps = draft.ok ? draft.bps : (settings?.markupBps ?? 0);
  const rounding = settings?.sellRoundingCents ?? 0;
  const steps = roundingSteps(currency);

  const exampleText = useMemo(() => {
    const breakdown = cost.view?.breakdown;
    const complete = !!exampleId && !!breakdown?.complete && breakdown.batchCents > 0;
    const perLoaf = complete ? breakdown.perLoafCents : 100;
    const batch = complete ? breakdown.batchCents : 100;
    const loaves = complete ? breakdown.loaves : 1;
    const price = sellPriceCents(
      batch,
      loaves,
      markupBps,
      rounding > 0 ? { mode: 'up', stepCents: rounding } : { mode: 'none' },
    );
    const vars = {
      cost: formatMoney(perLoaf, currency, locale),
      price: formatMoney(price, currency, locale),
    };
    return complete && exampleId
      ? t('settings.cost.example', { recipe: exampleId.name, ...vars })
      : t('settings.cost.exampleGeneric', vars);
  }, [cost.view, exampleId, markupBps, rounding, currency, locale]);
  // Said once, 1 s after typing stops (a debounce), never per keystroke (DR3-05).
  useAnnounce(exampleText, 1000, true, 'debounce');

  if (!settings) return null;

  const commit = async (source: 'blur' | 'submit') => {
    const parsed = parseMarkup(text, locale);
    if (!parsed.ok) {
      const message = t(parsed.error);
      setError(message);
      // Only an explicit Done buzzes and speaks, with focus staying in the field. Leaving the
      // screen with a bad value drops it silently (DS-04 section 0.3 rule 3, DR3-11).
      if (source === 'submit') {
        haptic('warning');
        AccessibilityInfo.announceForAccessibility(t('common.error', { message }));
      }
      return;
    }
    setError(undefined);
    setText(markupFieldText(parsed.bps, locale));
    if (parsed.bps !== settings.markupBps) {
      const ok = await save({ markupBps: parsed.bps });
      if (!ok) setText(markupFieldText(settings.markupBps, locale));
    }
  };

  return (
    <SettingsPage title={t('settings.cost.title')} testID="pricing-screen">
      <Block>
        <Text color="textSecondary">{t('settings.cost.intro')}</Text>
        <TextField
          label={t('settings.cost.markup')}
          accessibilityLabel={t('settings.cost.markup.spoken')}
          variant="number"
          suffix="%"
          value={text}
          onChangeText={(next) => {
            setText(next);
            setError(undefined);
          }}
          onBlur={() => void commit('blur')}
          onSubmitEditing={() => void commit('submit')}
          returnKeyType="done"
          helper={t('settings.cost.markup.help')}
          error={error}
          testID="markup-field"
        />
      </Block>
      <View accessibilityRole="radiogroup" accessibilityLabel={t('settings.cost.rounding')}>
        <SectionHeader title={t('settings.cost.rounding')} />
        {steps.map((cents) => (
          <ListRow
            key={cents}
            variant="selectable"
            selectionMode="single"
            title={roundingLabel(cents, currency, locale)}
            checked={rounding === cents}
            onPress={() => {
              if (rounding === cents) return;
              haptic('selection');
              void save({ sellRoundingCents: cents });
            }}
            divider={cents === steps[steps.length - 1] ? 'none' : 'inset'}
            testID={`rounding-${cents}`}
          />
        ))}
      </View>
      <Block>
        <Card variant="sunken" testID="pricing-example">
          <Text accessibilityLabel={exampleText}>{exampleText}</Text>
        </Card>
      </Block>
      <View>
        <ListRow
          variant="value"
          title={t('settings.cost.currency')}
          value={
            currencyName(currency, locale) !== currency
              ? `${currencyName(currency, locale)} (${currency})`
              : t('settings.cost.currency.value', {
                  code: currency,
                  symbol: currencyDisplayText(currency, locale),
                })
          }
          accessibilityLabel={`${t('settings.cost.currency')}, ${currencyName(currency, locale)}. ${t('settings.cost.currency.help')}`}
          subtitle={t('settings.cost.currency.help')}
          testID="pricing-currency"
        />
      </View>
      <Block>
        <Text variant="footnote" color="textSecondary">
          {t('settings.cost.scope')}
        </Text>
      </Block>
    </SettingsPage>
  );
}
