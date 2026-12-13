import type { MoneyKind, PayMethod } from '../types';
import { issuerOf, parseDate } from '../recognize/rules';
import { guessCategory } from './categories';

/**
 * Reads bank and UPI messages the person pastes or shares into Forward
 * ("Rs.499 debited from A/c XX1234 to swiggy@icici on 12-12-26 UPI Ref…").
 * Plain rules on the phone; nothing is sent anywhere, and Forward never reads
 * the SMS inbox itself (that needs Google's special approval).
 */

export interface SpendGuess {
  kind: Extract<MoneyKind, 'expense' | 'income'>;
  amount: number;
  currency: string;
  method: PayMethod;
  /** Card or account ending, when the message says. */
  last4?: string;
  /** Who was paid or who paid: "Swiggy", "swiggy@icici". */
  party?: string;
  /** Local noon of the day, when the message has a date. */
  day?: number;
  category: string;
  /** The message itself, kept as the entry's note. */
  text: string;
}

export interface StatementGuess {
  kind: 'statement';
  issuer?: string;
  last4?: string;
  amount: number;
  minimum?: number;
  currency: string;
  dueAt?: number;
  text: string;
}

export type MessageGuess = SpendGuess | StatementGuess;

const AMOUNT = /(?:₹|rs\.?|inr|\$|usd)\s*([\d,]+(?:\.\d{1,2})?)|([\d,]+(?:\.\d{1,2})?)\s*(?:rs\.?|inr)\b/i;
const DEBIT = /\b(debited|spent|paid|sent|purchase|purchased|txn of|transaction of|charged|deducted|withdrawn|payment of|dr\b)/i;
const CREDIT = /\b(credited|received|deposited|refund(ed)?|cashback|reversed|cr\b)/i;
const NOISE = /\b(otp|one time password|do not share|verification code)\b/i;
const PROMO = /\b(offer|eligible|pre-?approved|apply now|win|reward points? (are|is) expiring|upto|up to \d+% off|loan of up to)\b/i;
const STATEMENT = /\b(statement|total (amount )?due|min(imum)?\.? (amt|amount)? ?due|bill (generated|is due|amount))\b/i;

function amountOf(text: string): { value: number; currency: string } | null {
  const m = AMOUNT.exec(text);
  if (!m) return null;
  const raw = (m[1] ?? m[2] ?? '').replace(/,/g, '');
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return null;
  const currency = /\$|usd/i.test(m[0]) ? 'USD' : 'INR';
  return { value: Math.round(value * 100) / 100, currency };
}

function methodOf(text: string): PayMethod {
  if (/ref(?:erence)?(?: no)?\.?\s*:?\s*\d{12}\b/i.test(text)) return 'upi';
  if (/\bupi\b|vpa|@(ok|ybl|ibl|axl|paytm|apl|icici|hdfcbank|sbi|upi|axisbank|kotak)\b|gpay|google pay|phonepe|bhim/i.test(text)) return 'upi';
  if (/credit card|debit card|\bcard\b|\bcc\b|pos\b/i.test(text)) return 'card';
  if (/\batm\b|cash withdrawal/i.test(text)) return 'cash';
  if (/neft|imps|rtgs|a\/c|account|acct|net ?banking/i.test(text)) return 'bank';
  if (/wallet|paytm|amazon pay|mobikwik/i.test(text)) return 'wallet';
  return 'other';
}

function last4Of(text: string): string | undefined {
  const m = /(?:x{2,}|\*{2,}|ending(?: in| with)?|a\/c(?: no\.?)?|acct|card(?: no\.?)?)\s*[-:]?\s*[x*]*\s*(\d{4})\b/i.exec(text);
  return m?.[1];
}

function partyOf(text: string, kind: 'expense' | 'income'): string | undefined {
  const vpa = /\b([a-z0-9._-]{2,}@[a-z]{2,})\b/i.exec(text.replace(/\S+@\S+\.(com|in|org)\b/gi, ' '));
  const words =
    kind === 'expense'
      ? /\b(?:at|to|towards|for|info[:\s-]*|merchant[:\s-]*)\s+([A-Za-z][A-Za-z0-9&'. -]{1,40}?)(?=\s+(?:on|via|using|ref|upi|txn|avl|avbl|bal|from|thru|through)\b|[.,;:]|$)/i
      : /\b(?:from|by)\s+([A-Za-z][A-Za-z0-9&'. -]{1,40}?)(?=\s+(?:on|via|ref|upi|txn|avl|avbl|bal|to)\b|[.,;:]|$)/i;
  const m = words.exec(text);
  const name = m?.[1]?.trim();
  // "to your A/c", "at 10:30": not a name.
  if (name && !/^(your|a\/c|ac|account|acct|the|card|vpa|upi|rs\b|inr|\d)/i.test(name)) {
    return name.replace(/^(neft|imps|rtgs|upi)[\s-]+(from\s+)?/i, '').replace(/\s+/g, ' ');
  }
  return vpa?.[1]?.toLowerCase();
}

const NUM = String.raw`(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)`;
const TOTAL_RE = new RegExp(String.raw`(?:total (?:amount )?due|total amt due|amount due|total payable|bill amount|total outstanding|stmt amt|statement amount)[^\d₹]{0,24}` + NUM, 'i');
const MIN_RE = new RegExp(String.raw`min(?:imum)?\.? ?(?:amt|amount)? ?(?:due|payable)[^\d₹]{0,24}` + NUM, 'i');
const DUE_RE = /(?:due (?:date|by|on)|pay by|payable by|last date)[\s:.-]*(?:is\s*)?([^,;]{4,24})/i;

function money(raw: string | undefined): number | undefined {
  const n = Number((raw ?? '').replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : undefined;
}

/** "HDFC Bank Credit Card XX1234 statement: Total due Rs.14,000.00, Min due Rs.700.00, due by 05-Jan-27." */
export function readStatement(text: string, now: number): StatementGuess | null {
  const total = money(TOTAL_RE.exec(text)?.[1]);
  const minimum = money(MIN_RE.exec(text)?.[1]);
  const amount = total ?? minimum;
  if (!amount) return null;
  const dueText = DUE_RE.exec(text)?.[1];
  const dueAt = dueText ? parseDate(dueText, now) : undefined;
  if (!dueAt && !/credit card|card (no|ending)|statement/i.test(text)) return null;
  return {
    kind: 'statement',
    issuer: issuerOf(text),
    last4: last4Of(text),
    amount,
    minimum: total !== undefined ? minimum : undefined,
    currency: /\$|usd/i.test(text) ? 'USD' : 'INR',
    dueAt,
    text,
  };
}

/** One message. Null for OTPs, offers and anything that isn't money moving. */
export function readMessage(raw: string, now: number): MessageGuess | null {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (text.length < 12 || (NOISE.test(text) && !/\b(debited|credited|spent)\b/i.test(text))) return null;
  const amount = amountOf(text);
  if (!amount) return null;

  if (STATEMENT.test(text) && !/\b(debited|credited)\b/i.test(text)) {
    const statement = readStatement(text, now);
    if (statement) return statement;
  }
  if (PROMO.test(text) && !/\b(debited|credited)\b/i.test(text)) return null;

  const debit = DEBIT.exec(text);
  const credit = CREDIT.exec(text);
  if (!debit && !credit) return null;
  // "debited … credited to VPA": whichever word comes first says what happened to this account.
  const kind: 'expense' | 'income' = debit && (!credit || debit.index <= credit.index) ? 'expense' : 'income';
  const method = /\batm\b|cash withdrawal|withdrawn/i.test(text) && kind === 'expense' ? 'cash' : methodOf(text);
  const party = partyOf(text, kind);
  // Amounts and times out first, so "2,340.00 spent" isn't read as a date.
  const dateText = text
    .replace(/(?:₹|rs\.?|inr)\s*[\d,]+(?:\.\d+)?/gi, ' ')
    .replace(/\b\d[\d,]*\.\d+\b/g, ' ')
    .replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, ' ');
  const day = parseDate(dateText, now);
  return {
    kind,
    amount: amount.value,
    currency: amount.currency,
    method,
    last4: last4Of(text),
    party,
    // A date in the future is a misread (a due date, a reference number): use today.
    day: day && day <= now + 24 * 3600 * 1000 ? day : undefined,
    category: guessCategory(`${party ?? ''} ${text}`, kind),
    text,
  };
}

/** True for an ATM withdrawal: the cash is spent later, so it isn't spending yet. */
export function isCashWithdrawal(g: MessageGuess): boolean {
  return g.kind === 'expense' && /\batm\b|cash withdrawal|withdrawn at/i.test(g.text);
}

/**
 * Splits pasted text into messages: blank lines, or a new line that starts like
 * a bank message ("Rs.", "INR", "Dear", "Your A/c", "Sent Rs").
 */
export function splitMessages(text: string): string[] {
  const blocks = text
    .replace(/\r/g, '')
    .split(/\n\s*\n/)
    .flatMap(block => block.split(/\n(?=(?:rs\.?|inr|₹|dear|your |sent |received |a\/c|acct|update:|alert:)\s*)/i))
    .map(s => s.trim())
    .filter(Boolean);
  return blocks;
}

/** Every money message in pasted text, in order. */
export function readMessages(text: string, now: number): MessageGuess[] {
  const out: MessageGuess[] = [];
  for (const m of splitMessages(text)) {
    const g = readMessage(m, now);
    if (g) out.push(g);
  }
  return out;
}

/** Text that is clearly one bank or UPI message: shared text gets "Add to spending" instead of a plain note. */
export function looksLikeMoneyMessage(text: string, now: number): MessageGuess | null {
  if (text.length > 1200) return null;
  return readMessage(text, now);
}
