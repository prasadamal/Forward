import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import type { Bill } from '../types';
import { configureReminders } from '../reminders/notifications';
import { BILL_PREFIX, billNotifications, planBillSync } from './plan';

/**
 * Local notifications for bills, scheduled on the phone (no server, no push
 * token). The vault is the source of truth; this keeps the phone's schedule in
 * step after every change. Text is generic unless the person turns on
 * Settings › Bills › Show names in reminders.
 */

const CHANNEL = 'bills';
let channelReady = false;

async function ensureChannel(): Promise<void> {
  await configureReminders();
  if (channelReady || Platform.OS !== 'android') return;
  channelReady = true;
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'Bills & subscriptions',
    description: 'Reminders before bills, subscriptions and free trials are due',
    importance: Notifications.AndroidImportance.DEFAULT,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
  });
}

let running: Promise<void> = Promise.resolve();
let latest: { bills: Bill[]; details: boolean } | null = null;

/** Never throws; a failure leaves the in-app list working and the next change tries again. */
export function syncBillReminders(bills: Bill[], details: boolean): Promise<void> {
  latest = { bills, details };
  running = running.then(async () => {
    const current = latest;
    if (!current) return;
    latest = null;
    try {
      const permission = await Notifications.getPermissionsAsync();
      if (!permission.granted) return;
      await ensureChannel();
      const wanted = billNotifications(current.bills, Date.now(), current.details);
      const scheduled = (await Notifications.getAllScheduledNotificationsAsync()).map(n => n.identifier);
      const plan = planBillSync(wanted, scheduled);
      for (const id of plan.cancel) await Notifications.cancelScheduledNotificationAsync(id);
      for (const n of plan.schedule) {
        await Notifications.scheduleNotificationAsync({
          identifier: n.identifier,
          content: { title: n.title, body: n.body, data: { kind: 'bill', billId: n.billId } },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: n.at, channelId: CHANNEL },
        });
      }
    } catch {
      // Best effort.
    }
  });
  return running;
}

export async function cancelAllBillReminders(): Promise<void> {
  try {
    for (const n of await Notifications.getAllScheduledNotificationsAsync()) {
      if (n.identifier.startsWith(BILL_PREFIX)) await Notifications.cancelScheduledNotificationAsync(n.identifier);
    }
  } catch {
    // Nothing scheduled, or notifications unavailable.
  }
}

export function billIdFromResponse(response: Notifications.NotificationResponse | null): string | null {
  const data = response?.notification.request.content.data;
  return data?.kind === 'bill' && typeof data.billId === 'string' ? data.billId : null;
}
