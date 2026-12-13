import type { MoneyKind, PayMethod } from '../types';

/**
 * Spending and income categories. Short, familiar, and enough to answer
 * "where did the money go?" without making anyone sort every rupee.
 */

export interface CategoryDef {
  key: string;
  label: string;
  emoji: string;
  /** Which kinds of entry offer it. */
  kinds: MoneyKind[];
}

export const CATEGORIES: CategoryDef[] = [
  // Spending
  { key: 'food', label: 'Food & dining', emoji: '🍛', kinds: ['expense'] },
  { key: 'groceries', label: 'Groceries', emoji: '🛒', kinds: ['expense'] },
  { key: 'transport', label: 'Travel & cabs', emoji: '🚕', kinds: ['expense'] },
  { key: 'fuel', label: 'Fuel', emoji: '⛽', kinds: ['expense'] },
  { key: 'shopping', label: 'Shopping', emoji: '🛍️', kinds: ['expense'] },
  { key: 'bills', label: 'Bills & recharges', emoji: '🧾', kinds: ['expense'] },
  { key: 'subscriptions', label: 'Subscriptions', emoji: '📺', kinds: ['expense'] },
  { key: 'rent', label: 'Rent & home', emoji: '🏠', kinds: ['expense'] },
  { key: 'health', label: 'Health', emoji: '💊', kinds: ['expense'] },
  { key: 'education', label: 'Education', emoji: '📚', kinds: ['expense'] },
  { key: 'fun', label: 'Movies & fun', emoji: '🎬', kinds: ['expense'] },
  { key: 'trips', label: 'Trips', emoji: '🧳', kinds: ['expense'] },
  { key: 'family', label: 'Family', emoji: '👪', kinds: ['expense'] },
  { key: 'gifts', label: 'Gifts', emoji: '🎁', kinds: ['expense', 'income'] },
  { key: 'personal', label: 'Personal care', emoji: '💇', kinds: ['expense'] },
  { key: 'emi', label: 'Loan & EMI', emoji: '🏦', kinds: ['expense'] },
  { key: 'investing', label: 'Savings & investing', emoji: '📈', kinds: ['expense'] },
  { key: 'card-spends', label: 'Card spends (not sorted)', emoji: '💳', kinds: ['expense'] },
  // Income
  { key: 'salary', label: 'Salary', emoji: '💼', kinds: ['income'] },
  { key: 'bonus', label: 'Bonus', emoji: '🎉', kinds: ['income'] },
  { key: 'freelance', label: 'Freelance', emoji: '🧑‍💻', kinds: ['income'] },
  { key: 'interest', label: 'Interest & dividends', emoji: '🪙', kinds: ['income'] },
  { key: 'refund', label: 'Refund & cashback', emoji: '↩️', kinds: ['income'] },
  { key: 'rent-in', label: 'Rent received', emoji: '🔑', kinds: ['income'] },
  // Paying a card bill
  { key: 'card-bill', label: 'Card bill paid', emoji: '💳', kinds: ['cardpay'] },
  // Between people
  { key: 'people', label: 'Between people', emoji: '🤝', kinds: ['lent', 'borrowed'] },
  { key: 'other', label: 'Other', emoji: '•', kinds: ['expense', 'income'] },
];

const BY_KEY = new Map(CATEGORIES.map(c => [c.key, c]));

export function categoryOf(key: string | undefined): CategoryDef {
  return (key && BY_KEY.get(key)) || BY_KEY.get('other')!;
}

export function categoriesFor(kind: MoneyKind): CategoryDef[] {
  return CATEGORIES.filter(c => c.kinds.includes(kind));
}

export const METHODS: { key: PayMethod; label: string; icon: string }[] = [
  { key: 'upi', label: 'UPI', icon: '⚡' },
  { key: 'card', label: 'Card', icon: '💳' },
  { key: 'cash', label: 'Cash', icon: '💵' },
  { key: 'bank', label: 'Bank transfer', icon: '🏦' },
  { key: 'wallet', label: 'Wallet app', icon: '👛' },
  { key: 'other', label: 'Other', icon: '•' },
];

export function methodLabel(m: PayMethod | undefined): string {
  return METHODS.find(x => x.key === m)?.label ?? 'Other';
}

/** A bill's spending category: streaming → Subscriptions, rent → Rent, the rest → Bills. */
export function categoryForBill(bill: { kind: string; service?: string }): string {
  if (bill.kind === 'card') return 'card-bill';
  if (bill.kind === 'subscription' || bill.kind === 'trial') return 'subscriptions';
  if (bill.service === 'rent' || bill.service === 'maintenance') return 'rent';
  if (bill.service === 'loan-emi') return 'emi';
  if (bill.service === 'school-fees') return 'education';
  if (bill.service === 'insurance') return 'health';
  return 'bills';
}

/** Words in a message or note that point to a category ("swiggy" → Food). First match wins. */
const HINTS: [RegExp, string][] = [
  [/swiggy|zomato|restaurant|cafe|café|hotel|dominos|domino's|pizza|kfc|mcdonald|starbucks|eatsure|bakery|food/i, 'food'],
  [/bigbasket|blinkit|zepto|instamart|dmart|grocer|supermarket|more retail|reliance fresh|jiomart|milk|vegetable/i, 'groceries'],
  [/uber|ola\b|rapido|irctc|redbus|metro|bmtc|ksrtc|cab|auto|fastag|toll|parking|indigo|air india|akasa|makemytrip|goibibo|ixigo/i, 'transport'],
  [/petrol|diesel|fuel|hpcl|bpcl|indian oil|iocl|shell\b/i, 'fuel'],
  [/amazon|flipkart|myntra|ajio|meesho|nykaa|croma|reliance digital|decathlon|ikea|tata cliq/i, 'shopping'],
  [/netflix|prime video|hotstar|spotify|youtube|sonyliv|zee5|apple\.com|google play|icloud|chatgpt|openai|claude/i, 'subscriptions'],
  [/electricity|bescom|kseb|tneb|msedcl|airtel|jio\b|vodafone|\bvi\b|bsnl|broadband|act fibernet|recharge|dth|tata play|gas|water/i, 'bills'],
  [/rent|maintenance|society/i, 'rent'],
  [/pharmacy|apollo|medplus|1mg|netmeds|pharmeasy|hospital|clinic|doctor|lab|diagnostic/i, 'health'],
  [/bookmyshow|pvr|inox|cinepolis|district|paytm insider|movie|concert/i, 'fun'],
  [/emi\b|loan/i, 'emi'],
  [/mutual fund|sip\b|zerodha|groww|upstox|ppf|nps\b|fixed deposit|\bfd\b|recurring deposit/i, 'investing'],
  [/salary|sal cr|payroll/i, 'salary'],
  [/bonus/i, 'bonus'],
  [/interest|dividend/i, 'interest'],
  [/refund|cashback|reversal/i, 'refund'],
];

export function guessCategory(text: string, kind: MoneyKind): string {
  for (const [re, key] of HINTS) {
    if (re.test(text) && categoryOf(key).kinds.includes(kind)) return key;
  }
  return kind === 'income' ? 'other' : 'other';
}
