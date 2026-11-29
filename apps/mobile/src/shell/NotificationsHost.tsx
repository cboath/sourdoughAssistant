import { useRepositories } from '../state/repositories';
import { useExpireSafetyCopyAtStart } from '../features/backup/hooks';
import { useNotificationLifecycle } from '../features/notifications/hooks/useNotificationLifecycle';
import { useNotificationTaps } from '../features/notifications/hooks/useNotificationTaps';

/**
 * Starts the notification service, handles taps and expires an old safety copy. Mount once, inside the DB gate (it needs the
 * repositories) and inside the navigator (taps navigate). Renders nothing.
 */
export function NotificationsHost() {
  const repos = useRepositories();
  useNotificationLifecycle(repos);
  useNotificationTaps();
  useExpireSafetyCopyAtStart();
  return null;
}
