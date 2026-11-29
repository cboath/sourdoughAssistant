/** Write helpers shared by every SET-* screen (DS-04 section 0.3). */
import type { SettingsPatch } from '../../../db/types';
import { useCallback, useEffect, useRef } from 'react';
import { t } from '../../../lib/i18n';
import { logger } from '../../../lib/logger';
import { showSnackbar } from '../../../state/snackbar';
import { useSettings } from '../../../state/settings';
import { haptic } from '../../../ui/haptics';

/**
 * `save(patch)` writes through the settings store. The store only changes after the write
 * succeeds, so a control bound to it reverts by itself on failure. A failure also buzzes and shows
 * "Couldn't save" with Retry, which re-sends the same patch. Resolves true when saved.
 */
export function useSaveSettings(): (patch: SettingsPatch) => Promise<boolean> {
  const update = useSettings((s) => s.update);
  return useCallback(
    async function save(patch: SettingsPatch): Promise<boolean> {
      try {
        await update(patch);
        return true;
      } catch (error) {
        logger.error('settings.save_failed', error);
        haptic('warning');
        showSnackbar({
          message: t('common.saveFailed'),
          actionLabel: t('common.retry'),
          onAction: () => void save(patch),
        });
        return false;
      }
    },
    [update],
  );
}

/**
 * Collects rapid changes (a held stepper button) and writes them once, `delayMs` after the last
 * one. Pending changes are written when the screen closes. `onFailed` runs when the write fails,
 * so the screen can show the saved value again.
 */
export function useDebouncedSave(
  delayMs = 400,
  onFailed?: () => void,
): { schedule: (patch: SettingsPatch) => void; flush: () => void } {
  const save = useSaveSettings();
  const pending = useRef<SettingsPatch | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const failed = useRef(onFailed);
  failed.current = onFailed;

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const patch = pending.current;
    pending.current = null;
    if (!patch) return;
    void save(patch).then((ok) => {
      if (!ok) failed.current?.();
    });
  }, [save]);

  const schedule = useCallback(
    (patch: SettingsPatch) => {
      pending.current = { ...pending.current, ...patch };
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, delayMs);
    },
    [delayMs, flush],
  );

  useEffect(() => flush, [flush]);
  return { schedule, flush };
}
