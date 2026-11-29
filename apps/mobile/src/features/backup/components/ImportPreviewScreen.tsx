/** IMPORT-PREVIEW (`app/import.tsx`): backup restore, undo and recipe import (DS-04 section 11). */
import { Stack } from 'expo-router';
import { Platform, View } from 'react-native';
import { t } from '../../../lib/i18n';
import { HeaderTextButton, IconButton } from '../../../ui/components';
import { useAnnounce } from '../../../ui/hooks/useAnnounce';
import { useDiagnosticsSheet } from '../../diagnostics/useDiagnosticsSheet';
import { useImportFlow } from '../useImportFlow';
import { BackupPreview } from './BackupPreview';
import { CheckingView, ErrorView, FailedView, RestoringView } from './ImportStates';
import { RecipePreview } from './RecipePreview';

export function ImportPreviewScreen() {
  const flow = useImportFlow();
  const { state, undoMode, close } = flow;
  const diagnostics = useDiagnosticsSheet();

  const title =
    state.phase === 'checking'
      ? t('imp.title.checking')
      : state.phase === 'restoring'
        ? t('imp.title.restoring')
        : state.phase === 'failed'
          ? t('imp.fail.t')
          : state.phase === 'error'
            ? t('imp.title.error')
            : state.phase === 'recipe'
              ? t('imp.title.recipe')
              : undoMode
                ? t('imp.title.undo')
                : t('imp.title.backup');
  // The state title change is announced (Checking, Restoring, Import recipe). The backup preview
  // announces its title with the warnings in one string, and the error layouts take focus and
  // read their full message, so none of these say the title twice (DR3-06, DR3-08).
  const speaksItself =
    state.phase === 'backup' || state.phase === 'error' || state.phase === 'failed';
  useAnnounce(speaksItself ? null : title, 0);

  // Cancel is hidden while restoring, and swipe-dismiss is blocked while busy (section 11.1).
  const restoring = state.phase === 'restoring';
  const closeLabel = t('common.cancel');
  return (
    <View style={{ flex: 1 }} testID="import-screen">
      <Stack.Screen
        options={{
          title,
          gestureEnabled: !flow.busy,
          headerBackVisible: false,
          headerLeft: () =>
            restoring ? null : Platform.OS === 'android' ? (
              <IconButton icon="close" accessibilityLabel={closeLabel} onPress={close} />
            ) : (
              <HeaderTextButton label={closeLabel} onPress={close} />
            ),
        }}
      />
      {state.phase === 'checking' ? <CheckingView stage={state.stage} onCancel={close} /> : null}
      {state.phase === 'error' ? (
        <ErrorView
          error={state.error}
          undoMode={undoMode}
          canPickAgain={flow.intent !== 'undoRestore'}
          onAnother={() => void flow.chooseAnother()}
          onClose={close}
          onGoBackup={flow.goBackup}
        />
      ) : null}
      {state.phase === 'backup' ? (
        <BackupPreview state={state} undoMode={undoMode} onRestore={() => void flow.restore()} />
      ) : null}
      {state.phase === 'recipe' ? (
        <RecipePreview state={state} onImport={() => void flow.importRecipe()} />
      ) : null}
      {state.phase === 'restoring' ? <RestoringView stage={state.stage} /> : null}
      {state.phase === 'failed' ? (
        <FailedView
          failure={state.failure}
          onTryAgain={() => void flow.restore()}
          onShareDiagnostics={diagnostics.open}
          onClose={close}
        />
      ) : null}
      {diagnostics.sheet}
    </View>
  );
}
