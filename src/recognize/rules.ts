import { noonOf } from '../bills/plan';
import { parseTotp } from '../wallet/totp';

/**
 * Reads the words on a shared screenshot (from the phone's own text reader,
 * src/recognize/reader.ts) and guesses what it is: a card or utility bill, a
 * login, or a two-factor QR code. Plain rules, no AI, nothing leaves the phone.
 *
 * A guess is only ever offered to the user ("Looks like a card bill"); nothing
 * is filed until they say so.
 */

export interface BillGuess {
  kind: 'card' | 'bill';
  /** "HDFC Bank", when the bank's name is on the statement. */
  issuer?: string;
  last4?: string;
  amount?: number;
  minimum?: number;
  currency: string;
  /** Local noon of the due day. */
  dueAt?: number;
}

export interface LoginGuess {
  website?: string;
  username?: string;
  password: string;
}

export interface TwoFactorGuess {
  /** The otpauth:// link exactly as the QR code holds it. */
  uri: string;
  issuer?: string;
  account?: string;
}

export type Recognition =
  | { kind: 'bill'; bill: BillGuess }
  | { kind: 'login'; login: LoginGuess }
  | { kind: '2fa'; totp: TwoFactorGuess };

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const BANKS: [RegExp, string][] = [
  [/\bhdfc\b/i, 'HDFC Bank'],
  [/\bicici\b/i, 'ICICI Bank'],
  [/\bsbi\b|state bank/i, 'SBI Card'],
  [/\baxis\b/i, 'Axis Bank'],
  [/\bkotak\b/i, 'Kotak'],
  [/\bau (small finance|bank)\b|\bau\s*lit\b|\bau\s*zenith\b/i, 'AU Bank'],
  [/\bidfc\b/i, 'IDFC FIRST'],
  [/\byes bank\b/i, 'Yes Bank'],
  [/\brbl\b/i, 'RBL Bank'],
  [/\bindusind\b/i, 'IndusInd'],
  [/american express|\bamex\b/i, 'Amex'],
  [/\bhsbc\b/i, 'HSBC'],
  [/standard chartered/i, 'Standard Chartered'],
  [/\bciti(bank)?\b/i, 'Citi'],
  [/\bonecard\b/i, 'OneCard'],
  [/\bfederal bank\b/i, 'Federal Bank'],
  [/bank of baroda|\bbob(card)?\b/i, 'Bank of Baroda'],
];

/** The bank's name, when the text has one. */
export function issuerOf(text: string): string | undefined {
  return BANKS.find(([re]) => re.test(text))?.[1];
}

function lines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map(l => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

// ── Money ──────────────────────────────────────────────────────────────────

const MONEY = /(₹|rs\.?|inr|\$|usd)?\s*((?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d{1,2})?)(?!\s*%)/gi;

/** Amounts on a line, in order of appearance. Skips bare numbers that look like years. */
function amountsIn(line: string): { value: number; symbol?: string }[] {
  const out: { value: number; symbol?: string }[] = [];
  for (const m of line.matchAll(MONEY)) {
    const raw = m[2].replace(/,/g, '');
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) continue;
    // A bare 4-digit number without a symbol or decimals is more likely a year or card digits.
    if (!m[1] && !raw.includes('.') && !m[2].includes(',') && /^(19|20)\d\d$/.test(raw)) continue;
    out.push({ value: Math.round(value * 100) / 100, symbol: m[1]?.toLowerCase() });
  }
  return out;
}

function currencyOf(text: string): string {
  if (/₹|\brs\.?\s*\d|\binr\b/i.test(text)) return 'INR';
  if (/\$\s*\d|\busd\b/i.test(text)) return 'USD';
  return 'INR';
}

/** The amount on a labelled line ("Total amount due ₹12,430.00"), or on the line after it. */
function amountAfter(all: string[], label: RegExp, avoid?: RegExp): number | undefined {
  for (let i = 0; i < all.length; i++) {
    const line = all[i];
    if (!label.test(line) || /date/i.test(line) || (avoid && avoid.test(line))) continue;
    const after = line.replace(label, ' ');
    const here = amountsIn(after);
    if (here.length) return here[0].value;
    const next = all[i + 1];
    if (next && !/date/i.test(next)) {
      const below = amountsIn(next);
      if (below.length) return below[0].value;
    }
  }
  return undefined;
}

// ── Dates ──────────────────────────────────────────────────────────────────

function monthIndex(word: string): number {
  return MONTHS.indexOf(word.slice(0, 3).toLowerCase());
}

/** A date written the Indian way (day first), with or without a year. Returns local noon. */
export function parseDate(text: string, now: number): number | undefined {
  const t = text.replace(/(\d)(st|nd|rd|th)\b/gi, '$1');
  const build = (y: number | undefined, m: number, d: number): number | undefined => {
    if (m < 0 || m > 11 || d < 1 || d > 31) return undefined;
    if (y !== undefined) {
      const year = y < 100 ? 2000 + y : y;
      const ms = noonOf(year, m, d);
      return new Date(ms).getDate() === d ? ms : undefined;
    }
    // No year: the next time that day comes round (today counts).
    const today = new Date(now);
    let ms = noonOf(today.getFullYear(), m, d);
    if (ms < noonOf(today.getFullYear(), today.getMonth(), today.getDate()) - 45 * 24 * 3600 * 1000) {
      ms = noonOf(today.getFullYear() + 1, m, d);
    }
    return new Date(ms).getDate() === d ? ms : undefined;
  };
  let m: RegExpExecArray | null;
  // 2026-12-18
  if ((m = /\b(20\d\d)[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(t))) return build(+m[1], +m[2] - 1, +m[3]);
  // 18/12/2026, 18-12-26
  if ((m = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/.exec(t))) return build(+m[3], +m[2] - 1, +m[1]);
  // 18 Dec 2026, 18-Dec-26, 18 December
  if ((m = /\b(\d{1,2})[\s-]*([a-z]{3,9})[\s,-]*(\d{2,4})?\b/i.exec(t)) && monthIndex(m[2]) >= 0) {
    return build(m[3] ? +m[3] : undefined, monthIndex(m[2]), +m[1]);
  }
  // Dec 18, 2026
  if ((m = /\b([a-z]{3,9})[\s.-]*(\d{1,2})(?:[\s,]+(\d{4}))?\b/i.exec(t)) && monthIndex(m[1]) >= 0) {
    return build(m[3] ? +m[3] : undefined, monthIndex(m[1]), +m[2]);
  }
  return undefined;
}

function dueDateIn(all: string[], now: number): number | undefined {
  const label = /(payment )?due (date|on|by)|pay by|last date|due date/i;
  for (let i = 0; i < all.length; i++) {
    if (!label.test(all[i])) continue;
    const here = parseDate(all[i].replace(label, ' '), now);
    if (here) return here;
    const next = all[i + 1] && parseDate(all[i + 1], now);
    if (next) return next;
  }
  return undefined;
}

// ── Bills ──────────────────────────────────────────────────────────────────

const TOTAL_DUE = /total (amount )?due|total payable|amount due|amount payable|total outstanding|bill amount|net payable|payable amount/i;
const MINIMUM_DUE = /min(imum)?\.? (amount )?due|minimum payable/i;

export function recognizeBill(text: string, now: number): BillGuess | null {
  const all = lines(text);
  const joined = all.join('\n');
  const amount = amountAfter(all, TOTAL_DUE, MINIMUM_DUE);
  const minimum = amountAfter(all, MINIMUM_DUE);
  const dueAt = dueDateIn(all, now);
  const cardWords = /credit card|card statement|card ending|card no|minimum (amount )?due|statement date|card number/i.test(joined);
  const billWords = /electricity|consumer (no|number)|bill (no|number|date)|broadband|postpaid|water bill|gas bill|invoice/i.test(joined);
  // Two of: an amount due, a due date, words that say "bill". Keeps photos of price tags out.
  const signals = [amount !== undefined || minimum !== undefined, dueAt !== undefined, cardWords || billWords].filter(Boolean).length;
  if (signals < 2 || (amount === undefined && minimum === undefined)) return null;

  const last = /(?:x{2,}|\*{2,}|•{2,}|ending(?: in| with)?)\s*[-:]?\s*(\d{4})\b/i.exec(joined);
  const issuer = BANKS.find(([re]) => re.test(joined))?.[1];
  return {
    kind: cardWords || minimum !== undefined ? 'card' : 'bill',
    issuer,
    last4: last?.[1],
    amount: amount ?? minimum,
    minimum: amount !== undefined ? minimum : undefined,
    currency: currencyOf(joined),
    dueAt,
  };
}

// ── Logins ─────────────────────────────────────────────────────────────────

const USER_LABEL = /^(user ?name|user ?id|login( id)?|e-?mail( id| address)?|customer id|account( id)?)\s*[:\-–]?\s*/i;
const PASS_LABEL = /^(password|passcode|pwd|pass)\s*[:\-–]?\s*/i;
const UI_WORDS = /\b(forgot|sign in|log ?in|show|remember|reset|enter|continue|submit|required)\b/i;

function valueAfter(all: string[], label: RegExp): string | undefined {
  for (let i = 0; i < all.length; i++) {
    const line = all[i];
    if (!label.test(line)) continue;
    const rest = line.replace(label, '').trim();
    const pick = (v: string | undefined) =>
      v && !/\s/.test(v) && v.length >= 3 && !/^[•*·.●]+$/.test(v) && !UI_WORDS.test(v) ? v : undefined;
    if (rest) {
      const v = pick(rest);
      if (v) return v;
      continue;
    }
    const v = pick(all[i + 1]);
    if (v) return v;
  }
  return undefined;
}

export function recognizeLogin(text: string): LoginGuess | null {
  const all = lines(text);
  const password = valueAfter(all, PASS_LABEL);
  if (!password) return null;
  const username = valueAfter(all, USER_LABEL);
  if (!username) return null;
  const site =
    /\bhttps?:\/\/([a-z0-9.-]+\.[a-z]{2,})/i.exec(text)?.[1] ??
    /\b((?:[a-z0-9-]+\.)+(?:com|in|org|net|io|app|co|dev|me|ai|edu|gov))\b/i.exec(text.replace(/\S+@\S+/g, ' '))?.[1];
  return { username, password, website: site?.replace(/^www\./i, '').toLowerCase() };
}

// ── Two-factor QR codes ──────────────────────────────────────────────────

export function recognizeTwoFactor(codes: readonly string[]): TwoFactorGuess | null {
  for (const raw of codes) {
    const uri = raw.trim();
    if (!/^otpauth:\/\/totp\//i.test(uri)) continue;
    const cfg = parseTotp(uri);
    if (!cfg) continue;
    return { uri, issuer: cfg.issuer, account: cfg.account };
  }
  return null;
}

/** What the screenshot most likely is, or null. A QR code wins, then a login, then a bill. */
export function recognize(text: string, codes: readonly string[], now: number): Recognition | null {
  const totp = recognizeTwoFactor(codes);
  if (totp) return { kind: '2fa', totp };
  const login = recognizeLogin(text);
  if (login) return { kind: 'login', login };
  const bill = recognizeBill(text, now);
  if (bill) return { kind: 'bill', bill };
  return null;
}
