import type { Bill, Item, MoneyEntry, Occasion } from '../types';
import { billNextDue, dayNoon, daysUntil, noonOf } from '../bills/plan';
import { leftToPay } from './plan';
import { nextOccurrence, OCCASION_EMOJI } from '../occasions/plan';
import { ticketEmoji } from '../wallet/tickets';

/**
 * The money calendar: when each bill falls, when salary comes, and how much the
 * bills before payday add up to. Pure functions, unit-tested.
 */

export type CalKind = 'bill' | 'salary' | 'birthday' | 'ticket';

export interface CalEvent {
  /** Local noon of the day it falls on (an overdue bill sits on today). */
  day: number;
  kind: CalKind;
  title: string;
  emoji: string;
  amount?: number;
  currency: string;
  billId?: string;
  itemId?: string;
  /** A bill whose due date has already passed. */
  overdue?: boolean;
  /** Paid automatically (card or UPI mandate). */
  auto?: boolean;
}

export interface MoneyCalendar {
  events: CalEvent[];
  /** Next payday, when it's known (set in the calendar, or the day the last salary came). */
  payday?: { day: number; amount?: number };
  /** Last day the calendar covers: payday (at least two weeks out), or 30 days ahead. */
  until: number;
  /** Bills due before payday, overdue ones included. */
  neededBefore: number;
  /** Bills due on payday itself (rent often is). */
  onPayday: number;
  overdueCount: number;
}

const DAY = 24 * 60 * 60 * 1000;

function lastDay(y: number, m: number): number {
  return new Date(y, m + 1, 0).getDate();
}

/** The latest salary logged. */
export function lastSalary(entries: readonly MoneyEntry[]): MoneyEntry | undefined {
  let best: MoneyEntry | undefined;
  for (const e of entries) if (e.kind === 'income' && e.category === 'salary' && (!best || e.at > best.at)) best = e;
  return best;
}

/** Day of the month salary comes: the setting, or the day the last salary was logged. */
export function salaryDayOf(setting: number, entries: readonly MoneyEntry[]): number | undefined {
  if (setting >= 1 && setting <= 31) return setting;
  const last = lastSalary(entries);
  return last ? new Date(last.at).getDate() : undefined;
}

/** Local noon of the next payday on `day` (today counts); 31 means the month's last day. */
export function nextPayday(day: number, now: number): number {
  const d = new Date(now);
  const at = (y: number, m: number) => noonOf(y, m, Math.min(day, lastDay(y, m)));
  const thisMonth = at(d.getFullYear(), d.getMonth());
  if (daysUntil(thisMonth, now) >= 0) return thisMonth;
  const next = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  return at(next.getFullYear(), next.getMonth());
}

export function buildMoneyCalendar(input: {
  bills: readonly Bill[];
  entries: readonly MoneyEntry[];
  occasions: readonly Occasion[];
  items: readonly Item[];
  now: number;
  salaryDay: number;
  currency: string;
}): MoneyCalendar {
  const { bills, entries, occasions, items, now, currency } = input;
  const today = dayNoon(now);
  const sDay = salaryDayOf(input.salaryDay, entries);
  const salary = lastSalary(entries);
  const pay = sDay ? nextPayday(sDay, now) : undefined;
  const until = pay ? Math.max(pay, today + 14 * DAY) : today + 30 * DAY;
  const events: CalEvent[] = [];

  for (const b of bills) {
    if (b.ended) continue;
    let due: number | null = b.dueAt;
    let first = true;
    let guard = 0;
    while (due !== null && dayNoon(due) <= until && guard++ < 60) {
      const amount = first ? leftToPay(b, entries) : b.amount;
      const overdue = daysUntil(due, now) < 0;
      if (!(first && b.amount && amount === 0)) {
        events.push({
          day: overdue ? today : dayNoon(due),
          kind: 'bill',
          title: b.kind === 'trial' ? `${b.name} trial ends` : b.name,
          emoji: b.emoji,
          amount: b.kind === 'trial' ? undefined : amount,
          currency: b.currency,
          billId: b.id,
          overdue: overdue || undefined,
          auto: b.autopay || undefined,
        });
      }
      first = false;
      due = billNextDue({ ...b, dueAt: due });
    }
  }

  if (sDay && pay) {
    for (let p = pay; p <= until; p = nextPayday(sDay, p + DAY)) {
      events.push({ day: p, kind: 'salary', title: 'Salary', emoji: '💰', amount: salary?.amount, currency: salary?.currency ?? currency });
    }
  }

  for (const o of occasions) {
    const at = nextOccurrence(o, now);
    if (at <= until) {
      const what = o.kind === 'birthday' ? 'birthday' : o.kind === 'anniversary' ? 'anniversary' : 'day';
      events.push({ day: at, kind: 'birthday', title: `${o.name}'s ${what}`, emoji: OCCASION_EMOJI[o.kind], currency });
    }
  }

  for (const i of items) {
    const t = i.meta.ticket;
    if (!t || i.trashedAt || t.startsAt < now - 3 * 60 * 60 * 1000 || dayNoon(t.startsAt) > until) continue;
    events.push({ day: dayNoon(t.startsAt), kind: 'ticket', title: i.title || 'Ticket', emoji: ticketEmoji(t.kind), currency, itemId: i.id });
  }

  const order: Record<CalKind, number> = { bill: 0, ticket: 1, birthday: 2, salary: 3 };
  events.sort((a, b) => a.day - b.day || order[a.kind] - order[b.kind] || a.title.localeCompare(b.title));

  let neededBefore = 0;
  let onPayday = 0;
  let overdueCount = 0;
  for (const e of events) {
    if (e.kind !== 'bill') continue;
    if (e.overdue) overdueCount++;
    if (!e.amount || e.currency !== currency) continue;
    if (!pay || e.day < pay) neededBefore += e.amount;
    else if (e.day === pay) onPayday += e.amount;
  }
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    events,
    payday: pay ? { day: pay, amount: salary?.amount } : undefined,
    until,
    neededBefore: round(neededBefore),
    onPayday: round(onPayday),
    overdueCount,
  };
}
