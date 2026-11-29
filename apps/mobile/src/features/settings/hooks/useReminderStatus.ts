import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { logger } from '../../../lib/logger';
import { getNotificationService, reconcileNotifications } from '../../notifications/instance';
import { usePermissions } from '../../notifications/store';
import { reminderState, type ReminderState } from '../rows';

/** Re-reads the OS permission state. Never throws. */
export async function refreshReminderPermissions(): Promise<void> {
  try {
    await getNotificationService()?.refreshPermissions();
  } catch (error) {
    logger.error('settings.permission_refresh_failed', error);
  }
}

/**
 * The reminder state for the Settings row and the Reminders screen. It is re-read when the screen
 * gains focus (returning from the system settings page). `onNowOn` runs when the state changes from
 * off or unset to granted while the screen is open; that also rebuilds the OS queue (ADR 0011).
 */
export function useReminderStatus(onNowOn?: () => void): ReminderState {
  const notifications = usePermissions((s) => s.notifications);
  const exactAlarm = usePermissions((s) => s.exactAlarm);
  const state = reminderState({ notifications, exactAlarm });
  const previous = useRef<typeof notifications>(notifications);

  useFocusEffect(
    useCallback(() => {
      void refreshReminderPermissions();
    }, []),
  );

  useEffect(() => {
    const before = previous.current;
    previous.current = notifications;
    if ((before === 'denied' || before === 'undetermined') && notifications === 'granted') {
      void reconcileNotifications({ mode: 'rebuild' });
      onNowOn?.();
    }
    // `onNowOn` is read at the moment of change only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notifications]);

  return state;
}
