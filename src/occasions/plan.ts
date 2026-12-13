import type { Occasion } from '../types';
import { daysUntil, noonOf } from '../bills/plan';

/**
 * Birthdays and anniversaries: the next time each comes round, how old or how
 * many years, and the reminders the phone should have. Pure functions.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function lastDay(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

/** Local noon of the next time this date comes round (today counts). 29 Feb falls on 28 Feb in other years. */
export function nextOccurrence(o: Pick<Occasion, 'month' | 'day'>, now: number): number {
  const year = new Date(now).getFullYear();
  const thisYear = noonOf(year, o.month, Math.min(o.day, lastDay(year, o.month)));
  if (daysUntil(thisYear, now) >= 0) return thisYear;
  return noonOf(year + 1, o.month, Math.min(o.day, lastDay(year + 1, o.month)));
}

/** "turns 30", "30 years": the age or the years on the next occurrence. */
export function yearsOn(o: Pick<Occasion, 'year' | 'kind' | 'month' | 'day'>, now: number): string | undefined {
  if (!o.year) return undefined;
  const n = new Date(nextOccurrence(o, now)).getFullYear() - o.year;
  if (n <= 0 || n > 150) return undefined;
  return o.kind === 'birthday' ? `turns ${n}` : `${n} ${n === 1 ? 'year' : 'years'}`;
}

export function dateLabel(o: Pick<Occasion, 'month' | 'day'>): string {
  return `${o.day} ${MONTHS[o.month]}`;
}

/** "Today", "Tomorrow", "In 5 days", "On 14 Feb". */
export function whenLabel(o: Pick<Occasion, 'month' | 'day'>, now: number): { text: string; days: number } {
  const days = daysUntil(nextOccurrence(o, now), now);
  if (days === 0) return { text: 'Today', days };
  if (days === 1) return { text: 'Tomorrow', days };
  if (days <= 13) return { text: `In ${days} days`, days };
  return { text: `On ${dateLabel(o)}`, days };
}

export const OCCASION_EMOJI: Record<Occasion['kind'], string> = { birthday: '🎂', anniversary: '💍', other: '🎉' };

export function sortByNext(list: readonly Occasion[], now: number): Occasion[] {
  return [...list].sort((a, b) => nextOccurrence(a, now) - nextOccurrence(b, now) || a.name.localeCompare(b.name));
}

/** Occasions today or within `days`. */
export function upcoming(list: readonly Occasion[], now: number, days = 7): Occasion[] {
  return sortByNext(list, now).filter(o => daysUntil(nextOccurrence(o, now), now) <= days);
}

// ── Notifications ──

export const OCCASION_PREFIX = 'forward-occasion:';
export const MAX_OCCASION_NOTIFICATIONS = 8;
const REMIND_HOUR = 9;

export interface OccasionNotification {
  identifier: string;
  occasionId: string;
  at: number;
  body: string;
}

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** One reminder `remindDays` before (9 am) and one on the day (9 am). Names only when details are on. */
export function occasionNotifications(list: readonly Occasion[], now: number, showDetails: boolean): OccasionNotification[] {
  const out: OccasionNotification[] = [];
  for (const o of list) {
    const next = nextOccurrence(o, now);
    const d = new Date(next);
    const moments = [0, ...(o.remindDays > 0 ? [o.remindDays] : [])];
    for (const before of moments) {
      const at = new Date(d.getFullYear(), d.getMonth(), d.getDate() - before, REMIND_HOUR, 0, 0, 0).getTime();
      if (at <= now) continue;
      const when = before === 0 ? 'today' : before === 1 ? 'tomorrow' : `in ${before} days`;
      const what = o.kind === 'birthday' ? 'birthday' : o.kind === 'anniversary' ? 'anniversary' : 'day';
      const body = showDetails ? `${o.name}'s ${what} is ${when}.` : `A ${what} you track in Forward is ${when}.`;
      out.push({ identifier: `${OCCASION_PREFIX}${o.id}:${at}:${hash(body)}`, occasionId: o.id, at, body });
    }
  }
  return out.sort((a, b) => a.at - b.at).slice(0, MAX_OCCASION_NOTIFICATIONS);
}

// ── Contacts file (.vcf) ──

export interface ParsedContactDate {
  name: string;
  kind: Occasion['kind'];
  month: number;
  day: number;
  year?: number;
}

/**
 * Birthdays and anniversaries from a contacts export (.vcf, from Google Contacts
 * or the phone's Contacts app). Forward never asks for access to contacts.
 */
export function parseVcf(text: string): ParsedContactDate[] {
  const out: ParsedContactDate[] = [];
  // Folded lines (a space at the start) continue the previous one.
  const unfolded = text.replace(/\r?\n[ \t]/g, '');
  for (const card of unfolded.split(/BEGIN:VCARD/i).slice(1)) {
    const lines = card.split(/\r?\n/);
    const field = (name: string) => lines.find(l => new RegExp(`^(item\\d+\\.)?${name}[;:]`, 'i').test(l));
    const value = (line?: string) => (line ? line.slice(line.indexOf(':') + 1).trim() : '');
    const fn = value(field('FN')) || value(field('N')).split(';').filter(Boolean).reverse().join(' ');
    const name = fn.replace(/\\,/g, ',').trim();
    if (!name) continue;
    const dates: [string | undefined, Occasion['kind']][] = [
      [field('BDAY'), 'birthday'],
      [field('ANNIVERSARY') ?? field('X-ANNIVERSARY'), 'anniversary'],
    ];
    for (const [line, kind] of dates) {
      const d = parseVcfDate(value(line));
      if (d) out.push({ name, kind, ...d });
    }
  }
  return out;
}

/** 1990-05-14, 19900514, --05-14, --0514. */
export function parseVcfDate(raw: string): { month: number; day: number; year?: number } | null {
  const v = raw.replace(/T.*$/, '').trim();
  let m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(v);
  let year: number | undefined;
  let month: number;
  let day: number;
  if (m) {
    year = +m[1];
    month = +m[2] - 1;
    day = +m[3];
    // Apple and Google write 1604 (or 0000) when the year isn't known.
    if (year < 1900) year = undefined;
  } else if ((m = /^--(\d{2})-?(\d{2})$/.exec(v))) {
    month = +m[1] - 1;
    day = +m[2];
  } else return null;
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  return { month, day, year };
}
