import type { DocMeta, Item, TicketKind, TicketMeta } from '../types';
import { daysUntil, formatDay } from '../bills/plan';
import { parseDate } from '../recognize/rules';

/**
 * Tickets and important documents in the Wallet: how long until the show or
 * the train, when a passport or insurance runs out, and reading a ticket
 * screenshot. Pure functions.
 */

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export const TICKET_KINDS: { key: TicketKind; label: string; emoji: string }[] = [
  { key: 'movie', label: 'Movie', emoji: '🎬' },
  { key: 'train', label: 'Train', emoji: '🚆' },
  { key: 'bus', label: 'Bus', emoji: '🚌' },
  { key: 'flight', label: 'Flight', emoji: '✈️' },
  { key: 'event', label: 'Event', emoji: '🎟️' },
  { key: 'other', label: 'Other', emoji: '🎫' },
];

export function ticketEmoji(kind: TicketKind): string {
  return TICKET_KINDS.find(k => k.key === kind)?.emoji ?? '🎫';
}

export const DOC_KINDS: { key: DocMeta['kind']; label: string; emoji: string; expires: boolean }[] = [
  { key: 'certificate', label: 'Certificate or marksheet', emoji: '🎓', expires: false },
  { key: 'id', label: 'ID (Aadhaar, PAN, voter ID)', emoji: '🪪', expires: false },
  { key: 'passport', label: 'Passport or visa', emoji: '🛂', expires: true },
  { key: 'licence', label: 'Driving licence', emoji: '🚗', expires: true },
  { key: 'vehicle', label: 'Vehicle papers (RC, PUC)', emoji: '🛵', expires: true },
  { key: 'insurance', label: 'Insurance policy', emoji: '🛡️', expires: true },
  { key: 'warranty', label: 'Bill or warranty', emoji: '🧾', expires: true },
  { key: 'medical', label: 'Medical record', emoji: '🩺', expires: false },
  { key: 'property', label: 'Property or rent papers', emoji: '🏠', expires: false },
  { key: 'other', label: 'Other document', emoji: '📄', expires: false },
];

export function docKind(kind: DocMeta['kind']) {
  return DOC_KINDS.find(k => k.key === kind) ?? DOC_KINDS[DOC_KINDS.length - 1];
}

/** When a ticket counts as over: its end, or 3 hours after it starts. */
export function ticketEnd(t: TicketMeta): number {
  return t.endsAt && t.endsAt > t.startsAt ? t.endsAt : t.startsAt + 3 * HOUR;
}

export function clock(ms: number): string {
  const d = new Date(ms);
  const h = d.getHours();
  const m = d.getMinutes();
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export type TicketPhase = 'later' | 'soon' | 'today' | 'now' | 'past';

export interface TicketStatus {
  phase: TicketPhase;
  /** The big countdown: "2 h 15 min", "3 days", "Now". */
  big: string;
  /** The line under it: "Today · 7:30 PM", "Fri 19 Dec · 7:30 PM". */
  when: string;
  /** 0–1 through the last 24 hours before it starts (for the progress ring). */
  progress: number;
}

export function ticketStatus(t: TicketMeta, now: number): TicketStatus {
  const left = t.startsAt - now;
  const days = daysUntil(t.startsAt, now);
  const day = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : formatDay(t.startsAt, now);
  const when = `${day} · ${clock(t.startsAt)}`;
  const progress = left >= DAY ? 0 : left <= 0 ? 1 : 1 - left / DAY;
  if (now >= ticketEnd(t)) return { phase: 'past', big: 'Done', when, progress: 1 };
  if (left <= 0) return { phase: 'now', big: 'Now', when: `Started ${clock(t.startsAt)}`, progress: 1 };
  if (left < HOUR) return { phase: 'soon', big: `${Math.max(1, Math.ceil(left / MIN))} min`, when, progress };
  if (left < 12 * HOUR) {
    const h = Math.floor(left / HOUR);
    const m = Math.floor((left % HOUR) / MIN);
    return { phase: 'soon', big: m ? `${h} h ${m} min` : `${h} h`, when, progress };
  }
  if (days <= 1) return { phase: 'today', big: `${Math.round(left / HOUR)} h`, when, progress };
  return { phase: 'later', big: `${days} days`, when, progress };
}

/** Upcoming tickets soonest first; past ones newest first. */
export function splitTickets(items: readonly Item[], now: number): { upcoming: Item[]; past: Item[] } {
  const tickets = items.filter(i => i.meta.ticket && !i.trashedAt);
  const upcoming = tickets.filter(i => now < ticketEnd(i.meta.ticket!)).sort((a, b) => a.meta.ticket!.startsAt - b.meta.ticket!.startsAt);
  const past = tickets.filter(i => now >= ticketEnd(i.meta.ticket!)).sort((a, b) => b.meta.ticket!.startsAt - a.meta.ticket!.startsAt);
  return { upcoming, past };
}

/** A reminder 3 hours before (or the evening before for an early start), never in the past. */
export function ticketReminderAt(t: TicketMeta, now: number): number | undefined {
  const start = new Date(t.startsAt);
  const early = start.getHours() < 9;
  const at = early
    ? new Date(start.getFullYear(), start.getMonth(), start.getDate() - 1, 20, 0, 0, 0).getTime()
    : t.startsAt - 3 * HOUR;
  return at > now ? at : undefined;
}

// ── Documents ──

export interface ExpiryStatus {
  text: string;
  tone: 'danger' | 'warning' | 'normal';
  days: number;
}

export function expiryStatus(doc: DocMeta, now: number): ExpiryStatus | null {
  if (!doc.expiresAt) return null;
  const days = daysUntil(doc.expiresAt, now);
  if (days < 0) return { text: `Expired ${formatDay(doc.expiresAt, now)}`, tone: 'danger', days };
  if (days === 0) return { text: 'Expires today', tone: 'danger', days };
  if (days <= 30) return { text: `Expires in ${days} ${days === 1 ? 'day' : 'days'}`, tone: 'warning', days };
  if (days <= 120) return { text: `Expires in ${Math.round(days / 30)} months`, tone: 'normal', days };
  return { text: `Valid till ${formatDay(doc.expiresAt, now)}`, tone: 'normal', days };
}

/** 30 days before it runs out, at 9 am (or 7 days before when that has passed). */
export function docReminderAt(doc: DocMeta, now: number): number | undefined {
  if (!doc.expiresAt) return undefined;
  for (const before of [30, 7, 1]) {
    const d = new Date(doc.expiresAt);
    const at = new Date(d.getFullYear(), d.getMonth(), d.getDate() - before, 9, 0, 0, 0).getTime();
    if (at > now) return at;
  }
  return undefined;
}

/** Documents running out within 60 days (or already run out), soonest first. */
export function expiringDocs(items: readonly Item[], now: number, withinDays = 60): Item[] {
  return items
    .filter(i => !i.trashedAt && i.meta.doc?.expiresAt && daysUntil(i.meta.doc.expiresAt, now) <= withinDays)
    .sort((a, b) => a.meta.doc!.expiresAt! - b.meta.doc!.expiresAt!);
}

// ── Reading a ticket screenshot ──

export interface TicketGuess {
  kind: TicketKind;
  title?: string;
  startsAt?: number;
  from?: string;
  to?: string;
  place?: string;
  seats?: string;
  bookingRef?: string;
}

/** "7:30 PM", "19:30", "07.30 hrs" → minutes after midnight. */
export function timeIn(text: string): number | undefined {
  const m = /\b(\d{1,2})[:.](\d{2})\s*(am|pm|a\.m\.|p\.m\.)?/i.exec(text);
  if (!m) return undefined;
  let h = +m[1];
  const min = +m[2];
  if (h > 23 || min > 59) return undefined;
  const ap = m[3]?.toLowerCase().replace(/\./g, '');
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  return h * 60 + min;
}

function after(text: string, label: RegExp): string | undefined {
  const m = new RegExp(label.source + String.raw`\s*[:\-–]?\s*([^\n]{1,40})`, 'i').exec(text);
  // "Coach: S4 Berth: 32": stop where the next label starts.
  return m?.[m.length - 1]?.split(/\s+(?=(?:berth|seats?|coach|screen|audi|gate|platform|pnr|booking|class|quota|row)\b)/i)[0]?.trim();
}

export function recognizeTicket(text: string, now: number): TicketGuess | null {
  const t = text.replace(/\r/g, '');
  const kind: TicketKind | null = /bookmyshow|district|\bscreen\b|\baudi\b|show ?time|\bpvr\b|\binox\b|cinepolis/i.test(t)
    ? 'movie'
    : /irctc|train (no|number|name)|\bpnr\b.*\b(sl|3a|2a|1a|cc|2s|ec)\b|coach|berth|boarding station/i.test(t)
      ? 'train'
      : /boarding pass|flight|\bgate\b.*\bseat\b|indigo|air india|akasa|vistara|spicejet/i.test(t)
        ? 'flight'
        : /redbus|abhibus|ksrtc|bus (no|operator|type)|boarding point|dropping point/i.test(t)
          ? 'bus'
          : /\bticket\b.*\b(entry|venue|gates? open|event)\b|insider|ticketmaster|book ?my ?show/i.test(t)
            ? 'event'
            : null;
  if (!kind) return null;
  const lines = t.split('\n').map(l => l.trim()).filter(Boolean);
  // Date and time: look near "date", "departure", "show"; fall back to the first date in the text.
  const dateLine = lines.find(l => /date|depart|show|journey|boarding|on\b/i.test(l) && parseDate(l, now)) ?? lines.find(l => parseDate(l, now));
  const day = dateLine ? parseDate(dateLine, now) : undefined;
  const timeLine = lines.find(l => /depart|show|time|boarding|starts|gates/i.test(l) && timeIn(l) !== undefined) ?? lines.find(l => timeIn(l) !== undefined);
  const minutes = timeLine ? timeIn(timeLine) : undefined;
  let startsAt: number | undefined;
  if (day) {
    const d = new Date(day);
    startsAt = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime() + (minutes ?? 12 * 60) * MIN;
  }
  const bookingRef = after(t, /\b(pnr(?: no\.?)?|booking id|booking ref(?:erence)?|ticket (?:no|number)|confirmation (?:no|code))/i)?.split(/\s/)[0];
  const seats = after(t, /\b(seats?|seat no|berth|seat\/berth)/i);
  const place = after(t, /\b(screen|audi|coach|gate|platform)/i);
  const fromTo = /\bfrom\s*[:\-]?\s*([A-Za-z .()]{2,30}?)\s+(?:to)\s*[:\-]?\s*([A-Za-z .()]{2,30})/i.exec(t);
  const title =
    kind === 'movie'
      ? lines.find(l => /^[A-Za-z0-9][A-Za-z0-9 :'&!-]{2,40}$/.test(l) && !/bookmyshow|ticket|screen|seat|date|time|booking|district|pvr|inox|cinepolis/i.test(l))
      : undefined;
  return {
    kind,
    title,
    startsAt,
    from: fromTo?.[1]?.trim(),
    to: fromTo?.[2]?.trim(),
    place: place?.split(/[,;]/)[0],
    seats: seats?.split(/[;]/)[0],
    bookingRef,
  };
}
