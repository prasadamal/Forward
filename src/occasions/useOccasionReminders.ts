import { useEffect, useState } from 'react';
import * as Notifications from 'expo-notifications';
import { navigationRef } from '../navigation/navigationRef';
import { useVault } from '../store/vault';
import { cancelAllOccasionReminders, occasionIdFromResponse, syncOccasionReminders } from './notifications';

/** Keeps birthday reminders in step with the vault and opens the list when one is tapped. */
export function useOccasionReminders(ready: boolean): void {
  const status = useVault(s => s.status);
  const occasions = useVault(s => s.occasions);
  const details = useVault(s => s.settings.billDetailsInNotifications);
  const [tapped, setTapped] = useState(false);

  useEffect(() => {
    if (occasionIdFromResponse(Notifications.getLastNotificationResponse())) setTapped(true);
    const sub = Notifications.addNotificationResponseReceivedListener(r => {
      if (occasionIdFromResponse(r)) setTapped(true);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (status !== 'unlocked') return;
    const timer = setTimeout(() => void syncOccasionReminders(occasions, details), 700);
    return () => clearTimeout(timer);
  }, [status, occasions, details]);

  useEffect(() => {
    if (status === 'setup') void cancelAllOccasionReminders();
  }, [status]);

  useEffect(() => {
    if (!tapped || !ready || !navigationRef.isReady()) return;
    setTapped(false);
    Notifications.clearLastNotificationResponse();
    navigationRef.navigate('Occasions');
  }, [tapped, ready]);
}
