/** IMPORT-PREVIEW for a single recipe, JSON or text (DS-04 section 11.7). */
import { FlashList } from '@shopify/flash-list';
import { useState } from 'react';
import { View } from 'react-native';
import { t, tp, type MessageKey } from '../../../lib/i18n';
import {
  Banner,
  BottomActionBar,
  Button,
  ContentColumn,
  ListRow,
  SectionHeader,
  StatusTag,
  Text,
} from '../../../ui/components';
import { useLocale } from '../../../ui/hooks/useLocale';
import { useTheme } from '../../../ui/theme';
import {
  formatDuration,
  formatGrams,
  formatPercent,
  spokenDuration,
  speakable,
} from '../../recipes/format';
import type { PlannedLine } from '../recipeFile';
import type { FlowState } from '../useImportFlow';

type RecipeState = Extract<FlowState, { phase: 'recipe' }>;

const MAX_SKIPPED_SHOWN = 20;

export function RecipePreview({ state, onImport }: { state: RecipeState; onImport: () => void }) {
  const { space } = useTheme();
  const { locale } = useLocale();
  const [showLines, setShowLines] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const { plan, skipped, mixed, source, importing } = state;
  const hydration = plan.hydrationPct === null ? '–' : formatPercent(plan.hydrationPct, locale);

  const renderLine = ({ item }: { item: PlannedLine }) => (
    <ListRow
      variant="value"
      title={item.name}
      value={formatGrams(item.amountG, locale)}
      subtitle={[
        t(`ingr.role.${item.role}` as MessageKey),
        item.match === 'existing' ? t('imp.recipe.matches') : null,
      ]
        .filter(Boolean)
        .join(' · ')}
      trailing={
        item.match === 'new' ? (
          item.unpriced ? (
            <StatusTag variant="unpriced" />
          ) : (
            <StatusTag text={t('imp.recipe.newItem')} tone="neutral" icon="plus" />
          )
        ) : undefined
      }
      trailingPlacement="below"
      accessibilityLabel={[
        item.name,
        t(`ingr.role.${item.role}` as MessageKey),
        speakable(formatGrams(item.amountG, locale)),
        item.match === 'existing' ? t('imp.recipe.matches') : t('imp.recipe.newItem'),
        item.match === 'new' && item.unpriced ? t('status.unpriced') : null,
      ]
        .filter(Boolean)
        .join(', ')}
    />
  );

  const header = (
    <View>
      <ContentColumn style={{ gap: space.md, paddingTop: space.lg }}>
        {mixed ? (
          <Banner variant="info" message={t('imp.mixed.recipe')} testID="import-mixed" />
        ) : null}
        <View style={{ gap: space.xs }}>
          <Text variant="title1" heading testID="import-recipe-name">
            {plan.name}
          </Text>
          <Text variant="subhead" color="textSecondary">
            {source === 'json' ? t('imp.recipe.source.json') : t('imp.recipe.source.text')}
          </Text>
        </View>
        <Text
          variant="callout"
          numeric
          accessibilityLabel={[
            tp('imp.recipe.n.ingredients', plan.lines.length),
            tp('imp.recipe.n.steps', plan.steps.length),
            tp('imp.recipe.n.loaves', plan.loaves),
            plan.hydrationPct === null
              ? t('imp.recipe.noHydration')
              : `${speakable(hydration)} hydration`,
          ].join(', ')}
          testID="import-summary"
        >
          {t('imp.recipe.summary', {
            ingredients: tp('imp.recipe.n.ingredients', plan.lines.length),
            steps: tp('imp.recipe.n.steps', plan.steps.length),
            loaves: tp('imp.recipe.n.loaves', plan.loaves),
            hydration,
          })}
        </Text>
        {skipped.length > 0 ? (
          <View style={{ gap: space.sm }}>
            <Banner
              variant="warning"
              message={tp('imp.recipe.skipped', skipped.length)}
              actions={[
                {
                  label: showLines ? t('imp.recipe.hideLines') : t('imp.recipe.showLines'),
                  expanded: showLines,
                  onPress: () => setShowLines((v) => !v),
                },
              ]}
              testID="import-skipped"
            />
            {showLines ? (
              <View testID="import-skipped-lines" style={{ gap: space.xs }}>
                {skipped.slice(0, MAX_SKIPPED_SHOWN).map((line) => (
                  <Text key={line.line} variant="footnote" color="textSecondary">
                    {t('imp.recipe.line', { n: line.line, text: line.text })}
                  </Text>
                ))}
                {skipped.length > MAX_SKIPPED_SHOWN ? (
                  <Text variant="footnote" color="textSecondary">
                    {t('imp.recipe.moreLines', { count: skipped.length - MAX_SKIPPED_SHOWN })}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : null}
        {plan.renamedFrom ? (
          <Banner
            variant="info"
            message={t('imp.recipe.dupName', { name: plan.renamedFrom, newName: plan.name })}
            testID="import-dup-name"
          />
        ) : null}
        {plan.newPantryCount > 0 ? (
          <Banner
            variant="info"
            message={
              tp('imp.recipe.newPantry', plan.newPantryCount) +
              (plan.unpricedNewCount > 0
                ? ` ${tp('imp.recipe.unpriced', plan.unpricedNewCount)}`
                : '')
            }
            testID="import-new-pantry"
          />
        ) : null}
        {plan.droppedPriceCurrency ? (
          <Banner
            variant="info"
            message={t('imp.recipe.currency', { currency: plan.droppedPriceCurrency })}
            testID="import-price-currency"
          />
        ) : null}
        {plan.steps.length === 0 ? (
          <Banner variant="warning" message={t('imp.recipe.noSteps')} testID="import-no-steps" />
        ) : null}
        {!plan.hasFlour ? (
          <Banner variant="info" message={t('imp.recipe.noFlour')} testID="import-no-flour" />
        ) : null}
      </ContentColumn>
      <SectionHeader title={t('imp.recipe.ingredients')} />
    </View>
  );

  const footer =
    plan.steps.length > 0 ? (
      <View style={{ paddingBottom: space.xxxl * 2 }}>
        <SectionHeader
          title={t('imp.recipe.steps', {
            count: plan.steps.length,
            span: formatDuration(plan.spanMin, locale),
          })}
        />
        <ContentColumn style={{ alignItems: 'flex-start' }}>
          <Button
            variant="text"
            label={showSteps ? t('imp.recipe.hideSteps') : t('imp.recipe.showSteps')}
            expanded={showSteps}
            onPress={() => setShowSteps((v) => !v)}
            testID="import-steps-toggle"
          />
        </ContentColumn>
        {showSteps
          ? plan.steps.map((step) => (
              <ListRow
                key={step.ref}
                variant="value"
                title={step.name}
                value={formatDuration(step.durationMin, locale)}
                accessibilityLabel={`${step.name}, ${spokenDuration(step.durationMin, locale)}`}
              />
            ))
          : null}
      </View>
    ) : (
      <View style={{ paddingBottom: space.xxxl * 2 }} />
    );

  return (
    <View style={{ flex: 1 }} testID="import-recipe-preview">
      <FlashList
        data={plan.lines}
        renderItem={renderLine}
        keyExtractor={(_, index) => String(index)}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
      />
      <BottomActionBar>
        <Button
          size="lg"
          fullWidth
          label={t('imp.recipe.import')}
          loading={importing}
          disabled={importing}
          onPress={onImport}
          testID="import-recipe"
        />
      </BottomActionBar>
    </View>
  );
}
