import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import type { Occasion } from '../types';
import { configureReminders } from '../reminders/notifications';
import { OCCASION_PREFIX, occasionNotifications } from './plan';

/** Birthday and anniversary reminders, scheduled on the phone. Same privacy rule as bills: names only when turned on. */

const CHANNEL = 'occasions';
let channelReady = false;

async function ensureChannel(): Promise<void> {
  await configureReminders();
  if (channelReady || Platform.OS !== 'android') return;
  channelReady = true;
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'Birthdays & anniversaries',
    description: 'Reminders before birthdays and anniversaries you keep in Forward',
    importance: Notifications.AndroidImportance.DEFAULT,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
  });
}

let running: Promise<void> = Promise.resolve();
let latest: { list: Occasion[]; details: boolean } | null = null;

export function syncOccasionReminders(list: Occasion[], details: boolean): Promise<void> {
  latest = { list, details };
  running = running.then(async () => {
    const current = latest;
    if (!current) return;
    latest = null;
    try {
      const permission = await Notifications.getPermissionsAsync();
      if (!permission.granted) return;
      await ensureChannel();
      const wanted = occasionNotifications(current.list, Date.now(), current.details);
      const want = new Set(wanted.map(w => w.identifier));
      const ours = (await Notifications.getAllScheduledNotificationsAsync())
        .map(n => n.identifier)
        .filter(id => id.startsWith(OCCASION_PREFIX));
      const have = new Set(ours);
      for (const id of ours) if (!want.has(id)) await Notifications.cancelScheduledNotificationAsync(id);
      for (const n of wanted) {
        if (have.has(n.identifier)) continue;
        await Notifications.scheduleNotificationAsync({
          identifier: n.identifier,
          content: { title: 'Forward', body: n.body, data: { kind: 'occasion', occasionId: n.occasionId } },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: n.at, channelId: CHANNEL },
        });
      }
    } catch {
      // Best effort.
    }
  });
  return running;
}

export async function cancelAllOccasionReminders(): Promise<void> {
  try {
    for (const n of await Notifications.getAllScheduledNotificationsAsync()) {
      if (n.identifier.startsWith(OCCASION_PREFIX)) await Notifications.cancelScheduledNotificationAsync(n.identifier);
    }
  } catch {
    // Nothing scheduled.
  }
}

export function occasionIdFromResponse(response: Notifications.NotificationResponse | null): string | null {
  const data = response?.notification.request.content.data;
  return data?.kind === 'occasion' && typeof data.occasionId === 'string' ? data.occasionId : null;
}
