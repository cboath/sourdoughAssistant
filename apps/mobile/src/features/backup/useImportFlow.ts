/**
 * The state machine behind IMPORT-PREVIEW (DS-04 section 11.2). It reads the in-memory session on
 * mount, checks the file, and exposes the actions each state offers. Nothing is written until the
 * user confirms, and every error state has written nothing.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, BackHandler } from 'react-native';
import { tp, t } from '../../lib/i18n';
import { logger } from '../../lib/logger';
import { leaveTo, routes } from '../../lib/nav';
import { qk } from '../../state/query-keys';
import { showSnackbar } from '../../state/snackbar';
import { confirm } from '../../ui/confirm';
import { haptic } from '../../ui/haptics';
import { useBackupEnv, useBackupService, useStartUndo } from './hooks';
import { pickFileForImport } from './picker';
import { ImportError, type CheckStage } from './import';
import type { RecipeImportPlan } from './recipeFile';
import {
  planCurrency,
  RestoreError,
  shownCountsOf,
  type CurrencyPlan,
  type RestoreFailure,
  type RestoreStage,
  type ShownCounts,
} from './restore';
import type { BackupFile } from './schema';
import { useImportSession, type ImportIntent, type ImportSession } from './store';
import type { SkippedLine } from './text';
import type { RecipeImportResult } from './service';

export type FlowError =
  | {
      code: ImportError['code'];
      details: ImportError['details'];
      moreCount: number;
      sizeBytes: number | null;
    }
  | { code: 'sessionMissing'; details: []; moreCount: 0; sizeBytes: null };

export type FlowState =
  | { phase: 'checking'; stage: CheckStage }
  | { phase: 'error'; error: FlowError }
  | {
      phase: 'backup';
      backup: BackupFile;
      upgraded: boolean;
      local: ShownCounts;
      shown: ShownCounts;
      currency: CurrencyPlan;
      phoneCurrency: string;
    }
  | {
      phase: 'recipe';
      plan: RecipeImportPlan;
      source: 'json' | 'text';
      skipped: SkippedLine[];
      /** A recipe picked while restoring (DS-04 section 11.8). */
      mixed: boolean;
      importing: boolean;
    }
  | { phase: 'restoring'; stage: RestoreStage }
  | { phase: 'failed'; failure: RestoreFailure };

const toFlowError = (error: unknown): FlowError => {
  if (error instanceof ImportError) {
    return {
      code: error.code,
      details: error.details,
      moreCount: error.moreCount,
      sizeBytes: error.sizeBytes,
    };
  }
  logger.error('backup.check_failed', error);
  return { code: 'readFailed', details: [], moreCount: 0, sizeBytes: null };
};

export function useImportFlow() {
  const router = useRouter();
  const service = useBackupService();
  const env = useBackupEnv();
  const queryClient = useQueryClient();
  const startUndo = useStartUndo();

  // The session is read once: clearing it on close must not re-render this screen into an error.
  const sessionRef = useRef<ImportSession | null>(useImportSession.getState().session);
  const [run, setRun] = useState(0);
  const [state, setState] = useState<FlowState>(() =>
    sessionRef.current
      ? { phase: 'checking', stage: 'size' }
      : { phase: 'error', error: sessionMissing() },
  );
  // The validated backup a failed restore can be retried with.
  const backupRef = useRef<BackupFile | null>(null);
  const intent: ImportIntent = sessionRef.current?.intent ?? 'restore';
  const undoMode = intent === 'undoRestore';
  const busy = state.phase === 'checking' || state.phase === 'restoring';

  // Keep the screen awake while checking and restoring (section 0.7).
  useEffect(() => {
    if (!busy) return undefined;
    activateKeepAwakeAsync('import').catch(() => undefined);
    return () => {
      deactivateKeepAwake('import').catch(() => undefined);
    };
  }, [busy]);

  // Closing, whatever the outcome: forget the session and delete our cache copy (never the safety copy).
  useEffect(
    () => () => {
      const session = sessionRef.current ?? useImportSession.getState().session;
      useImportSession.getState().clear();
      if (session?.ownsFile) env.files.remove(session.uri).catch(() => undefined);
    },
    [env],
  );

  const close = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace(routes.bakes);
  }, [router]);

  const finishRestore = useCallback(
    (recipes: number, bakes: number, wasUndo: boolean) => {
      haptic('success');
      // From onboarding too: no second Bakes on the stack, and Back from Bakes leaves the app.
      leaveTo(router, routes.bakes);
      if (wasUndo) {
        showSnackbar({ message: t('imp.undone') });
        return;
      }
      showSnackbar({
        message: t('imp.restored', {
          recipes: tp('imp.n.recipes', recipes),
          bakes: tp('imp.n.bakes', bakes),
        }),
        actionLabel: t('common.undo'),
        onAction: () => {
          service
            .safetyCopy()
            .then((copy) => {
              if (copy) startUndo(copy.uri, true);
            })
            .catch((error: unknown) => logger.error('backup.undo_lookup_failed', error));
        },
      });
    },
    [router, service, startUndo],
  );

  const doRestore = useCallback(
    async (backup: BackupFile) => {
      setState({ phase: 'restoring', stage: 'safety' });
      try {
        const result = await service.restore(backup, (stage) =>
          setState({ phase: 'restoring', stage }),
        );
        finishRestore(result.shown.recipes, result.shown.bakes, undoMode);
      } catch (error) {
        haptic('warning');
        setState({
          phase: 'failed',
          failure: error instanceof RestoreError ? error.code : 'transaction',
        });
      }
    },
    [finishRestore, service, undoMode],
  );

  // Check the file (again when the user picks another one).
  useEffect(() => {
    const session = sessionRef.current;
    if (!session) return undefined;
    let cancelled = false;
    setState({ phase: 'checking', stage: 'size' });
    (async () => {
      try {
        const checked = await service.check(session.uri, session.intent, (stage) => {
          if (!cancelled) setState({ phase: 'checking', stage });
        });
        if (cancelled) return;
        if (checked.kind === 'backup') {
          const phoneCurrency = await service.currency();
          const local = await service.localCounts();
          if (cancelled) return;
          backupRef.current = checked.backup;
          if (session.autoConfirm) {
            void doRestore(checked.backup);
            return;
          }
          setState({
            phase: 'backup',
            backup: checked.backup,
            upgraded: checked.upgraded,
            local,
            shown: shownCountsOf(checked.backup.data),
            currency: planCurrency(checked.backup, env.locale.deviceCurrency),
            phoneCurrency,
          });
        } else {
          const plan = await service.planRecipe(checked.recipe);
          if (cancelled) return;
          setState({
            phase: 'recipe',
            plan,
            source: checked.source,
            skipped: checked.skipped,
            mixed: session.intent === 'restore',
            importing: false,
          });
        }
      } catch (error) {
        if (!cancelled) {
          haptic('warning');
          setState({ phase: 'error', error: toFlowError(error) });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // `doRestore` changes identity with the router; a re-check must only follow a new file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, service, env]);

  // Android back is consumed while restoring (section 11.6).
  useEffect(() => {
    if (state.phase !== 'restoring') return undefined;
    let lastSaid = 0;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      // Back does nothing while restoring, and says so, at most every 2 seconds (DR3-07).
      const now = Date.now();
      if (now - lastSaid >= 2000) {
        lastSaid = now;
        AccessibilityInfo.announceForAccessibility(t('imp.restoring.wait'));
      }
      return true;
    });
    return () => subscription.remove();
  }, [state.phase]);

  /** The confirm alert, then the restore. Counts come from validated data and the database. */
  const restore = useCallback(async () => {
    const backup = backupRef.current;
    if (!backup || (state.phase !== 'backup' && state.phase !== 'failed')) return;
    const local = await service.localCounts();
    const shown = shownCountsOf(backup.data);
    const yes = await confirm({
      title: undoMode ? t('imp.confirmUndo.t') : t('imp.confirm.t'),
      message: t('imp.confirm.m', {
        localRecipes: tp('imp.n.recipes', local.recipes),
        localPantry: tp('imp.n.pantry', local.pantryItems),
        localBakes: tp('imp.n.bakes', local.bakes),
        recipes: tp('imp.n.recipes', shown.recipes),
        pantry: tp('imp.n.pantry', shown.pantryItems),
        bakes: tp('imp.n.bakes', shown.bakes),
      }),
      confirmLabel: undoMode ? t('imp.confirmUndo.put') : t('imp.confirm.replace'),
      cancelLabel: t('common.cancel'),
      destructive: true,
    });
    if (yes) await doRestore(backup);
  }, [doRestore, service, state.phase, undoMode]);

  const importRecipe = useCallback(async () => {
    if (state.phase !== 'recipe' || state.importing) return;
    const { plan } = state;
    setState({ ...state, importing: true });
    try {
      const result: RecipeImportResult = await service.importRecipe(plan);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: qk.recipes.all }),
        queryClient.invalidateQueries({ queryKey: qk.pantry.all }),
      ]);
      haptic('success');
      router.dismissAll();
      router.push(routes.recipe(result.recipeId));
      showSnackbar({
        message: t('imp.recipe.done'),
        actionLabel: t('common.undo'),
        onAction: () => {
          service
            .undoRecipeImport(result)
            .then(async () => {
              await Promise.all([
                queryClient.invalidateQueries({ queryKey: qk.recipes.all }),
                queryClient.invalidateQueries({ queryKey: qk.pantry.all }),
              ]);
              router.replace(routes.recipes);
              showSnackbar({ message: t('imp.recipe.undone') });
            })
            .catch((error: unknown) => logger.error('backup.recipe_undo_failed', error));
        },
      });
    } catch (error) {
      logger.error('backup.recipe_import_failed', error);
      haptic('warning');
      setState({ ...state, importing: false });
      showSnackbar({
        message: t('common.saveFailed'),
        actionLabel: t('common.retry'),
        onAction: () => void importRecipe(),
      });
    }
  }, [queryClient, router, service, state]);

  /** "Choose another file": the picker runs again; cancelling leaves the error showing. */
  const chooseAnother = useCallback(async () => {
    const previous = sessionRef.current;
    if (!previous || previous.intent === 'undoRestore') return;
    try {
      if (!(await pickFileForImport(previous.intent))) return;
    } catch (error) {
      logger.error('backup.pick_failed', error);
      return;
    }
    const next = useImportSession.getState().session;
    if (next) {
      if (previous.ownsFile) env.files.remove(previous.uri).catch(() => undefined);
      sessionRef.current = next;
      setRun((n) => n + 1);
    }
  }, [env]);

  const goBackup = useCallback(() => {
    router.dismissAll();
    router.push(routes.settingsBackup);
  }, [router]);

  return {
    state,
    intent,
    undoMode,
    busy,
    close,
    restore,
    importRecipe,
    chooseAnother,
    goBackup,
  };
}

function sessionMissing(): FlowError {
  return { code: 'sessionMissing', details: [], moreCount: 0, sizeBytes: null };
}
