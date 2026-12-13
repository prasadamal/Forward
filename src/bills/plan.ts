import type { Bill, BillCycle } from '../types';

/**
 * Bills, subscriptions, credit-card due dates and free trials. Pure functions
 * only, so all the date arithmetic is unit-tested.
 *
 * Dates are stored as local noon of the due day: noon is never skipped or
 * repeated by daylight-saving changes, so "which day" is always unambiguous.
 */

const DAY = 24 * 60 * 60 * 1000;

export function noonOf(year: number, month: number, day: number): number {
  return new Date(year, month, day, 12, 0, 0, 0).getTime();
}

export function dayNoon(ms: number): number {
  const d = new Date(ms);
  return noonOf(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Whole calendar days from today to the due day (negative = overdue). */
export function daysUntil(dueAt: number, now: number): number {
  return Math.round((dayNoon(dueAt) - dayNoon(now)) / DAY);
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

/** The same anchor day `n` months later, clamped to short months (31 Jan → 28 Feb → 31 Mar). */
function addMonths(ms: number, n: number, anchorDay: number): number {
  const d = new Date(ms);
  const target = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const y = target.getFullYear();
  const m = target.getMonth();
  return noonOf(y, m, Math.min(anchorDay, lastDayOfMonth(y, m)));
}

/** Prepaid mobile plans: 28 days is the usual "month". */
export const DEFAULT_INTERVAL_DAYS = 28;

/** The due date after `dueAt`, or null when the bill doesn't repeat. */
export function nextDueDate(dueAt: number, cycle: BillCycle, anchorDay: number, intervalDays?: number): number | null {
  const d = new Date(dueAt);
  const plusDays = (n: number) => noonOf(d.getFullYear(), d.getMonth(), d.getDate() + n);
  switch (cycle) {
    case 'once':
      return null;
    case 'weekly':
      return plusDays(7);
    case 'biweekly':
      return plusDays(14);
    case 'days':
      return plusDays(Math.max(1, Math.round(intervalDays || DEFAULT_INTERVAL_DAYS)));
    case 'monthly':
      return addMonths(dueAt, 1, anchorDay);
    case 'bimonthly':
      return addMonths(dueAt, 2, anchorDay);
    case 'quarterly':
      return addMonths(dueAt, 3, anchorDay);
    case 'halfyearly':
      return addMonths(dueAt, 6, anchorDay);
    case 'yearly':
      return addMonths(dueAt, 12, anchorDay);
  }
}

/** The bill's own next due date after its current one. */
export function billNextDue(bill: Pick<Bill, 'dueAt' | 'cycle' | 'anchorDay' | 'intervalDays'>): number | null {
  return nextDueDate(bill.dueAt, bill.cycle, bill.anchorDay, bill.intervalDays);
}

/** The next time a monthly bill on `day` falls due: this month if not past, else next month. */
export function nextDateForDay(day: number, now: number): number {
  const d = new Date(now);
  const y = d.getFullYear();
  const m = d.getMonth();
  const thisMonth = noonOf(y, m, Math.min(day, lastDayOfMonth(y, m)));
  return daysUntil(thisMonth, now) >= 0 ? thisMonth : addMonths(thisMonth, 1, day);
}

/**
 * Auto-pay bills mark themselves paid on their due date. Returns the due dates
 * to record as paid and the new due date (null = finished), or null if nothing to do.
 */
export function autopayCatchUp(bill: Bill, now: number): { paidDueDates: number[]; nextDueAt: number | null } | null {
  if (!bill.autopay || bill.ended || bill.kind === 'trial') return null;
  const paidDueDates: number[] = [];
  let due: number | null = bill.dueAt;
  while (due !== null && daysUntil(due, now) <= 0 && paidDueDates.length < 60) {
    paidDueDates.push(due);
    due = nextDueDate(due, bill.cycle, bill.anchorDay, bill.intervalDays);
  }
  return paidDueDates.length ? { paidDueDates, nextDueAt: due } : null;
}

// ── Money ──────────────────────────────────────────────────────────────────

export const CURRENCIES: { code: string; symbol: string; label: string }[] = [
  { code: 'INR', symbol: '₹', label: 'Indian rupee (₹)' },
  { code: 'USD', symbol: '$', label: 'US dollar ($)' },
  { code: 'EUR', symbol: '€', label: 'Euro (€)' },
  { code: 'GBP', symbol: '£', label: 'British pound (£)' },
  { code: 'AED', symbol: 'AED ', label: 'UAE dirham (AED)' },
  { code: 'SGD', symbol: 'S$', label: 'Singapore dollar (S$)' },
  { code: 'AUD', symbol: 'A$', label: 'Australian dollar (A$)' },
  { code: 'CAD', symbol: 'C$', label: 'Canadian dollar (C$)' },
];

function group(intPart: string, indian: boolean): string {
  if (intPart.length <= 3) return intPart;
  const last3 = intPart.slice(-3);
  const rest = intPart.slice(0, -3);
  const size = indian ? 2 : 3;
  const parts: string[] = [];
  for (let i = rest.length; i > 0; i -= size) parts.unshift(rest.slice(Math.max(0, i - size), i));
  return `${parts.join(',')},${last3}`;
}

/** "₹1,29,999", "$12.50": Indian digit grouping for rupees. */
export function formatMoney(amount: number, currency: string): string {
  const symbol = CURRENCIES.find(c => c.code === currency)?.symbol ?? `${currency} `;
  const negative = amount < 0;
  const rounded = Math.round(Math.abs(amount) * 100) / 100;
  const whole = Math.floor(rounded);
  const cents = Math.round((rounded - whole) * 100);
  const text = group(String(whole), currency === 'INR') + (cents ? `.${String(cents).padStart(2, '0')}` : '');
  return `${negative ? '-' : ''}${symbol}${text}`;
}

/** Reads what someone typed ("649", "1,299.50", "₹ 499") as an amount; undefined if it isn't one. */
export function parseAmount(text: string): number | undefined {
  const clean = text.replace(/[^\d.]/g, '');
  if (!clean || (clean.match(/\./g) ?? []).length > 1) return undefined;
  const n = Number(clean);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : undefined;
}

const PER_MONTH: Record<Exclude<BillCycle, 'days'>, number> = {
  weekly: 52 / 12,
  biweekly: 26 / 12,
  monthly: 1,
  bimonthly: 1 / 2,
  quarterly: 1 / 3,
  halfyearly: 1 / 6,
  yearly: 1 / 12,
  once: 0,
};

/** What a bill costs per month on average (yearly ÷ 12, weekly × 52 ÷ 12, an 84-day plan × 365 ÷ 84 ÷ 12). */
export function monthlyCost(bill: Pick<Bill, 'amount' | 'cycle' | 'intervalDays'>): number {
  const perMonth =
    bill.cycle === 'days' ? 365 / 12 / Math.max(1, bill.intervalDays || DEFAULT_INTERVAL_DAYS) : PER_MONTH[bill.cycle];
  return (bill.amount ?? 0) * perMonth;
}

export interface SpendLine {
  currency: string;
  monthly: number;
  yearly: number;
  /** Bills counted (with an amount). */
  count: number;
}

/**
 * Regular spending per currency, biggest first. Counts active subscriptions and
 * bills; credit-card bills (they vary and would double-count) and trials don't.
 */
export function spendSummary(bills: readonly Bill[]): SpendLine[] {
  const byCurrency = new Map<string, SpendLine>();
  for (const b of bills) {
    if (b.ended || b.kind === 'card' || b.kind === 'trial' || !b.amount || b.cycle === 'once') continue;
    const line = byCurrency.get(b.currency) ?? { currency: b.currency, monthly: 0, yearly: 0, count: 0 };
    line.monthly += monthlyCost(b);
    line.count += 1;
    byCurrency.set(b.currency, line);
  }
  return [...byCurrency.values()]
    .map(l => ({ ...l, monthly: Math.round(l.monthly * 100) / 100, yearly: Math.round(l.monthly * 12 * 100) / 100 }))
    .sort((a, b) => b.monthly - a.monthly);
}

// ── Labels and lists ───────────────────────────────────────────────────────

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Fri 12 Dec", with the year when it isn't this year. */
export function formatDay(ms: number, now: number): string {
  const d = new Date(ms);
  const year = d.getFullYear() !== new Date(now).getFullYear() ? ` ${d.getFullYear()}` : '';
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}${year}`;
}

export const CYCLE_LABELS: Record<BillCycle, string> = {
  weekly: 'Every week',
  biweekly: 'Every 2 weeks',
  monthly: 'Every month',
  bimonthly: 'Every 2 months',
  quarterly: 'Every 3 months',
  halfyearly: 'Every 6 months',
  yearly: 'Every year',
  days: 'Every few days',
  once: 'Just once',
};

/** "Every 84 days" for a 'days' bill, else the cycle's label. */
export function cycleLabel(bill: Pick<Bill, 'cycle' | 'intervalDays'>): string {
  return bill.cycle === 'days' ? `Every ${bill.intervalDays || DEFAULT_INTERVAL_DAYS} days` : CYCLE_LABELS[bill.cycle];
}

export type DueTone = 'danger' | 'warning' | 'normal' | 'muted';

export function dueLabel(bill: Bill, now: number): { text: string; tone: DueTone; days: number } {
  const days = daysUntil(bill.dueAt, now);
  const n = (k: number) => `${k} ${k === 1 ? 'day' : 'days'}`;
  const near = days === 0 ? 'today' : days === 1 ? 'tomorrow' : days <= 6 ? `in ${n(days)}` : null;
  const when = near ?? formatDay(bill.dueAt, now);
  const onWhen = near ?? `on ${when}`;
  if (bill.ended) return { text: bill.kind === 'trial' ? 'Trial over' : 'Ended', tone: 'muted', days };
  if (bill.kind === 'trial') {
    if (days < 0) return { text: 'Trial has ended. Did you cancel it?', tone: 'danger', days };
    return { text: `Free trial ends ${onWhen}`, tone: days <= 2 ? 'warning' : 'normal', days };
  }
  if (bill.autopay) return { text: `Auto-pays ${onWhen}`, tone: 'normal', days };
  if (days < 0) return { text: `Overdue by ${n(-days)}`, tone: 'danger', days };
  if (days <= 1) return { text: `Due ${when}`, tone: 'warning', days };
  return { text: `Due ${onWhen}`, tone: 'normal', days };
}

export interface BillGroups {
  overdue: Bill[];
  /** Today and the next 7 days. */
  soon: Bill[];
  later: Bill[];
  ended: Bill[];
}

export const SOON_DAYS = 7;

export function groupBills(bills: readonly Bill[], now: number): BillGroups {
  const sorted = [...bills].sort((a, b) => a.dueAt - b.dueAt || a.name.localeCompare(b.name));
  const out: BillGroups = { overdue: [], soon: [], later: [], ended: [] };
  for (const b of sorted) {
    if (b.ended) out.ended.push(b);
    else if (daysUntil(b.dueAt, now) < 0) out.overdue.push(b);
    else if (daysUntil(b.dueAt, now) <= SOON_DAYS) out.soon.push(b);
    else out.later.push(b);
  }
  out.ended.sort((a, b) => b.updatedAt - a.updatedAt);
  return out;
}

/** Bills worth showing on Home: overdue, and due within `days`. */
export function dueSoon(bills: readonly Bill[], now: number, days = 3): Bill[] {
  return [...bills]
    .filter(b => !b.ended && daysUntil(b.dueAt, now) <= days && !(b.autopay && daysUntil(b.dueAt, now) > 0))
    .sort((a, b) => a.dueAt - b.dueAt);
}

// ── Notifications ──────────────────────────────────────────────────────────

export const BILL_PREFIX = 'forward-bill:';
/** iOS allows 64 pending notifications per app: item reminders 40, bills 16, birthdays 8. */
export const MAX_BILL_NOTIFICATIONS = 16;
export const REMIND_HOUR = 9;

export interface BillNotification {
  identifier: string;
  billId: string;
  at: number;
  title: string;
  body: string;
}

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

function atNine(dueAt: number, daysBefore: number): number {
  const d = new Date(dueAt);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - daysBefore, REMIND_HOUR, 0, 0, 0).getTime();
}

/**
 * The notifications the phone should have scheduled for these bills: one
 * `remindDays` before (9 am) and one on the day (9 am, not for auto-pay).
 * Text is generic unless the person turned on details, because the lock screen
 * isn't private.
 */
export function billNotifications(bills: readonly Bill[], now: number, showDetails: boolean): BillNotification[] {
  const out: BillNotification[] = [];
  for (const b of bills) {
    if (b.ended) continue;
    const moments: { at: number; daysBefore: number }[] = [];
    if (b.remindDays > 0) moments.push({ at: atNine(b.dueAt, b.remindDays), daysBefore: b.remindDays });
    if (!b.autopay || b.kind === 'trial') moments.push({ at: atNine(b.dueAt, 0), daysBefore: 0 });
    for (const m of moments) {
      if (m.at <= now) continue;
      const when = m.daysBefore === 0 ? 'today' : m.daysBefore === 1 ? 'tomorrow' : `in ${m.daysBefore} days`;
      const amount = b.amount ? ` · ${formatMoney(b.amount, b.currency)}` : '';
      let body: string;
      if (b.kind === 'trial') {
        body = showDetails
          ? `${b.name}: free trial ends ${when}. Cancel before then if you don't want to pay.`
          : `A free trial you track in Forward ends ${when}.`;
      } else if (b.autopay) {
        body = showDetails ? `${b.name}${amount} will be charged ${when}.` : `A payment you track in Forward will be charged ${when}.`;
      } else {
        body = showDetails ? `${b.name}${amount} is due ${when}.` : `A payment you track in Forward is due ${when}.`;
      }
      const title = 'Forward';
      out.push({ identifier: `${BILL_PREFIX}${b.id}:${m.at}:${hash(title + body)}`, billId: b.id, at: m.at, title, body });
    }
  }
  return out.sort((a, b) => a.at - b.at).slice(0, MAX_BILL_NOTIFICATIONS);
}

/** What to schedule and cancel so the phone matches `wanted`. Only touches bill notifications. */
export function planBillSync(
  wanted: readonly BillNotification[],
  scheduledIds: readonly string[],
): { schedule: BillNotification[]; cancel: string[] } {
  const ours = scheduledIds.filter(id => id.startsWith(BILL_PREFIX));
  const have = new Set(ours);
  const want = new Set(wanted.map(w => w.identifier));
  return { schedule: wanted.filter(w => !have.has(w.identifier)), cancel: ours.filter(id => !want.has(id)) };
}
