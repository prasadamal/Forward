import type { BillCycle, BillKind } from '../types';

/**
 * Ready-made tiles for "Add a bill". Picking one fills in the name, icon and
 * how often it repeats; the person only chooses the date (and the amount, if
 * they like). Prices are never filled in: they change too often to be right.
 *
 * `watch` lists the websites a streaming service's links come from, so links
 * saved from Netflix, Prime Video or JioHotstar show up in "Want to watch".
 */

export type ServiceGroup = 'streaming' | 'apps' | 'shopping' | 'bills' | 'cards';

export interface ServiceDef {
  key: string;
  name: string;
  emoji: string;
  group: ServiceGroup;
  kind: BillKind;
  cycle: BillCycle;
  /** Days before the due date to remind (default 2). */
  remindDays?: number;
  /** Domains of a streaming service, for its "Want to watch" list. */
  watch?: string[];
}

export const SERVICE_GROUPS: { key: ServiceGroup; label: string }[] = [
  { key: 'streaming', label: 'Streaming' },
  { key: 'apps', label: 'Music, cloud & apps' },
  { key: 'shopping', label: 'Shopping & food' },
  { key: 'bills', label: 'Home bills' },
  { key: 'cards', label: 'Cards, loans & trials' },
];

export const SERVICES: ServiceDef[] = [
  // Streaming (these get a "Want to watch" list)
  { key: 'netflix', name: 'Netflix', emoji: '🎬', group: 'streaming', kind: 'subscription', cycle: 'monthly', watch: ['netflix.com'] },
  {
    key: 'prime-video',
    name: 'Prime Video',
    emoji: '📺',
    group: 'streaming',
    kind: 'subscription',
    cycle: 'monthly',
    watch: ['primevideo.com', 'amazon.in/gp/video', 'amazon.com/gp/video'],
  },
  {
    key: 'jiohotstar',
    name: 'JioHotstar',
    emoji: '⭐',
    group: 'streaming',
    kind: 'subscription',
    cycle: 'quarterly',
    watch: ['hotstar.com', 'jiohotstar.com', 'jiocinema.com'],
  },
  { key: 'sonyliv', name: 'SonyLIV', emoji: '📡', group: 'streaming', kind: 'subscription', cycle: 'yearly', watch: ['sonyliv.com'] },
  { key: 'zee5', name: 'ZEE5', emoji: '🎞️', group: 'streaming', kind: 'subscription', cycle: 'yearly', watch: ['zee5.com'] },
  { key: 'apple-tv', name: 'Apple TV+', emoji: '🍎', group: 'streaming', kind: 'subscription', cycle: 'monthly', watch: ['tv.apple.com'] },
  { key: 'disney-plus', name: 'Disney+', emoji: '🏰', group: 'streaming', kind: 'subscription', cycle: 'monthly', watch: ['disneyplus.com'] },
  { key: 'aha', name: 'aha', emoji: '🎥', group: 'streaming', kind: 'subscription', cycle: 'yearly', watch: ['aha.video'] },
  { key: 'mubi', name: 'MUBI', emoji: '🎦', group: 'streaming', kind: 'subscription', cycle: 'monthly', watch: ['mubi.com'] },
  { key: 'crunchyroll', name: 'Crunchyroll', emoji: '🍥', group: 'streaming', kind: 'subscription', cycle: 'monthly', watch: ['crunchyroll.com'] },

  // Music, cloud & apps
  { key: 'spotify', name: 'Spotify', emoji: '🎧', group: 'apps', kind: 'subscription', cycle: 'monthly' },
  { key: 'youtube-premium', name: 'YouTube Premium', emoji: '▶️', group: 'apps', kind: 'subscription', cycle: 'monthly' },
  { key: 'apple-one', name: 'Apple One / Music', emoji: '🎵', group: 'apps', kind: 'subscription', cycle: 'monthly' },
  { key: 'icloud', name: 'iCloud+', emoji: '☁️', group: 'apps', kind: 'subscription', cycle: 'monthly' },
  { key: 'google-one', name: 'Google One', emoji: '🌥️', group: 'apps', kind: 'subscription', cycle: 'monthly' },
  { key: 'chatgpt', name: 'ChatGPT Plus', emoji: '🤖', group: 'apps', kind: 'subscription', cycle: 'monthly' },
  { key: 'claude', name: 'Claude Pro', emoji: '✳️', group: 'apps', kind: 'subscription', cycle: 'monthly' },
  { key: 'gemini', name: 'Google AI Pro', emoji: '✨', group: 'apps', kind: 'subscription', cycle: 'monthly' },

  // Shopping & food
  { key: 'amazon-prime', name: 'Amazon Prime', emoji: '📦', group: 'shopping', kind: 'subscription', cycle: 'yearly' },
  { key: 'swiggy-one', name: 'Swiggy One', emoji: '🛵', group: 'shopping', kind: 'subscription', cycle: 'quarterly' },
  { key: 'zomato-gold', name: 'Zomato Gold', emoji: '🍽️', group: 'shopping', kind: 'subscription', cycle: 'quarterly' },

  // Home bills
  { key: 'electricity', name: 'Electricity', emoji: '⚡', group: 'bills', kind: 'bill', cycle: 'monthly', remindDays: 3 },
  { key: 'mobile', name: 'Mobile recharge / postpaid', emoji: '📱', group: 'bills', kind: 'bill', cycle: 'monthly' },
  { key: 'broadband', name: 'Broadband / Wi-Fi', emoji: '🌐', group: 'bills', kind: 'bill', cycle: 'monthly' },
  { key: 'dth', name: 'DTH / cable TV', emoji: '📡', group: 'bills', kind: 'bill', cycle: 'monthly' },
  { key: 'gas', name: 'Gas', emoji: '🔥', group: 'bills', kind: 'bill', cycle: 'monthly' },
  { key: 'water', name: 'Water', emoji: '🚰', group: 'bills', kind: 'bill', cycle: 'monthly' },
  { key: 'rent', name: 'Rent', emoji: '🏠', group: 'bills', kind: 'bill', cycle: 'monthly', remindDays: 3 },
  { key: 'maintenance', name: 'Society maintenance', emoji: '🏢', group: 'bills', kind: 'bill', cycle: 'monthly' },
  { key: 'gym', name: 'Gym', emoji: '🏋️', group: 'bills', kind: 'subscription', cycle: 'monthly' },
  { key: 'school-fees', name: 'School fees', emoji: '🎒', group: 'bills', kind: 'bill', cycle: 'quarterly', remindDays: 7 },
  { key: 'insurance', name: 'Insurance premium', emoji: '🛡️', group: 'bills', kind: 'bill', cycle: 'yearly', remindDays: 7 },

  // Cards, loans & trials
  { key: 'credit-card', name: 'Credit card bill', emoji: '💳', group: 'cards', kind: 'card', cycle: 'monthly', remindDays: 3 },
  { key: 'loan-emi', name: 'Loan EMI', emoji: '🏦', group: 'cards', kind: 'bill', cycle: 'monthly', remindDays: 3 },
  { key: 'free-trial', name: 'Free trial', emoji: '⏳', group: 'cards', kind: 'trial', cycle: 'once', remindDays: 1 },
  { key: 'other', name: 'Something else', emoji: '🧾', group: 'cards', kind: 'bill', cycle: 'monthly' },
];

const BY_KEY = new Map(SERVICES.map(s => [s.key, s]));

export function serviceByKey(key: string | undefined): ServiceDef | undefined {
  return key ? BY_KEY.get(key) : undefined;
}

/** Streaming services that have a "Want to watch" list. */
export const WATCH_SERVICES: ServiceDef[] = SERVICES.filter(s => s.watch?.length);

export function isWatchService(key: string | undefined): boolean {
  return !!serviceByKey(key)?.watch?.length;
}
