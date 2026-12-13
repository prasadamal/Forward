import type { Item, Occasion } from '../types';
import { nextOccurrence, occasionNotifications, parseVcf, parseVcfDate, upcoming, whenLabel, yearsOn } from '../occasions/plan';
import { docReminderAt, expiryStatus, recognizeTicket, splitTickets, ticketReminderAt, ticketStatus, timeIn } from '../wallet/tickets';
import { noonOf } from '../bills/plan';
import { recognizeAnything } from '../recognize/everything';

const NOW = new Date(2026, 11, 13, 18, 0, 0).getTime();
const day = (y: number, m: number, d: number) => noonOf(y, m - 1, d);

function occ(p: Partial<Occasion>): Occasion {
  return { id: 'o1', kind: 'birthday', name: 'Amma', month: 11, day: 14, remindDays: 1, note: '', createdAt: 0, updatedAt: 0, ...p };
}

describe('birthdays', () => {
  it('finds the next one, today counting', () => {
    expect(nextOccurrence(occ({ month: 11, day: 13 }), NOW)).toBe(day(2026, 12, 13));
    expect(nextOccurrence(occ({ month: 0, day: 2 }), NOW)).toBe(day(2027, 1, 2));
    expect(nextOccurrence(occ({ month: 1, day: 29 }), NOW)).toBe(day(2027, 2, 28));
    expect(whenLabel(occ({}), NOW).text).toBe('Tomorrow');
    expect(whenLabel(occ({ month: 2, day: 21 }), NOW).text).toBe('On 21 Mar');
  });
  it('says the age or years', () => {
    expect(yearsOn(occ({ month: 2, day: 21, year: 1994 }), NOW)).toBe('turns 33');
    expect(yearsOn(occ({ kind: 'anniversary', month: 10, day: 2, year: 1990 }), NOW)).toBe('37 years');
    expect(yearsOn(occ({}), NOW)).toBeUndefined();
  });
  it('lists the next few days and schedules reminders without names by default', () => {
    expect(upcoming([occ({}), occ({ id: 'o2', month: 5, day: 1 })], NOW, 7).map(o => o.id)).toEqual(['o1']);
    const n = occasionNotifications([occ({})], NOW, false);
    // The day-before reminder (13 Dec 9 am) has passed; the one on the day remains.
    expect(n).toHaveLength(1);
    expect(n[0].body).toBe('A birthday you track in Forward is today.');
    expect(occasionNotifications([occ({})], NOW, true)[0].body).toBe("Amma's birthday is today.");
  });
  it('reads a contacts file', () => {
    const vcf = 'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Rahul K\r\nBDAY:1994-03-21\r\nEND:VCARD\r\nBEGIN:VCARD\r\nN:Menon;Amma;;;\r\nBDAY:--0815\r\nitem1.X-ANNIVERSARY:19901102\r\nEND:VCARD\r\nBEGIN:VCARD\r\nFN:No Date\r\nEND:VCARD';
    expect(parseVcf(vcf)).toEqual([
      { name: 'Rahul K', kind: 'birthday', month: 2, day: 21, year: 1994 },
      { name: 'Amma Menon', kind: 'birthday', month: 7, day: 15, year: undefined },
      { name: 'Amma Menon', kind: 'anniversary', month: 10, day: 2, year: 1990 },
    ]);
    expect(parseVcfDate('1604-05-14')).toEqual({ month: 4, day: 14, year: undefined });
    expect(parseVcfDate('nonsense')).toBeNull();
  });
});

describe('tickets', () => {
  const at = new Date(2026, 11, 13, 19, 30).getTime();
  it('counts down', () => {
    expect(ticketStatus({ kind: 'movie', startsAt: at }, NOW)).toMatchObject({ phase: 'soon', big: '1 h 30 min', when: 'Today · 7:30 PM' });
    expect(ticketStatus({ kind: 'movie', startsAt: at }, at - 10 * 60000).big).toBe('10 min');
    expect(ticketStatus({ kind: 'movie', startsAt: at }, at + 60000).phase).toBe('now');
    expect(ticketStatus({ kind: 'movie', startsAt: at }, at + 4 * 3600000).phase).toBe('past');
    expect(ticketStatus({ kind: 'train', startsAt: day(2026, 12, 20) }, NOW)).toMatchObject({ phase: 'later', big: '7 days' });
  });
  it('reminds 3 hours before, or the evening before an early start', () => {
    expect(ticketReminderAt({ kind: 'movie', startsAt: at }, NOW - 3600000 * 5)).toBe(at - 3 * 3600000);
    const early = new Date(2026, 11, 20, 6, 0).getTime();
    expect(ticketReminderAt({ kind: 'train', startsAt: early }, NOW)).toBe(new Date(2026, 11, 19, 20, 0).getTime());
  });
  it('splits upcoming and past', () => {
    const item = (id: string, startsAt: number) => ({ id, meta: { ticket: { kind: 'bus', startsAt } } }) as unknown as Item;
    const s = splitTickets([item('a', at), item('b', NOW - 86400000), item('c', at - 3600000)], NOW);
    expect(s.upcoming.map(i => i.id)).toEqual(['c', 'a']);
    expect(s.past.map(i => i.id)).toEqual(['b']);
  });
  it('reads times and ticket screenshots', () => {
    expect(timeIn('Show 07:45 PM')).toBe(19 * 60 + 45);
    expect(timeIn('Dep 06.10')).toBe(370);
    const movie = recognizeTicket('BookMyShow\nPushpa 3\nPVR Orion Mall\nSat, 20 Dec 2026 | 07:30 PM\nSCREEN 4\nSeats: G12, G13\nBooking ID: TXK9Q2', NOW);
    expect(movie).toMatchObject({ kind: 'movie', title: 'Pushpa 3', place: '4', seats: 'G12, G13', bookingRef: 'TXK9Q2' });
    expect(movie?.startsAt).toBe(new Date(2026, 11, 20, 19, 30).getTime());
    const train = recognizeTicket('IRCTC e-ticket\nPNR No: 4521367890\nTrain No: 12677\nFrom: SBC to ERS\nDeparture 21:45 22-Dec-2026\nCoach: S4 Berth: 32', NOW);
    expect(train).toMatchObject({ kind: 'train', bookingRef: '4521367890', from: 'SBC', to: 'ERS', place: 'S4', seats: '32' });
    expect(recognizeTicket('Grocery list: milk, eggs', NOW)).toBeNull();
  });
  it('offers a ticket or a payment from a screenshot', () => {
    expect(recognizeAnything('BookMyShow\nSat, 20 Dec 2026 07:30 PM\nSCREEN 4', [], NOW)?.kind).toBe('ticket');
    const pay = recognizeAnything('₹500\nPaid to Raju Stores\nUPI transaction ID 634512345678\n12 Dec 2026', [], NOW);
    expect(pay).toMatchObject({ kind: 'payment', payment: { amount: 500, method: 'upi' } });
  });
});

describe('documents', () => {
  it('says when it runs out and reminds a month before', () => {
    expect(expiryStatus({ kind: 'passport', expiresAt: day(2026, 12, 20) }, NOW)).toMatchObject({ text: 'Expires in 7 days', tone: 'warning' });
    expect(expiryStatus({ kind: 'passport', expiresAt: day(2026, 12, 1) }, NOW)?.tone).toBe('danger');
    expect(expiryStatus({ kind: 'certificate' }, NOW)).toBeNull();
    expect(docReminderAt({ kind: 'insurance', expiresAt: day(2027, 6, 30) }, NOW)).toBe(new Date(2027, 4, 31, 9).getTime());
    expect(docReminderAt({ kind: 'insurance', expiresAt: day(2026, 12, 20) }, NOW)).toBe(new Date(2026, 11, 19, 9).getTime());
  });
});
