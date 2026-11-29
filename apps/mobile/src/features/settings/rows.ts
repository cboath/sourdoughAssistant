/** The Reminders row and status card state, from the permission store (DS-04 sections 4.2 and 8.1). */
import type { PermissionsState } from '../notifications/store';

export type ReminderState = 'unknown' | 'on' | 'late' | 'off' | 'unset';

export function reminderState(
  s: Pick<PermissionsState, 'notifications' | 'exactAlarm'>,
): ReminderState {
  if (s.notifications === 'unknown') return 'unknown';
  if (s.notifications === 'denied') return 'off';
  if (s.notifications === 'undetermined') return 'unset';
  return s.exactAlarm === 'denied' ? 'late' : 'on';
}
