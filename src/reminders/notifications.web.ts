import { Item } from '../types';

/**
 * Web version: browsers can't schedule a notification for later without a
 * push server, and Adukku has no server. Reminders still show under "Due"
 * inside the app.
 */
export async function configureReminders(): Promise<void> {}

export async function ensureReminderPermission(): Promise<boolean> {
  return false;
}

export async function syncReminders(_items: Item[]): Promise<void> {}

export async function cancelAllReminders(): Promise<void> {}

export function reminderItemId(_response: unknown): string | null {
  return null;
}
