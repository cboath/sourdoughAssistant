/** EXPORT-RECIPE (DS-04 section 12): a sheet over the recipe detail and the Settings picker. */
import { useEffect, useState, type ReactElement, type RefObject } from 'react';
import { Alert, View } from 'react-native';
import { alertWithDiagnostics } from '../../diagnostics/alert';
import { useDiagnosticsSheet } from '../../diagnostics/useDiagnosticsSheet';
import type { RecipeAggregate } from '../../../db/types';
import { t } from '../../../lib/i18n';
import { logger } from '../../../lib/logger';
import { Button, ListRow, Sheet, Text } from '../../../ui/components';
import { haptic } from '../../../ui/haptics';
import { ACTION_DELAY_MS } from '../../../ui/components/ActionSheet';
import { useTheme } from '../../../ui/theme';
import { usePantryList } from '../../pantry/hooks/usePantry';
import { BackupExportError, type BackupExportCode } from '../build';
import { useBackupService } from '../hooks';
import type { RecipeExportFormat } from '../export';

const EXPORT_ERROR = {
  noData: 'exp.err',
  write: 'exp.err.write',
  tooBig: 'exp.err',
  invalid: 'exp.err',
  noShare: 'exp.err.noShare',
} as const satisfies Record<BackupExportCode, string>;

export interface ExportRecipeForm {
  /** The format list, prices switch and "what's in it" note. */
  content: ReactElement;
  /** The pinned Share button. */
  footer: ReactElement;
  /** The diagnostics sheet an export failure can open; render it once beside the Sheet. */
  extras: ReactElement;
}

/**
 * The export form as pieces, so one `Sheet` can show it (RECIPE-PICK swaps its list for this form
 * inside the same sheet, DR3-04) or `ExportRecipeSheet` can wrap it for the recipe detail screen.
 */
export function useExportRecipeForm(
  recipe: RecipeAggregate | null,
  onClose: () => void,
): ExportRecipeForm {
  const { space } = useTheme();
  const service = useBackupService();
  const [format, setFormat] = useState<RecipeExportFormat>('json');
  const [includePrices, setIncludePrices] = useState(false);
  const [busy, setBusy] = useState(false);
  const pantryItems = usePantryList({ includeArchived: true });
  const diagnostics = useDiagnosticsSheet();

  // Each opening starts from the defaults: recipe file, prices off (open-questions C5).
  const id = recipe?.recipe.id;
  useEffect(() => {
    setFormat('json');
    setIncludePrices(false);
  }, [id]);

  const share = async () => {
    if (!recipe || busy) return;
    setBusy(true);
    try {
      const currency = await service.currency();
      await service.exportRecipe(
        recipe,
        pantryItems.data ?? [],
        { format, includePrices: format === 'json' && includePrices, currency },
        recipe.recipe.name,
      );
      onClose();
    } catch (error) {
      haptic('warning');
      const code: BackupExportCode = error instanceof BackupExportError ? error.code : 'write';
      if (!(error instanceof BackupExportError)) logger.error('backup.recipe_export_failed', error);
      if (code === 'write' || code === 'noShare') {
        Alert.alert(t('exp.err.title'), t(EXPORT_ERROR[code]), [{ text: t('common.ok') }]);
      } else {
        // Two modals can't be up at once on iOS: close this sheet, then open the diagnostics one.
        alertWithDiagnostics(t('exp.err.title'), t(EXPORT_ERROR[code]), () => {
          onClose();
          setTimeout(diagnostics.open, ACTION_DELAY_MS);
        });
      }
    } finally {
      setBusy(false);
    }
  };

  return {
    content: (
      <View>
        <View accessibilityRole="radiogroup" accessibilityLabel={t('exp.format')}>
          <ListRow
            variant="selectable"
            selectionMode="single"
            title={t('exp.json')}
            subtitle={t('exp.json.sub')}
            checked={format === 'json'}
            onPress={() => setFormat('json')}
            testID="export-format-json"
          />
          <ListRow
            variant="selectable"
            selectionMode="single"
            title={t('exp.text')}
            subtitle={t('exp.text.sub')}
            checked={format === 'text'}
            onPress={() => setFormat('text')}
            testID="export-format-text"
          />
        </View>
        {format === 'json' ? (
          <ListRow
            variant="toggle"
            title={t('exp.prices')}
            subtitle={t('exp.prices.sub')}
            checked={includePrices}
            onCheckedChange={setIncludePrices}
            testID="export-prices"
          />
        ) : null}
        <View style={{ padding: space.lg }}>
          <Text variant="footnote" color="textSecondary">
            {t('exp.contents')}
          </Text>
        </View>
      </View>
    ),
    footer: (
      <Button
        size="lg"
        fullWidth
        label={t('exp.share')}
        loading={busy}
        disabled={busy || pantryItems.isPending}
        onPress={() => void share()}
        testID="export-share"
      />
    ),
    extras: diagnostics.sheet,
  };
}

export interface ExportRecipeSheetProps {
  recipe: RecipeAggregate | null;
  onClose: () => void;
  openerRef?: RefObject<unknown>;
}

export function ExportRecipeSheet({ recipe, onClose, openerRef }: ExportRecipeSheetProps) {
  const form = useExportRecipeForm(recipe, onClose);
  return (
    <>
      <Sheet
        visible={recipe !== null}
        onClose={onClose}
        title={recipe ? t('exp.title', { name: recipe.recipe.name }) : ''}
        openerRef={openerRef}
        closeLabel={t('common.cancel')}
        footer={form.footer}
        testID="export-recipe-sheet"
      >
        {form.content}
      </Sheet>
      {form.extras}
    </>
  );
}
