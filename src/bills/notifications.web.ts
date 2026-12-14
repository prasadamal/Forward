import type { Bill } from '../types';

/** Web version: no scheduled notifications (see reminders/notifications.web.ts). */
export async function syncBillReminders(_bills: Bill[], _details: boolean): Promise<void> {}

export async function cancelAllBillReminders(): Promise<void> {}

export function billIdFromResponse(_response: unknown): string | null {
  return null;
}
