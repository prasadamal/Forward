import type { Bill, Item } from '../types';
import { isWalletType } from '../types';
import { matchesDomain } from '../ingest/urls';
import { serviceByKey, ServiceDef, WATCH_SERVICES } from './services';

/**
 * "Want to watch": a list per streaming service. An item belongs to a service
 * when it was added to that list (`meta.watch`) or when it is a link from that
 * service's website (a Netflix link someone shared into Forward). Pure.
 */

export function watchServiceOf(item: Item): string | undefined {
  if (item.meta.watch?.service) return item.meta.watch.service;
  const url = item.meta.link?.finalUrl ?? item.url;
  if (!url) return undefined;
  return WATCH_SERVICES.find(s => matchesDomain(url, s.watch!))?.key;
}

export function isWatched(item: Item): boolean {
  return typeof item.meta.watch?.watchedAt === 'number';
}

function eligible(item: Item): boolean {
  return !item.trashedAt && !item.sensitive && !isWalletType(item.type);
}

export function watchlistFor(items: readonly Item[], service: string): { toWatch: Item[]; watched: Item[] } {
  const mine = items.filter(i => eligible(i) && watchServiceOf(i) === service);
  return {
    toWatch: mine.filter(i => !isWatched(i)).sort((a, b) => b.createdAt - a.createdAt),
    watched: mine.filter(isWatched).sort((a, b) => (b.meta.watch?.watchedAt ?? 0) - (a.meta.watch?.watchedAt ?? 0)),
  };
}

export interface WatchSuggestion {
  service: ServiceDef;
  bill: Bill;
  /** The newest few things still to watch. */
  items: Item[];
  total: number;
}

/**
 * "What to watch": for every streaming service you are paying for, the things
 * you wanted to watch there. Services you pay for with nothing on the list come
 * last, so the app can nudge you to add something (or to cancel).
 */
export function whatToWatch(bills: readonly Bill[], items: readonly Item[], perService = 3): WatchSuggestion[] {
  const seen = new Set<string>();
  const out: WatchSuggestion[] = [];
  for (const bill of bills) {
    const service = serviceByKey(bill.service);
    if (bill.ended || !service?.watch?.length || seen.has(service.key)) continue;
    seen.add(service.key);
    const { toWatch } = watchlistFor(items, service.key);
    out.push({ service, bill, items: toWatch.slice(0, perService), total: toWatch.length });
  }
  return out.sort((a, b) => b.total - a.total || a.service.name.localeCompare(b.service.name));
}
