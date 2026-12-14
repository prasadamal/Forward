import type { Bill, Item, MoneyEntry, Occasion } from '../types';
import { buildMoneyCalendar, nextPayday, salaryDayOf } from '../money/calendar';
import { noonOf } from '../bills/plan';

const day = (y: number, m: number, d: number) => noonOf(y, m - 1, d);
const NOW = new Date(2026, 11, 14, 9, 0, 0).getTime();

function bill(p: Partial<Bill>): Bill {
  return {
    id: 'b',
    kind: 'bill',
    name: 'Bill',
    emoji: '🧾',
    amount: 100,
    currency: 'INR',
    cycle: 'monthly',
    dueAt: day(2026, 12, 20),
    anchorDay: 20,
    remindDays: 2,
    autopay: false,
    note: '',
    ended: false,
    createdAt: 0,
    updatedAt: 0,
    ...p,
  };
}
const salary = (at: number, amount = 85000): MoneyEntry => ({
  id: `s${at}`,
  kind: 'income',
  amount,
  currency: 'INR',
  category: 'salary',
  method: 'bank',
  note: '',
  at,
  source: 'manual',
  createdAt: 0,
  updatedAt: 0,
});

describe('payday', () => {
  it('comes from the setting or the last salary logged', () => {
    expect(salaryDayOf(25, [])).toBe(25);
    expect(salaryDayOf(0, [salary(day(2026, 11, 1)), salary(day(2026, 12, 1))])).toBe(1);
    expect(salaryDayOf(0, [])).toBeUndefined();
  });
  it('is today or the next one, the last day for 31', () => {
    expect(nextPayday(14, NOW)).toBe(day(2026, 12, 14));
    expect(nextPayday(1, NOW)).toBe(day(2027, 1, 1));
    expect(nextPayday(31, day(2027, 2, 3))).toBe(day(2027, 2, 28));
  });
});

describe('money calendar', () => {
  const card = bill({ id: 'card', kind: 'card', name: 'HDFC card', amount: 14000, dueAt: day(2026, 12, 18) });
  const part: MoneyEntry = { ...salary(day(2026, 12, 8), 4000), id: 'p', kind: 'cardpay', category: 'card-bill', billId: 'card', billDueAt: day(2026, 12, 18) };
  const rent = bill({ id: 'rent', name: 'Rent', amount: 20000, dueAt: day(2027, 1, 1), anchorDay: 1 });
  const airtel = bill({ id: 'airtel', name: 'Airtel', amount: 859, cycle: 'days', intervalDays: 28, dueAt: day(2026, 12, 19) });
  const late = bill({ id: 'late', name: 'Water', amount: 300, dueAt: day(2026, 12, 10) });
  const amma: Occasion = { id: 'o', kind: 'birthday', name: 'Amma', month: 11, day: 15, remindDays: 1, note: '', createdAt: 0, updatedAt: 0 };
  const ticket = { id: 't', title: 'Pushpa 3', meta: { ticket: { kind: 'movie', startsAt: new Date(2026, 11, 20, 19, 30).getTime() } } } as unknown as Item;

  const cal = buildMoneyCalendar({
    bills: [card, rent, airtel, late],
    entries: [salary(day(2026, 12, 1)), part],
    occasions: [amma],
    items: [ticket],
    now: NOW,
    salaryDay: 0,
    currency: 'INR',
  });

  it('adds up the bills before payday, part payments and overdue ones included', () => {
    expect(cal.payday).toEqual({ day: day(2027, 1, 1), amount: 85000 });
    // 10,000 left on the card + Airtel 859 + overdue water 300; rent falls on payday itself.
    expect(cal.neededBefore).toBe(11159);
    expect(cal.onPayday).toBe(20000);
    expect(cal.overdueCount).toBe(1);
  });

  it('lists everything in date order, an overdue bill on today', () => {
    expect(cal.events.map(e => [e.title, new Date(e.day).getDate()])).toEqual([
      ['Water', 14],
      ['Amma\'s birthday', 15],
      ['HDFC card', 18],
      ['Airtel', 19],
      ['Pushpa 3', 20],
      ['Rent', 1],
      ['Salary', 1],
    ]);
    expect(cal.events.find(e => e.title === 'HDFC card')?.amount).toBe(10000);
  });

  it('looks 30 days ahead when payday is unknown', () => {
    const c2 = buildMoneyCalendar({ bills: [airtel], entries: [], occasions: [], items: [], now: NOW, salaryDay: 0, currency: 'INR' });
    expect(c2.payday).toBeUndefined();
    expect(c2.until).toBe(day(2027, 1, 13));
    // 19 Dec and 16 Jan is past the 30 days.
    expect(c2.events.map(e => new Date(e.day).getDate())).toEqual([19]);
    expect(c2.neededBefore).toBe(859);
  });

  it('shows at least two weeks when payday is close', () => {
    const c3 = buildMoneyCalendar({ bills: [], entries: [], occasions: [], items: [], now: NOW, salaryDay: 15, currency: 'INR' });
    expect(c3.payday?.day).toBe(day(2026, 12, 15));
    expect(c3.until).toBe(day(2026, 12, 28));
    expect(c3.events.filter(e => e.kind === 'salary')).toHaveLength(1);
  });
});
