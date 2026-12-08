import {
  autopayCatchUp,
  BILL_PREFIX,
  billNotifications,
  daysUntil,
  dueLabel,
  dueSoon,
  formatDay,
  formatMoney,
  groupBills,
  MAX_BILL_NOTIFICATIONS,
  monthlyCost,
  nextDateForDay,
  nextDueDate,
  noonOf,
  parseAmount,
  planBillSync,
  spendSummary,
} from '../bills/plan';
import { isWatched, watchlistFor, watchServiceOf, whatToWatch } from '../bills/watch';
import { serviceByKey, SERVICES, WATCH_SERVICES } from '../bills/services';
import type { Bill, Item } from '../types';

// Monday 7 December 2026, 3 pm local time.
const NOW = new Date(2026, 11, 7, 15, 0).getTime();
const day = (y: number, m: number, d: number) => noonOf(y, m - 1, d);
const show = (ms: number | null) => (ms === null ? null : new Date(ms).toDateString());

let n = 0;
const bill = (over: Partial<Bill>): Bill => ({
  id: `b${++n}`,
  kind: 'subscription',
  name: 'Netflix',
  service: 'netflix',
  emoji: '🎬',
  amount: 649,
  currency: 'INR',
  cycle: 'monthly',
  dueAt: day(2026, 12, 10),
  anchorDay: 10,
  remindDays: 2,
  autopay: false,
  note: '',
  ended: false,
  createdAt: 1,
  updatedAt: 1,
  ...over,
});

describe('due dates', () => {
  it('moves monthly bills to the same day next month, without drifting after short months', () => {
    let due: number | null = day(2027, 1, 31);
    const seen: (string | null)[] = [];
    for (let i = 0; i < 3; i++) {
      due = nextDueDate(due!, 'monthly', 31);
      seen.push(show(due));
    }
    expect(seen).toEqual([show(day(2027, 2, 28)), show(day(2027, 3, 31)), show(day(2027, 4, 30))]);
  });

  it('handles weekly, quarterly, yearly (including 29 Feb) and one-off bills', () => {
    expect(show(nextDueDate(day(2026, 12, 28), 'weekly', 28))).toBe(show(day(2027, 1, 4)));
    expect(show(nextDueDate(day(2026, 11, 30), 'quarterly', 30))).toBe(show(day(2027, 2, 28)));
    expect(show(nextDueDate(day(2028, 2, 29), 'yearly', 29))).toBe(show(day(2029, 2, 28)));
    expect(show(nextDueDate(day(2029, 2, 28), 'yearly', 29))).toBe(show(day(2030, 2, 28)));
    expect(nextDueDate(day(2026, 12, 10), 'once', 10)).toBeNull();
  });

  it('picks the next date for a day of the month', () => {
    expect(show(nextDateForDay(10, NOW))).toBe(show(day(2026, 12, 10)));
    expect(show(nextDateForDay(7, NOW))).toBe(show(day(2026, 12, 7))); // today still counts
    expect(show(nextDateForDay(5, NOW))).toBe(show(day(2027, 1, 5)));
    const nov15 = new Date(2026, 10, 15, 9).getTime();
    expect(show(nextDateForDay(31, nov15))).toBe(show(day(2026, 11, 30)));
  });

  it('counts calendar days, not 24-hour blocks', () => {
    expect(daysUntil(day(2026, 12, 7), new Date(2026, 11, 7, 23, 59).getTime())).toBe(0);
    expect(daysUntil(day(2026, 12, 8), new Date(2026, 11, 7, 23, 59).getTime())).toBe(1);
    expect(daysUntil(day(2026, 12, 1), NOW)).toBe(-6);
  });
});

describe('auto-pay', () => {
  it('marks every passed due date paid and moves on', () => {
    const b = bill({ autopay: true, dueAt: day(2026, 10, 5), anchorDay: 5 });
    const r = autopayCatchUp(b, NOW)!;
    expect(r.paidDueDates.map(show)).toEqual([day(2026, 10, 5), day(2026, 11, 5), day(2026, 12, 5)].map(show));
    expect(show(r.nextDueAt)).toBe(show(day(2027, 1, 5)));
  });

  it('pays on the due day itself, and finishes one-off bills', () => {
    expect(autopayCatchUp(bill({ autopay: true, dueAt: day(2026, 12, 7), anchorDay: 7 }), NOW)?.paidDueDates).toHaveLength(1);
    expect(autopayCatchUp(bill({ autopay: true, cycle: 'once', dueAt: day(2026, 12, 1) }), NOW)).toEqual({
      paidDueDates: [day(2026, 12, 1)],
      nextDueAt: null,
    });
  });

  it('leaves manual, future, ended and trial bills alone', () => {
    expect(autopayCatchUp(bill({ dueAt: day(2026, 12, 1) }), NOW)).toBeNull();
    expect(autopayCatchUp(bill({ autopay: true }), NOW)).toBeNull();
    expect(autopayCatchUp(bill({ autopay: true, ended: true, dueAt: day(2026, 12, 1) }), NOW)).toBeNull();
    expect(autopayCatchUp(bill({ autopay: true, kind: 'trial', dueAt: day(2026, 12, 1) }), NOW)).toBeNull();
  });
});

describe('money', () => {
  it('formats rupees with Indian grouping and others with thousands', () => {
    expect(formatMoney(649, 'INR')).toBe('₹649');
    expect(formatMoney(129999, 'INR')).toBe('₹1,29,999');
    expect(formatMoney(12345678.5, 'INR')).toBe('₹1,23,45,678.50');
    expect(formatMoney(1299.99, 'USD')).toBe('$1,299.99');
    expect(formatMoney(1234567, 'EUR')).toBe('€1,234,567');
    expect(formatMoney(10, 'XYZ')).toBe('XYZ 10');
  });

  it('reads typed amounts', () => {
    expect(parseAmount('649')).toBe(649);
    expect(parseAmount('₹ 1,299.50')).toBe(1299.5);
    expect(parseAmount('')).toBeUndefined();
    expect(parseAmount('abc')).toBeUndefined();
    expect(parseAmount('0')).toBeUndefined();
    expect(parseAmount('1.2.3')).toBeUndefined();
  });

  it('works out the monthly cost and totals per currency', () => {
    expect(monthlyCost({ amount: 1200, cycle: 'yearly' })).toBe(100);
    expect(monthlyCost({ amount: 300, cycle: 'quarterly' })).toBe(100);
    expect(monthlyCost({ amount: 12, cycle: 'weekly' })).toBeCloseTo(52);
    expect(monthlyCost({ amount: undefined, cycle: 'monthly' })).toBe(0);
    const summary = spendSummary([
      bill({ amount: 649 }),
      bill({ amount: 1499, cycle: 'yearly' }),
      bill({ kind: 'bill', amount: 1200 }),
      bill({ kind: 'card', amount: 25000 }), // card bills vary: not counted
      bill({ kind: 'trial', amount: 199, cycle: 'once' }),
      bill({ amount: 499, ended: true }),
      bill({ amount: undefined }),
      bill({ amount: 10, currency: 'USD' }),
    ]);
    expect(summary).toEqual([
      { currency: 'INR', monthly: 1973.92, yearly: 23687, count: 3 },
      { currency: 'USD', monthly: 10, yearly: 120, count: 1 },
    ]);
  });
});

describe('labels and lists', () => {
  it('describes when things are due', () => {
    expect(dueLabel(bill({ dueAt: day(2026, 12, 4) }), NOW)).toMatchObject({ text: 'Overdue by 3 days', tone: 'danger' });
    expect(dueLabel(bill({ dueAt: day(2026, 12, 6) }), NOW).text).toBe('Overdue by 1 day');
    expect(dueLabel(bill({ dueAt: day(2026, 12, 7) }), NOW)).toMatchObject({ text: 'Due today', tone: 'warning' });
    expect(dueLabel(bill({ dueAt: day(2026, 12, 8) }), NOW)).toMatchObject({ text: 'Due tomorrow', tone: 'warning' });
    expect(dueLabel(bill({ dueAt: day(2026, 12, 10) }), NOW)).toMatchObject({ text: 'Due in 3 days', tone: 'normal' });
    expect(dueLabel(bill({ dueAt: day(2026, 12, 20) }), NOW).text).toBe('Due on Sun 20 Dec');
    expect(dueLabel(bill({ dueAt: day(2027, 1, 20) }), NOW).text).toBe('Due on Wed 20 Jan 2027');
    expect(dueLabel(bill({ autopay: true, dueAt: day(2026, 12, 8) }), NOW).text).toBe('Auto-pays tomorrow');
    expect(dueLabel(bill({ kind: 'trial', dueAt: day(2026, 12, 8) }), NOW)).toMatchObject({ text: 'Free trial ends tomorrow', tone: 'warning' });
    expect(dueLabel(bill({ kind: 'trial', dueAt: day(2026, 12, 1) }), NOW).tone).toBe('danger');
    expect(dueLabel(bill({ ended: true }), NOW)).toMatchObject({ text: 'Ended', tone: 'muted' });
  });

  it('formats days', () => {
    expect(formatDay(day(2026, 12, 12), NOW)).toBe('Sat 12 Dec');
    expect(formatDay(day(2027, 1, 1), NOW)).toBe('Fri 1 Jan 2027');
  });

  it('groups bills into overdue, this week, later and ended', () => {
    const g = groupBills(
      [
        bill({ name: 'later', dueAt: day(2026, 12, 30) }),
        bill({ name: 'soon', dueAt: day(2026, 12, 14) }),
        bill({ name: 'today', dueAt: day(2026, 12, 7) }),
        bill({ name: 'late', dueAt: day(2026, 12, 1) }),
        bill({ name: 'done', ended: true }),
      ],
      NOW,
    );
    expect({
      overdue: g.overdue.map(b => b.name),
      soon: g.soon.map(b => b.name),
      later: g.later.map(b => b.name),
      ended: g.ended.map(b => b.name),
    }).toEqual({ overdue: ['late'], soon: ['today', 'soon'], later: ['later'], ended: ['done'] });
  });

  it('Home shows overdue and the next few days, but not auto-pay bills before their day', () => {
    const list = dueSoon(
      [
        bill({ name: 'in 2 days', dueAt: day(2026, 12, 9) }),
        bill({ name: 'late', dueAt: day(2026, 12, 2) }),
        bill({ name: 'in a week', dueAt: day(2026, 12, 14) }),
        bill({ name: 'autopay tomorrow', autopay: true, dueAt: day(2026, 12, 8) }),
        bill({ name: 'ended', ended: true, dueAt: day(2026, 12, 8) }),
      ],
      NOW,
    );
    expect(list.map(b => b.name)).toEqual(['late', 'in 2 days']);
  });
});

describe('bill notifications', () => {
  const nine = (y: number, m: number, d: number) => new Date(y, m - 1, d, 9).getTime();

  it('reminds days before and on the day, at 9 am, with private text by default', () => {
    const b = bill({ id: 'nf', dueAt: day(2026, 12, 12), remindDays: 2 });
    const list = billNotifications([b], NOW, false);
    expect(list.map(x => x.at)).toEqual([nine(2026, 12, 10), nine(2026, 12, 12)]);
    expect(list.map(x => x.body)).toEqual([
      'A payment you track in Forward is due in 2 days.',
      'A payment you track in Forward is due today.',
    ]);
    expect(list.every(x => x.identifier.startsWith(`${BILL_PREFIX}nf:`))).toBe(true);
    expect(list.map(x => x.body).join(' ')).not.toContain('Netflix');
  });

  it('shows the name and amount only when allowed', () => {
    const b = bill({ dueAt: day(2026, 12, 12), remindDays: 1 });
    expect(billNotifications([b], NOW, true).map(x => x.body)).toEqual([
      'Netflix · ₹649 is due tomorrow.',
      'Netflix · ₹649 is due today.',
    ]);
  });

  it('auto-pay gets a heads-up only; trials say to cancel', () => {
    const auto = billNotifications([bill({ autopay: true, dueAt: day(2026, 12, 12), remindDays: 1 })], NOW, true);
    expect(auto.map(x => x.body)).toEqual(['Netflix · ₹649 will be charged tomorrow.']);
    const trial = billNotifications([bill({ kind: 'trial', cycle: 'once', dueAt: day(2026, 12, 12), remindDays: 1 })], NOW, true);
    expect(trial[0].body).toBe("Netflix: free trial ends tomorrow. Cancel before then if you don't want to pay.");
    expect(trial).toHaveLength(2);
  });

  it('skips past times and ended bills, and keeps under the limit, soonest first', () => {
    expect(billNotifications([bill({ dueAt: day(2026, 12, 7) })], NOW, false)).toEqual([]); // 9 am already passed
    expect(billNotifications([bill({ ended: true, dueAt: day(2026, 12, 20) })], NOW, false)).toEqual([]);
    const many = Array.from({ length: 30 }, (_, i) => bill({ dueAt: day(2027, 1, 1 + i), remindDays: 0 }));
    const list = billNotifications(many, NOW, false);
    expect(list).toHaveLength(MAX_BILL_NOTIFICATIONS);
    expect(list[0].at).toBe(nine(2027, 1, 1));
  });

  it('changes the identifier when the text changes, so it gets rescheduled', () => {
    const b = bill({ dueAt: day(2026, 12, 12) });
    const [a] = billNotifications([b], NOW, false);
    const [c] = billNotifications([b], NOW, true);
    expect(a.at).toBe(c.at);
    expect(a.identifier).not.toBe(c.identifier);
  });

  it('plans the sync, touching only bill notifications', () => {
    const wanted = billNotifications([bill({ id: 'x', dueAt: day(2026, 12, 12) })], NOW, false);
    const plan = planBillSync(wanted, [wanted[0].identifier, `${BILL_PREFIX}old:1:a`, 'forward-reminder:item1']);
    expect(plan.schedule).toEqual([wanted[1]]);
    expect(plan.cancel).toEqual([`${BILL_PREFIX}old:1:a`]);
  });
});

// ── Want to watch ────────────────────────────────────────────────────────

let m = 0;
const item = (over: Partial<Item>): Item => ({
  id: `i${++m}`,
  type: 'link',
  title: 'Untitled',
  text: '',
  source: 'web',
  tags: [],
  folderIds: [],
  pinned: false,
  sensitive: false,
  filing: 'auto',
  meta: {},
  hasThumb: false,
  hasBlob: false,
  createdAt: m,
  updatedAt: 1,
  ...over,
});

describe('services', () => {
  it('has unique keys and only streaming services have watch lists', () => {
    expect(new Set(SERVICES.map(s => s.key)).size).toBe(SERVICES.length);
    expect(WATCH_SERVICES.every(s => s.group === 'streaming')).toBe(true);
    expect(serviceByKey('netflix')?.name).toBe('Netflix');
    expect(serviceByKey('nope')).toBeUndefined();
  });
});

describe('want to watch', () => {
  const typed = item({ type: 'note', title: 'Kohrra season 2', meta: { watch: { service: 'netflix' } } });
  const link = item({ title: 'Paatal Lok', url: 'https://www.primevideo.com/detail/abc' });
  const amazonVideo = item({ title: 'Panchayat', url: 'https://www.amazon.in/gp/video/detail/xyz' });
  const netflixLink = item({ title: 'Delhi Crime', url: 'https://www.netflix.com/title/123' });
  const watched = item({ type: 'note', title: 'Scam 1992', meta: { watch: { service: 'sonyliv', watchedAt: 50 } } });
  const hidden = item({ title: 'Hidden', url: 'https://netflix.com/title/9', sensitive: true });
  const shopping = item({ title: 'Headphones', url: 'https://www.amazon.in/dp/B0123' });

  it('knows which service an item is for', () => {
    expect(watchServiceOf(typed)).toBe('netflix');
    expect(watchServiceOf(link)).toBe('prime-video');
    expect(watchServiceOf(amazonVideo)).toBe('prime-video');
    expect(watchServiceOf(netflixLink)).toBe('netflix');
    expect(watchServiceOf(shopping)).toBeUndefined();
    expect(isWatched(watched)).toBe(true);
    expect(isWatched(typed)).toBe(false);
  });

  it('lists what is left to watch, newest first, and what was watched', () => {
    const all = [typed, link, netflixLink, watched, hidden, shopping];
    const nf = watchlistFor(all, 'netflix');
    expect(nf.toWatch.map(i => i.title)).toEqual(['Delhi Crime', 'Kohrra season 2']);
    expect(watchlistFor(all, 'sonyliv')).toEqual({ toWatch: [], watched: [watched] });
  });

  it('suggests what to watch on services you pay for, busiest list first', () => {
    const all = [typed, link, netflixLink, watched, amazonVideo];
    const list = whatToWatch(
      [
        bill({ service: 'prime-video', name: 'Prime' }),
        bill({ service: 'netflix' }),
        bill({ service: 'netflix', name: 'Netflix (second card)' }),
        bill({ service: 'sonyliv', name: 'SonyLIV' }),
        bill({ service: 'zee5', ended: true }),
        bill({ service: 'spotify' }),
      ],
      all,
      1,
    );
    expect(list.map(s => [s.service.key, s.total, s.items.map(i => i.title)])).toEqual([
      ['netflix', 2, ['Delhi Crime']],
      ['prime-video', 2, ['Panchayat']],
      ['sonyliv', 0, []],
    ]);
  });
});
