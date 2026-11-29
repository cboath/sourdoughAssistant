/** RECIPE-PICK (DS-04 section 4.2): choose a recipe to export, then show EXPORT-RECIPE. */
import { useMemo, useState, type RefObject } from 'react';
import { View } from 'react-native';
import type { Recipe, RecipeAggregate } from '../../../db/types';
import { t } from '../../../lib/i18n';
import { matchesQuery } from '../../../lib/text';
import { useRepositories } from '../../../state/repositories';
import { EmptyState, ListRow, SearchField, Sheet, Skeleton } from '../../../ui/components';
import { useTheme } from '../../../ui/theme';
import { useRecipes } from '../../recipes/hooks/useRecipes';
import { useExportRecipeForm } from './ExportRecipeSheet';

export interface RecipePickSheetProps {
  visible: boolean;
  onClose: () => void;
  openerRef?: RefObject<unknown>;
}

/** Favorites first, then by name (the list the Recipes tab shows). */
function ordered(recipes: readonly Recipe[]): Recipe[] {
  return [...recipes].sort(
    (a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name),
  );
}

export function RecipePickSheet({ visible, onClose, openerRef }: RecipePickSheetProps) {
  const { space } = useTheme();
  const { recipes: repo } = useRepositories();
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<RecipeAggregate | null>(null);
  const list = useRecipes();

  const rows = useMemo(
    () => ordered((list.data ?? []).filter((r) => matchesQuery([r.name], query))),
    [list.data, query],
  );

  const close = () => {
    setQuery('');
    setChosen(null);
    onClose();
  };

  const form = useExportRecipeForm(chosen, close);

  const choose = async (id: string) => {
    const aggregate = await repo.get(id);
    if (aggregate) setChosen(aggregate);
  };

  let body;
  if (list.isPending) {
    body = <Skeleton rows={4} />;
  } else if (list.isError) {
    body = (
      <EmptyState
        variant="error"
        title={t('exp.pick.loadError')}
        action={{ label: t('common.tryAgain'), onPress: () => void list.refetch() }}
      />
    );
  } else if ((list.data ?? []).length === 0) {
    body = <EmptyState variant="search" title={t('settings.exportRecipe.none')} />;
  } else {
    body = (
      <View>
        <View style={{ paddingHorizontal: space.lg, paddingBottom: space.sm }}>
          <SearchField
            value={query}
            onChangeText={setQuery}
            accessibilityLabel={t('exp.pick.search')}
            placeholder={t('exp.pick.search')}
            testID="export-pick-search"
          />
        </View>
        {rows.length === 0 ? (
          <EmptyState variant="search" title={t('search.noResults')} />
        ) : (
          rows.map((recipe) => (
            <ListRow
              key={recipe.id}
              variant="action"
              title={recipe.name}
              onPress={() => void choose(recipe.id)}
              testID={`export-pick-${recipe.id}`}
            />
          ))
        )}
      </View>
    );
  }

  // One sheet: choosing a recipe swaps the list for the export form in place (DS-04 section 4.2).
  // Two modals changing places in one render can fail silently on iOS (DR3-04).
  return (
    <>
      <Sheet
        visible={visible}
        onClose={close}
        title={chosen ? t('exp.title', { name: chosen.recipe.name }) : t('exp.pick.title')}
        openerRef={openerRef}
        closeLabel={chosen ? t('common.cancel') : t('common.done')}
        footer={chosen ? form.footer : undefined}
        testID={chosen ? 'export-recipe-sheet' : 'recipe-pick-sheet'}
      >
        {chosen ? form.content : body}
      </Sheet>
      {form.extras}
    </>
  );
}
