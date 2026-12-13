import type { Bill, MoneyEntry, PayMethod } from '../types';
import { billNextDue, daysUntil, dayNoon, noonOf } from '../bills/plan';

/**
 * Spending, income, budgets, part payments and the "your card bill is more than
 * you logged" check. Pure functions only, so the sums are unit-tested.
 */

const DAY = 24 * 60 * 60 * 1000;

/** Start (inclusive) and end (exclusive) of a calendar month, local time. */
export function monthRange(year: number, month: number): { from: number; to: number } {
  return { from: new Date(year, month, 1).getTime(), to: new Date(year, month + 1, 1).getTime() };
}

export function inMonth(at: number, year: number, month: number): boolean {
  const { from, to } = monthRange(year, month);
  return at >= from && at < to;
}

/** Money that counts as spending: expenses only. A card bill payment isn't new spending (the card spends were). */
export function isSpending(e: Pick<MoneyEntry, 'kind'>): boolean {
  return e.kind === 'expense';
}

export interface MonthSummary {
  currency: string;
  spent: number;
  income: number;
  /** income − spent. */
  left: number;
  byMethod: { method: PayMethod; amount: number }[];
  byCategory: { category: string; amount: number; count: number }[];
  /** Paid towards credit card bills this month (not counted as spending). */
  cardBillsPaid: number;
  count: number;
}

const round = (n: number) => Math.round(n * 100) / 100;

export function monthSummary(entries: readonly MoneyEntry[], year: number, month: number, currency: string): MonthSummary {
  let spent = 0;
  let income = 0;
  let cardBillsPaid = 0;
  let count = 0;
  const methods = new Map<PayMethod, number>();
  const cats = new Map<string, { amount: number; count: number }>();
  for (const e of entries) {
    if (e.currency !== currency || !inMonth(e.at, year, month)) continue;
    if (e.kind === 'expense') {
      spent += e.amount;
      count++;
      methods.set(e.method, (methods.get(e.method) ?? 0) + e.amount);
      const c = cats.get(e.category) ?? { amount: 0, count: 0 };
      cats.set(e.category, { amount: c.amount + e.amount, count: c.count + 1 });
    } else if (e.kind === 'income') {
      income += e.amount;
      count++;
    } else if (e.kind === 'cardpay') {
      cardBillsPaid += e.amount;
    }
  }
  return {
    currency,
    spent: round(spent),
    income: round(income),
    left: round(income - spent),
    byMethod: [...methods].map(([method, amount]) => ({ method, amount: round(amount) })).sort((a, b) => b.amount - a.amount),
    byCategory: [...cats]
      .map(([category, v]) => ({ category, amount: round(v.amount), count: v.count }))
      .sort((a, b) => b.amount - a.amount),
    cardBillsPaid: round(cardBillsPaid),
    count,
  };
}

export interface BudgetStatus {
  budget: number;
  spent: number;
  left: number;
  /** 0–1+ of the budget used. */
  used: number;
  /** Days left in the month, today included (0 for a past month). */
  daysLeft: number;
  /** What can still be spent per day to stay inside it. */
  perDay: number;
  over: boolean;
}

export function budgetStatus(budget: number, spent: number, year: number, month: number, now: number): BudgetStatus | null {
  if (!budget || budget <= 0) return null;
  const { from, to } = monthRange(year, month);
  const daysLeft = now >= to ? 0 : now < from ? Math.round((to - from) / DAY) : Math.max(1, Math.ceil((to - dayNoon(now)) / DAY));
  const left = round(budget - spent);
  return {
    budget,
    spent,
    left,
    used: spent / budget,
    daysLeft,
    perDay: daysLeft > 0 && left > 0 ? Math.floor(left / daysLeft) : 0,
    over: left < 0,
  };
}

// ── Bills paid in parts ──────────────────────────────────────────────────

/** What has been paid towards the bill's current due date. */
export function paidThisCycle(bill: Pick<Bill, 'id' | 'dueAt'>, entries: readonly MoneyEntry[]): number {
  let sum = 0;
  for (const e of entries) {
    if (e.billId === bill.id && e.billDueAt === bill.dueAt && (e.kind === 'expense' || e.kind === 'cardpay')) sum += e.amount;
  }
  return round(sum);
}

/** What's still to pay on the current due date, or undefined when the bill has no amount. */
export function leftToPay(bill: Pick<Bill, 'id' | 'dueAt' | 'amount'>, entries: readonly MoneyEntry[]): number | undefined {
  if (!bill.amount) return undefined;
  return Math.max(0, round(bill.amount - paidThisCycle(bill, entries)));
}

/** A payment this close to the full amount settles it (rounding, a rupee of interest). */
export function settles(amount: number | undefined, paid: number): boolean {
  return !amount || paid >= amount - Math.max(1, amount * 0.001);
}

/** Bills still to pay before the month ends, with what's left on each. */
export function billsLeftThisMonth(
  bills: readonly Bill[],
  entries: readonly MoneyEntry[],
  now: number,
): { bill: Bill; left: number; dueAt: number }[] {
  const d = new Date(now);
  const end = monthRange(d.getFullYear(), d.getMonth()).to;
  const out: { bill: Bill; left: number; dueAt: number }[] = [];
  for (const b of bills) {
    if (b.ended || b.kind === 'trial' || !b.amount) continue;
    // Overdue ones count too: they still need paying.
    let due: number | null = b.dueAt;
    let first = true;
    while (due !== null && due < end) {
      const left = first ? leftToPay(b, entries) ?? 0 : b.amount;
      if (left > 0) out.push({ bill: b, left, dueAt: due });
      first = false;
      due = billNextDue({ ...b, dueAt: due });
      if (out.length > 200) break;
    }
  }
  return out.sort((a, b) => a.dueAt - b.dueAt);
}

// ── People ───────────────────────────────────────────────────────────────

export interface PersonBalance {
  person: string;
  currency: string;
  /** Positive: they owe you. Negative: you owe them. */
  amount: number;
  entries: MoneyEntry[];
}

/** Open (not paid back) money between people, per person. */
export function balancesWithPeople(entries: readonly MoneyEntry[]): PersonBalance[] {
  const map = new Map<string, PersonBalance>();
  for (const e of entries) {
    if ((e.kind !== 'lent' && e.kind !== 'borrowed') || e.settledAt) continue;
    const person = (e.person ?? '').trim() || 'Someone';
    const key = `${person.toLowerCase()}|${e.currency}`;
    const p = map.get(key) ?? { person, currency: e.currency, amount: 0, entries: [] };
    p.amount = round(p.amount + (e.kind === 'lent' ? e.amount : -e.amount));
    p.entries.push(e);
    map.set(key, p);
  }
  return [...map.values()].filter(p => p.amount !== 0).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
}

// ── Card bill vs what was logged ─────────────────────────────────────────

/** Indian cards usually fall due about 20 days after the statement is made. */
export const STATEMENT_GAP_DAYS = 20;

export interface CardCheck {
  key: string;
  statement: number;
  logged: number;
  /** statement − logged. Positive: spends that aren't in Forward. */
  difference: number;
  from: number;
  to: number;
}

/**
 * When a credit card bill arrives, compares it with the card spends logged in
 * Forward for that statement period. Null when there's nothing worth saying.
 */
export function cardCheck(bill: Bill, entries: readonly MoneyEntry[], dismissed: readonly string[]): CardCheck | null {
  if (bill.kind !== 'card' || bill.ended || !bill.cardItemId || !bill.amount) return null;
  const key = `${bill.id}:${bill.dueAt}`;
  if (dismissed.includes(key)) return null;
  const statementDay = new Date(bill.dueAt - STATEMENT_GAP_DAYS * DAY);
  const to = noonOf(statementDay.getFullYear(), statementDay.getMonth(), statementDay.getDate()) + DAY / 2;
  const fromDay = new Date(statementDay.getFullYear(), statementDay.getMonth() - 1, statementDay.getDate());
  const from = fromDay.getTime();
  let logged = 0;
  for (const e of entries) {
    if (e.kind === 'expense' && e.method === 'card' && e.cardItemId === bill.cardItemId && e.at >= from && e.at < to) {
      logged += e.amount;
    }
  }
  logged = round(logged);
  const difference = round(bill.amount - logged);
  if (Math.abs(difference) < Math.max(100, bill.amount * 0.03)) return null;
  return { key, statement: bill.amount, logged, difference, from, to };
}

// ── Lists ────────────────────────────────────────────────────────────────

/** Entries of a month, newest first, grouped by day. */
export function entriesByDay(entries: readonly MoneyEntry[], year: number, month: number): { day: number; entries: MoneyEntry[] }[] {
  const days = new Map<number, MoneyEntry[]>();
  for (const e of entries) {
    if (!inMonth(e.at, year, month)) continue;
    const day = dayNoon(e.at);
    days.set(day, [...(days.get(day) ?? []), e]);
  }
  return [...days]
    .sort((a, b) => b[0] - a[0])
    .map(([day, list]) => ({ day, entries: list.sort((a, b) => b.at - a.at) }));
}

/** "Today", "Yesterday", or the weekday and date. */
export function dayHeading(day: number, now: number): string {
  const n = daysUntil(day, now);
  if (n === 0) return 'Today';
  if (n === -1) return 'Yesterday';
  const d = new Date(day);
  return `${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getDay()]}, ${d.getDate()} ${
    ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]
  }`;
}

export const MONTH_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December',
];

/** Same income as last time ("Salary · ₹85,000"), for a one-tap repeat. */
export function lastIncome(entries: readonly MoneyEntry[], category: string): MoneyEntry | undefined {
  let best: MoneyEntry | undefined;
  for (const e of entries) if (e.kind === 'income' && e.category === category && (!best || e.at > best.at)) best = e;
  return best;
}

/** How a new bill amount compares with the last one paid ("₹200 more than last time"). */
export function amountChange(amount: number | undefined, previous: number | undefined): number | undefined {
  if (!amount || !previous) return undefined;
  const diff = round(amount - previous);
  return Math.abs(diff) >= 1 ? diff : undefined;
}
