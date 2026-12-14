import type { Occasion } from '../types';

/** Web version: no scheduled notifications (see reminders/notifications.web.ts). */
export async function syncOccasionReminders(_list: Occasion[], _details: boolean): Promise<void> {}

export async function cancelAllOccasionReminders(): Promise<void> {}

export function occasionIdFromResponse(_response: unknown): string | null {
  return null;
}
