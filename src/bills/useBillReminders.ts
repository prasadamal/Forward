import { useEffect, useState } from 'react';
import * as Notifications from 'expo-notifications';
import { navigationRef } from '../navigation/navigationRef';
import { useVault } from '../store/vault';
import { billIdFromResponse, cancelAllBillReminders, syncBillReminders } from './notifications';

/**
 * Keeps bill reminders in step with the vault and opens the bill when one is
 * tapped. A tap while locked waits for the unlock.
 */
export function useBillReminders(ready: boolean): void {
  const status = useVault(s => s.status);
  const bills = useVault(s => s.bills);
  const details = useVault(s => s.settings.billDetailsInNotifications);
  const [tapped, setTapped] = useState<string | null>(null);

  useEffect(() => {
    const launch = billIdFromResponse(Notifications.getLastNotificationResponse());
    if (launch) setTapped(launch);
    const sub = Notifications.addNotificationResponseReceivedListener(r => {
      const id = billIdFromResponse(r);
      if (id) setTapped(id);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (status !== 'unlocked') return;
    const timer = setTimeout(() => void syncBillReminders(bills, details), 500);
    return () => clearTimeout(timer);
  }, [status, bills, details]);

  useEffect(() => {
    if (status === 'setup') void cancelAllBillReminders();
  }, [status]);

  useEffect(() => {
    if (!tapped || !ready || !navigationRef.isReady()) return;
    setTapped(null);
    Notifications.clearLastNotificationResponse();
    if (bills.some(b => b.id === tapped)) navigationRef.navigate('BillEdit', { billId: tapped });
    else navigationRef.navigate('Tabs', { screen: 'Bills' });
  }, [tapped, ready, bills]);
}
