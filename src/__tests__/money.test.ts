import type { Bill, MoneyEntry } from '../types';
import { readMessage, readMessages, isCashWithdrawal, readStatement } from '../money/messages';
import {
  balancesWithPeople,
  billsLeftThisMonth,
  budgetStatus,
  cardCheck,
  entriesByDay,
  leftToPay,
  monthSummary,
  paidThisCycle,
  settles,
} from '../money/plan';
import { categoryForBill, guessCategory } from '../money/categories';
import { monthlyCost, nextDueDate, noonOf, cycleLabel } from '../bills/plan';

const day = (y: number, m: number, d: number) => noonOf(y, m - 1, d);
const NOW = new Date(2026, 11, 13, 18, 0, 0).getTime();

function entry(p: Partial<MoneyEntry>): MoneyEntry {
  return {
    id: Math.random().toString(36),
    kind: 'expense',
    amount: 100,
    currency: 'INR',
    category: 'food',
    method: 'upi',
    note: '',
    at: day(2026, 12, 10),
    source: 'manual',
    createdAt: 0,
    updatedAt: 0,
    ...p,
  };
}

function bill(p: Partial<Bill>): Bill {
  return {
    id: 'b1',
    kind: 'card',
    name: 'HDFC card',
    emoji: '💳',
    amount: 14000,
    currency: 'INR',
    cycle: 'monthly',
    dueAt: day(2026, 12, 25),
    anchorDay: 25,
    remindDays: 3,
    autopay: false,
    note: '',
    ended: false,
    createdAt: 0,
    updatedAt: 0,
    ...p,
  };
}

describe('bank messages', () => {
  it('reads UPI, card, NEFT credit and statement messages', () => {
    const upi = readMessage('Rs.499.00 debited from A/c XX1234 on 12-12-26 to VPA swiggy@icici (UPI Ref No 634512345678).', NOW);
    expect(upi).toMatchObject({ kind: 'expense', amount: 499, method: 'upi', last4: '1234', party: 'swiggy@icici', category: 'food', day: day(2026, 12, 12) });
    const card = readMessage('INR 2,340.00 spent on ICICI Bank Card XX9012 on 10-Dec-26 at AMAZON PAY IN. Avl Limit: INR 1,20,000.00.', NOW);
    expect(card).toMatchObject({ kind: 'expense', amount: 2340, method: 'card', last4: '9012', category: 'shopping', day: day(2026, 12, 10) });
    const salary = readMessage('Dear Customer, your A/c XX4321 is credited with INR 85,000.00 on 01-12-2026 by NEFT from ACME TECH PVT LTD - SALARY.', NOW);
    expect(salary).toMatchObject({ kind: 'income', amount: 85000, method: 'bank', category: 'salary' });
    const st = readMessage('Your HDFC Bank Credit Card XX1234 statement: Total due Rs.14,000.00, Min due Rs.700.00, due by 05-Jan-27.', NOW);
    expect(st).toMatchObject({ kind: 'statement', issuer: 'HDFC Bank', last4: '1234', amount: 14000, minimum: 700, dueAt: day(2027, 1, 5) });
  });

  it('skips OTPs and offers, and spots cash withdrawals', () => {
    expect(readMessage('123456 is your OTP for txn of Rs.500 at Amazon. Do not share.', NOW)).toBeNull();
    expect(readMessage('You are eligible for a pre-approved loan of up to Rs 5,00,000. Apply now!', NOW)).toBeNull();
    const atm = readMessage('Rs 10000 withdrawn at ATM from A/c XX1111 on 09-12-26', NOW)!;
    expect(atm).toMatchObject({ method: 'cash' });
    expect(isCashWithdrawal(atm)).toBe(true);
  });

  it('splits many pasted messages', () => {
    const text = [
      'Rs.120.00 debited from A/c XX1234 to VPA chai@ybl on 12-12-26',
      'Sent Rs.250.00 From HDFC Bank A/C *5678 To RAJU STORES On 11/12/26 Ref 123456789012',
      'OTP 4411 for login',
    ].join('\n\n');
    const all = readMessages(text, NOW);
    expect(all.map(g => g.amount)).toEqual([120, 250]);
    expect(all[1]).toMatchObject({ method: 'upi', party: 'RAJU STORES' });
  });

  it('never dates a spend in the future', () => {
    const g = readMessage('Rs.99 debited from A/c XX1234 on 30-12-26 to VPA x@ybl', NOW);
    expect(g && g.kind !== 'statement' ? g.day : 'x').toBeUndefined();
  });

  it('reads a statement without a due date only when it is clearly a card', () => {
    expect(readStatement('Total amount due Rs 500 for your order', NOW)).toBeNull();
    expect(readStatement('Credit card statement: total due Rs 3,200', NOW)).toMatchObject({ amount: 3200 });
  });
});

describe('categories', () => {
  it('guesses from words and maps bills', () => {
    expect(guessCategory('Uber trip', 'expense')).toBe('transport');
    expect(guessCategory('random', 'expense')).toBe('other');
    expect(guessCategory('salary', 'expense')).toBe('other');
    expect(categoryForBill({ kind: 'subscription' })).toBe('subscriptions');
    expect(categoryForBill({ kind: 'card' })).toBe('card-bill');
    expect(categoryForBill({ kind: 'bill', service: 'rent' })).toBe('rent');
  });
});

describe('month summary and budget', () => {
  const list = [
    entry({ amount: 500, method: 'upi', category: 'food' }),
    entry({ amount: 2000, method: 'card', category: 'shopping' }),
    entry({ amount: 300, method: 'cash', category: 'food' }),
    entry({ kind: 'income', amount: 85000, category: 'salary', method: 'bank' }),
    entry({ kind: 'cardpay', amount: 14000, category: 'card-bill' }),
    entry({ amount: 999, at: day(2026, 11, 30) }),
    entry({ amount: 50, currency: 'USD' }),
  ];
  it('counts spending, income and card bill payments apart', () => {
    const s = monthSummary(list, 2026, 11, 'INR');
    expect(s).toMatchObject({ spent: 2800, income: 85000, left: 82200, cardBillsPaid: 14000, count: 4 });
    expect(s.byCategory[0]).toEqual({ category: 'shopping', amount: 2000, count: 1 });
    expect(s.byCategory[1]).toEqual({ category: 'food', amount: 800, count: 2 });
    expect(s.byMethod.map(m => m.method)).toEqual(['card', 'upi', 'cash']);
  });
  it('works out what is left per day', () => {
    const b = budgetStatus(31000, 1000, 2026, 11, NOW)!;
    expect(b.daysLeft).toBe(19);
    expect(b.left).toBe(30000);
    expect(b.perDay).toBe(1578);
    expect(budgetStatus(0, 1000, 2026, 11, NOW)).toBeNull();
    expect(budgetStatus(500, 1000, 2026, 11, NOW)!.over).toBe(true);
  });
  it('groups by day, newest first', () => {
    const days = entriesByDay([entry({ at: day(2026, 12, 1) }), entry({ at: day(2026, 12, 12) }), entry({ at: day(2026, 12, 12) + 1000 })], 2026, 11);
    expect(days.map(d => d.entries.length)).toEqual([2, 1]);
  });
});

describe('bills paid in parts', () => {
  const b = bill({});
  const parts = [
    entry({ kind: 'cardpay', amount: 4000, billId: 'b1', billDueAt: b.dueAt }),
    entry({ kind: 'cardpay', amount: 999, billId: 'b1', billDueAt: day(2026, 11, 25) }),
  ];
  it('adds up only this due date', () => {
    expect(paidThisCycle(b, parts)).toBe(4000);
    expect(leftToPay(b, parts)).toBe(10000);
    expect(leftToPay({ ...b, amount: undefined }, parts)).toBeUndefined();
  });
  it('a rupee short still settles', () => {
    expect(settles(14000, 13999)).toBe(true);
    expect(settles(14000, 10000)).toBe(false);
    expect(settles(undefined, 0)).toBe(true);
  });
  it('lists what is still to pay this month', () => {
    const left = billsLeftThisMonth([b, bill({ id: 'b2', kind: 'bill', name: 'Rent', amount: 20000, dueAt: day(2026, 12, 5) })], parts, NOW);
    expect(left.map(l => [l.bill.name, l.left])).toEqual([
      ['Rent', 20000],
      ['HDFC card', 10000],
    ]);
  });
});

describe('card bill vs logged spends', () => {
  const b = bill({ cardItemId: 'card1', dueAt: day(2027, 1, 5) });
  it('says how much is not logged', () => {
    const logged = [
      entry({ method: 'card', cardItemId: 'card1', amount: 9200, at: day(2026, 12, 1) }),
      entry({ method: 'card', cardItemId: 'card2', amount: 5000, at: day(2026, 12, 1) }),
      entry({ method: 'card', cardItemId: 'card1', amount: 7000, at: day(2026, 10, 1) }),
    ];
    const chk = cardCheck(b, logged, [])!;
    expect(chk).toMatchObject({ statement: 14000, logged: 9200, difference: 4800 });
    expect(cardCheck(b, logged, [chk.key])).toBeNull();
  });
  it('stays quiet when it matches or there is no card', () => {
    expect(cardCheck(b, [entry({ method: 'card', cardItemId: 'card1', amount: 13950, at: day(2026, 12, 1) })], [])).toBeNull();
    expect(cardCheck(bill({}), [], [])).toBeNull();
  });
});

describe('money between people', () => {
  it('nets per person and drops what was paid back', () => {
    const list = [
      entry({ kind: 'lent', amount: 500, person: 'Rahul' }),
      entry({ kind: 'lent', amount: 300, person: 'rahul' }),
      entry({ kind: 'borrowed', amount: 200, person: 'Rahul' }),
      entry({ kind: 'lent', amount: 1000, person: 'Priya', settledAt: 5 }),
      entry({ kind: 'borrowed', amount: 50, person: 'Anu' }),
    ];
    expect(balancesWithPeople(list).map(p => [p.person, p.amount])).toEqual([
      ['Rahul', 600],
      ['Anu', -50],
    ]);
  });
});

describe('more bill cycles', () => {
  it('moves by 2 months, 6 months, 2 weeks and N days', () => {
    expect(nextDueDate(day(2026, 12, 31), 'bimonthly', 31)).toBe(day(2027, 2, 28));
    expect(nextDueDate(day(2026, 12, 15), 'halfyearly', 15)).toBe(day(2027, 6, 15));
    expect(nextDueDate(day(2026, 12, 28), 'biweekly', 28)).toBe(day(2027, 1, 11));
    expect(nextDueDate(day(2026, 12, 13), 'days', 13, 84)).toBe(day(2027, 3, 7));
    expect(nextDueDate(day(2026, 12, 13), 'days', 13)).toBe(day(2027, 1, 10));
  });
  it('costs per month and labels', () => {
    expect(monthlyCost({ amount: 600, cycle: 'halfyearly' })).toBe(100);
    expect(monthlyCost({ amount: 840, cycle: 'days', intervalDays: 84 })).toBeCloseTo(304.17, 1);
    expect(cycleLabel({ cycle: 'days', intervalDays: 56 })).toBe('Every 56 days');
    expect(cycleLabel({ cycle: 'bimonthly' })).toBe('Every 2 months');
  });
});
