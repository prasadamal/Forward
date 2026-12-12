import { noonOf } from '../bills/plan';
import { parseDate, recognize, recognizeBill, recognizeLogin, recognizeTwoFactor } from '../recognize/rules';

// Saturday 12 December 2026, 8 pm local time.
const NOW = new Date(2026, 11, 12, 20, 0).getTime();
const day = (y: number, m: number, d: number) => noonOf(y, m - 1, d);

describe('parseDate', () => {
  it.each([
    ['18 Dec 2026', day(2026, 12, 18)],
    ['18-Dec-26', day(2026, 12, 18)],
    ['18/12/2026', day(2026, 12, 18)],
    ['2026-12-18', day(2026, 12, 18)],
    ['Dec 18, 2026', day(2026, 12, 18)],
    ['18th December 2026', day(2026, 12, 18)],
    ['05 Jan', day(2027, 1, 5)],
    ['18 Dec', day(2026, 12, 18)],
  ])('reads %s', (text, expected) => {
    expect(parseDate(text, NOW)).toBe(expected);
  });

  it('rejects days that do not exist', () => {
    expect(parseDate('31/02/2027', NOW)).toBeUndefined();
    expect(parseDate('no date here', NOW)).toBeUndefined();
  });
});

describe('recognizeBill', () => {
  it('reads a credit card statement screenshot', () => {
    const text = [
      'HDFC Bank Credit Card Statement',
      'Card No: XXXX XXXX XXXX 4821',
      'Total Amount Due',
      '₹12,430.00',
      'Minimum Amount Due ₹620.00',
      'Payment Due Date 18 Dec 2026',
    ].join('\n');
    expect(recognizeBill(text, NOW)).toEqual({
      kind: 'card',
      issuer: 'HDFC Bank',
      last4: '4821',
      amount: 12430,
      minimum: 620,
      currency: 'INR',
      dueAt: day(2026, 12, 18),
    });
  });

  it('reads an electricity bill', () => {
    const text = ['BESCOM Electricity Bill', 'Consumer No 1234567890', 'Amount Payable Rs. 1,845', 'Due Date: 22/12/2026'].join('\n');
    const bill = recognizeBill(text, NOW);
    expect(bill).toMatchObject({ kind: 'bill', amount: 1845, currency: 'INR', dueAt: day(2026, 12, 22) });
  });

  it('ignores a receipt or a price tag', () => {
    expect(recognizeBill('Truffles\nBurger 349\nFries 129\nTotal 478', NOW)).toBeNull();
    expect(recognizeBill('Sale! ₹999 only', NOW)).toBeNull();
  });

  it('reads dollars', () => {
    const bill = recognizeBill('Credit card statement\nTotal due $412.50\nPay by Dec 28, 2026', NOW);
    expect(bill).toMatchObject({ amount: 412.5, currency: 'USD', dueAt: day(2026, 12, 28) });
  });
});

describe('recognizeLogin', () => {
  it('reads a username and password written on one line each', () => {
    expect(recognizeLogin('Wi-Fi portal\nwww.example.com\nUsername: amal.p\nPassword: S3cret!pass')).toEqual({
      username: 'amal.p',
      password: 'S3cret!pass',
      website: 'example.com',
    });
  });

  it('reads values written under their labels', () => {
    expect(recognizeLogin('Email\namal@example.com\nPassword\nhunter22')).toMatchObject({
      username: 'amal@example.com',
      password: 'hunter22',
    });
  });

  it('ignores an empty sign-in page', () => {
    expect(recognizeLogin('Sign in\nEmail\nPassword\nForgot password?\nSign in')).toBeNull();
    expect(recognizeLogin('Username: amal\nPassword: ••••••••')).toBeNull();
  });
});

describe('recognizeTwoFactor', () => {
  it('finds an otpauth QR code', () => {
    const uri = 'otpauth://totp/GitHub:amal?secret=JBSWY3DPEHPK3PXP&issuer=GitHub';
    expect(recognizeTwoFactor(['https://example.com', uri])).toEqual({ uri, issuer: 'GitHub', account: 'amal' });
  });

  it('ignores other QR codes', () => {
    expect(recognizeTwoFactor(['upi://pay?pa=shop@bank', 'otpauth://hotp/x?secret=JBSWY3DPEHPK3PXP'])).toBeNull();
  });
});

describe('recognize', () => {
  it('prefers a QR code, then a login, then a bill', () => {
    const uri = 'otpauth://totp/Acme:me?secret=JBSWY3DPEHPK3PXP';
    expect(recognize('Total due ₹100\nDue date 18 Dec', [uri], NOW)?.kind).toBe('2fa');
    expect(recognize('Username: amal\nPassword: abc12345\nTotal due ₹100', [], NOW)?.kind).toBe('login');
    expect(recognize('Credit card\nTotal due ₹100\nDue date 18 Dec', [], NOW)?.kind).toBe('bill');
    expect(recognize('A cat on a sofa', [], NOW)).toBeNull();
  });
});
