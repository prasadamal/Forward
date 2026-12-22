/**
 * Core data model for Adukku.
 *
 * Everything the user forwards (links, notes, memes, files) and everything they
 * lock away (cards, logins, secrets) is an `Item`. Items live in any number of
 * `Folder`s, and folders nest to unlimited depth through `parentId`.
 */

export type ItemType =
  | 'link'
  | 'note'
  | 'image'
  | 'video'
  | 'file'
  | 'card'
  | 'login'
  | 'secret';

/** Item types that belong to the Wallet and are always treated as sensitive. */
export const WALLET_TYPES: readonly ItemType[] = ['card', 'login', 'secret'];

export function isWalletType(type: ItemType): boolean {
  return WALLET_TYPES.includes(type);
}

/** Where an item came from. Detected from the link or the share payload. */
export type Source =
  | 'youtube'
  | 'instagram'
  | 'x'
  | 'reddit'
  | 'facebook'
  | 'linkedin'
  | 'threads'
  | 'pinterest'
  | 'spotify'
  | 'maps'
  | 'whatsapp'
  | 'telegram'
  | 'web'
  | 'shared'
  | 'manual';

export type CardBrand =
  | 'visa'
  | 'mastercard'
  | 'rupay'
  | 'amex'
  | 'diners'
  | 'discover'
  | 'jcb'
  | 'maestro'
  | 'unionpay'
  | 'other';

export type CardKind = 'credit' | 'debit' | 'prepaid' | 'other';

export interface LinkMeta {
  siteName?: string;
  author?: string;
  description?: string;
  imageUrl?: string;
  /** When the link preview was last fetched (ms). Undefined = never fetched. */
  previewAt?: number;
  /** Last time a preview was tried and the site shared nothing (Instagram's login wall, offline). */
  previewTriedAt?: number;
  /** The title is a placeholder that a link preview may replace. */
  autoTitle?: boolean;
  /** Final URL after redirects, when different (e.g. Maps short links). */
  finalUrl?: string;
}

export interface MediaMeta {
  mime: string;
  size: number;
  width?: number;
  height?: number;
  durationMs?: number;
  fileName?: string;
}

export interface CardMeta {
  brand: CardBrand;
  last4: string;
  holder: string;
  /** MM/YY */
  expiry: string;
  issuer: string;
  kind: CardKind;
  /** Index into CARD_THEMES. */
  theme: number;
}

export interface LoginMeta {
  username: string;
  website: string;
  /** A two-factor setup key is saved (the key itself is in the secret). */
  hasTotp?: boolean;
  /** When the password was last changed (ms), for the "old password" check. */
  passwordChangedAt?: number;
}

/** "Remind me about this" (ms since epoch). Cleared when done. */
export interface ReminderMeta {
  at: number;
}

/** "Want to watch" on a streaming service (key from src/bills/services.ts). */
export interface WatchMeta {
  service: string;
  /** Set once watched; the item stays as a record. */
  watchedAt?: number;
}

/** A ticket in the Wallet: a movie, bus, train, flight or event booking (the item holds the PDF or screenshot). */
export type TicketKind = 'movie' | 'bus' | 'train' | 'flight' | 'event' | 'other';

export interface TicketMeta {
  kind: TicketKind;
  /** When it starts (ms): show time, departure, gates open. */
  startsAt: number;
  /** When it ends (ms), if known. The ticket moves to "Past" after this (or a few hours after it starts). */
  endsAt?: number;
  /** "Bengaluru", "PVR Orion": where it starts. */
  from?: string;
  /** "Kochi": where it goes (journeys only). */
  to?: string;
  /** Screen, coach, gate or platform. */
  place?: string;
  /** Seats or berths, as written on the ticket. */
  seats?: string;
  /** PNR or booking ID. */
  bookingRef?: string;
}

/** An important document in the Wallet: certificates, IDs, insurance, warranties. */
export type DocKind =
  | 'certificate'
  | 'id'
  | 'passport'
  | 'licence'
  | 'vehicle'
  | 'insurance'
  | 'warranty'
  | 'medical'
  | 'property'
  | 'other';

export interface DocMeta {
  kind: DocKind;
  /** Whose document it is ("Me", "Amma"). */
  holder?: string;
  /** When it runs out (local noon, ms): passport, licence, insurance, PUC, warranty. */
  expiresAt?: number;
  issuedAt?: number;
}

/** Non-secret structured data. Safe to keep in memory while unlocked. */
export interface ItemMeta {
  ticket?: TicketMeta;
  doc?: DocMeta;
  reminder?: ReminderMeta;
  watch?: WatchMeta;
  link?: LinkMeta;
  media?: MediaMeta;
  card?: CardMeta;
  login?: LoginMeta;
}

export interface Item {
  id: string;
  type: ItemType;
  title: string;
  /** Note body, caption, or a description of the item. */
  text: string;
  url?: string;
  source: Source;
  tags: string[];
  folderIds: string[];
  pinned: boolean;
  /** Content stays hidden until the user reveals it. Always true for wallet items. */
  sensitive: boolean;
  /** 'auto' means the auto-filer may still move the item (e.g. after a preview loads). */
  filing: 'auto' | 'manual';
  meta: ItemMeta;
  hasThumb: boolean;
  hasBlob: boolean;
  createdAt: number;
  updatedAt: number;
  trashedAt?: number;
}

export interface CardSecret {
  number: string;
  cvv: string;
  pin: string;
}

export interface LoginSecret {
  password: string;
  /** Two-factor setup key or otpauth:// link (src/wallet/totp.ts). */
  totp?: string;
  /** Earlier passwords, newest first (max 10), in case a change didn't stick. */
  history?: { password: string; changedAt: number }[];
}

/** Secret payloads. Loaded from the database only when the user opens an item. */
export interface ItemSecret {
  card?: CardSecret;
  login?: LoginSecret;
  /** Secure note body. */
  note?: string;
}

export interface Folder {
  id: string;
  /** null = top level. Nesting depth is unlimited. */
  parentId: string | null;
  name: string;
  emoji: string;
  color: string;
  /** Words or phrases that auto-file matching items into this folder. */
  keywords: string[];
  /** Created by the auto-filer rather than by the user. */
  auto: boolean;
  /**
   * Stable identity for smart folders ("place:Bangalore", "topic:Food") so
   * auto-filing keeps working after the user renames or moves the folder.
   */
  smartKey?: string;
  createdAt: number;
  updatedAt: number;
}

export type BlobKind = 'original' | 'thumb';

export interface StoredBlob {
  mime: string;
  data: Uint8Array;
  width?: number;
  height?: number;
}

export interface VaultSettings {
  /** Seconds in background before the vault locks. 0 = immediately. */
  autoLockSeconds: number;
  /** Block screenshots/screen recording and hide content in the app switcher. */
  blockScreenshots: boolean;
  /** Fetch titles and thumbnails for links from the site that was shared. */
  linkPreviews: boolean;
  /** Automatically file forwarded items into folders. */
  autoFile: boolean;
  /** Ask for Face ID / fingerprint / passcode before revealing card numbers & passwords. */
  revealNeedsAuth: boolean;
  /** Seconds after which copied secrets are wiped from the clipboard. 0 = never. */
  clipboardClearSeconds: number;
  /**
   * Short answers above search results from the phone's own built-in AI model
   * (Apple Intelligence, Gemini Nano). Never a cloud model. Off until device-tested.
   */
  smartAnswers: boolean;
  /** Show the bill's name and amount in its notification. Off: "A payment is due tomorrow". */
  billDetailsInNotifications: boolean;
  /** The "Bring in what you've already saved" card on Home was closed. */
  importTipDismissed: boolean;
  /** Spending limit for a month in the main currency. 0 = no budget. */
  monthlyBudget: number;
  /** The currency new expenses start in. */
  moneyCurrency: string;
  /** Card-bill checks the person answered "It's fine" to ("billId:dueAt"). */
  dismissedChecks: string[];
  /** Day of the month salary comes (1–31; 31 = the last day). 0 = guess from the last salary logged. */
  salaryDay: number;
  /** How items inside a folder are laid out: 2-column tiles (default), slim rows, or one line each. */
  folderView: FolderView;
}

export type FolderView = 'tiles' | 'list' | 'compact';

export const DEFAULT_SETTINGS: VaultSettings = {
  autoLockSeconds: 60,
  blockScreenshots: true,
  linkPreviews: true,
  autoFile: true,
  revealNeedsAuth: true,
  clipboardClearSeconds: 45,
  smartAnswers: false,
  billDetailsInNotifications: false,
  importTipDismissed: false,
  monthlyBudget: 0,
  moneyCurrency: 'INR',
  dismissedChecks: [],
  salaryDay: 0,
  folderView: 'tiles',
};

// ── Bills & subscriptions ────────────────────────────────────────────────

/** subscription: Netflix, Spotify… · bill: electricity, rent… · card: a credit card's due date · trial: a free trial that will start charging. */
export type BillKind = 'subscription' | 'bill' | 'card' | 'trial';
/** 'days' repeats every `intervalDays` days: prepaid mobile plans run 28, 56 or 84 days. */
export type BillCycle =
  | 'weekly'
  | 'biweekly'
  | 'monthly'
  | 'bimonthly'
  | 'quarterly'
  | 'halfyearly'
  | 'yearly'
  | 'days'
  | 'once';

export interface Bill {
  id: string;
  kind: BillKind;
  name: string;
  /** Known service key (src/bills/services.ts), e.g. "netflix". */
  service?: string;
  emoji: string;
  /** In the currency's main unit (rupees, dollars). Unknown or varying = undefined. */
  amount?: number;
  /** ISO 4217 code, e.g. "INR". */
  currency: string;
  cycle: BillCycle;
  /** Next due date: local noon of that day (ms). */
  dueAt: number;
  /** Day of month the bill falls on (1–31), so 31 Jan → 28 Feb → 31 Mar doesn't drift. */
  anchorDay: number;
  /** Remind this many days before the due date (0 = on the day only). */
  remindDays: number;
  /** Paid automatically (card or UPI mandate): Adukku marks it paid on the due date. */
  autopay: boolean;
  /** Wallet card this bill belongs to (credit card bills) or is paid with. */
  cardItemId?: string;
  /** For cycle 'days': how many days between due dates (28, 84…). */
  intervalDays?: number;
  /** Credit cards: the minimum due on this statement. */
  minDue?: number;
  /** How it's usually paid, so a payment lands in spending with the right method. */
  payMethod?: PayMethod;
  note: string;
  /** Finished: a cancelled subscription, an ended trial or a paid one-off bill. */
  ended: boolean;
  lastPaidAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface BillPayment {
  billId: string;
  /** The due date this payment settled. */
  dueAt: number;
  paidAt: number;
  amount?: number;
  /** Recorded automatically for an auto-pay bill. */
  auto: boolean;
}

export type ThemePreference = 'light' | 'dark' | 'system';

/** A file handed to Adukku by the OS share sheet or a picker. */
export interface IncomingFile {
  uri: string;
  mimeType: string;
  name: string;
  size?: number;
  width?: number;
  height?: number;
  durationMs?: number;
  /** A preview frame the iPhone's share extension wrote next to a video; deleted with it. */
  thumbnailUri?: string;
}

/** Everything another app forwarded to us in one share action. */
export interface IncomingShare {
  id: string;
  receivedAt: number;
  text?: string;
  /** Title/subject provided by the sending app (Android EXTRA_SUBJECT, Safari page title…). */
  subject?: string;
  /** Page description provided by the sending app (Safari on iOS). */
  description?: string;
  files: IncomingFile[];
  /** 'share' = arrived from another app via the share sheet; 'app' = added inside Adukku. */
  origin?: 'share' | 'app';
  /** File straight into this folder instead of auto-sorting. */
  folderId?: string;
}

// ── Money: spending, income and money lent ───────────────────────────────

/**
 * expense: money spent · income: salary, bonus, refunds · cardpay: paying off a credit card bill (not
 * new spending: the card spends were already counted) · lent / borrowed: money between people.
 */
export type MoneyKind = 'expense' | 'income' | 'cardpay' | 'lent' | 'borrowed';

export type PayMethod = 'upi' | 'card' | 'cash' | 'bank' | 'wallet' | 'other';

export interface MoneyEntry {
  id: string;
  kind: MoneyKind;
  /** Always positive, in the currency's main unit. */
  amount: number;
  currency: string;
  /** Key from src/money/categories.ts. */
  category: string;
  method: PayMethod;
  /** Wallet card used (method 'card') or the card a cardpay settled. */
  cardItemId?: string;
  /** The bill this pays towards, and which due date. */
  billId?: string;
  billDueAt?: number;
  /** Lent / borrowed: who. */
  person?: string;
  /** Lent / borrowed: when it was paid back. */
  settledAt?: number;
  note: string;
  /** When it happened (ms). */
  at: number;
  /** manual · bill (closing a bill's due date) · part (a part payment) · auto (auto-pay) · message (read from a bank message) · picture (read from a screenshot) */
  source: 'manual' | 'bill' | 'part' | 'auto' | 'message' | 'picture';
  createdAt: number;
  updatedAt: number;
}

/** Birthdays, anniversaries and other dates that come round every year. */
export type OccasionKind = 'birthday' | 'anniversary' | 'other';

export interface Occasion {
  id: string;
  kind: OccasionKind;
  /** "Amma", "Rahul & Priya". */
  name: string;
  /** 0–11. */
  month: number;
  day: number;
  /** Birth or wedding year, when known (for "turns 30"). */
  year?: number;
  /** Days before to remind (0 = on the day only). */
  remindDays: number;
  note: string;
  createdAt: number;
  updatedAt: number;
}
