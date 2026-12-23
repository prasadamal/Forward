import type { Item, Source } from '../types';
import { classify } from '../organizer/classify';
import type { PlaceDef } from '../organizer/places';
import type { TopicDef } from '../organizer/topics';
import { normalizePhrase, normalizeText, phraseVariants } from '../organizer/text';
import { placeKey, topicKey } from '../organizer/autoFile';
import { FolderTree, getPath } from '../folders/tree';
import { parseUrl, urlPathWords } from '../ingest/urls';

/**
 * "Ask your vault": understands everyday search sentences, fully offline.
 *
 *   "cafés in Bangalore I saved last month"
 *     → place Bangalore · topic Food · saved last month · keyword "cafe"
 *   "that trek video from instagram"
 *     → topic Places to Visit · videos · from Instagram · keyword "trek"
 *
 * No AI model: it reuses the on-device classifier (places, landmarks, topics)
 * plus small word lists for dates, apps and kinds of item. Pure functions,
 * heavily unit-tested.
 */

export type ChipKind = 'place' | 'topic' | 'date' | 'source' | 'type';

export interface QueryChip {
  kind: ChipKind;
  icon: string;
  label: string;
}

export interface DateRange {
  /** Inclusive, ms. */
  from: number;
  /** Exclusive, ms. */
  to: number;
  label: string;
}

export type KindFilter = 'video' | 'link' | 'image' | 'pdf' | 'note' | 'file';

export interface PlaceFilter {
  name: string;
  emoji: string;
  /** Normalised phrases an item must mention (or be filed under). */
  terms: string[];
  /** The query named a landmark/area ("Hampta Pass"), not the place itself. */
  area?: string;
}

export interface TopicFilter {
  name: string;
  emoji: string;
  /** Normalised keyword phrases (with plurals) that indicate the topic. */
  terms: string[];
}

export interface ParsedQuery {
  raw: string;
  place?: PlaceFilter;
  topic?: TopicFilter;
  date?: DateRange;
  source?: Source;
  kind?: KindFilter;
  /** Leftover words, lightly stemmed ("cafés" → "cafe"). */
  keywords: string[];
}

const DAY = 24 * 60 * 60 * 1000;

// ── Word lists ─────────────────────────────────────────────────────────────

const STOPWORDS = new Set([
  'i', 'im', 'me', 'my', 'mine', 'we', 'us', 'our', 'you', 'your', 'he', 'she', 'they', 'them', 'it', 'its',
  'that', 'this', 'these', 'those', 'the', 'a', 'an', 'and', 'or', 'but', 'of', 'to', 'for', 'from', 'on', 'in',
  'at', 'by', 'with', 'about', 'into', 'near', 'around', 'via', 'some', 'any', 'all', 'every', 'there', 'here',
  'saved', 'save', 'saving', 'shared', 'share', 'forwarded', 'forward', 'sent', 'posted', 'found', 'seen', 'saw',
  'watched', 'liked', 'bookmarked', 'kept', 'added', 'find', 'show', 'get', 'give', 'list', 'search', 'look',
  'looking', 'want', 'need', 'remember', 'what', 'which', 'where', 'when', 'who', 'how', 'was', 'were', 'is',
  'are', 'be', 'been', 'did', 'do', 'does', 'had', 'have', 'has', 'can', 'could', 'would', 'should', 'will',
  'please', 'one', 'ones', 'thing', 'things', 'stuff', 'item', 'items', 'post', 'posts', 'place', 'places',
  'spot', 'spots', 'good', 'best', 'nice', 'cool', 'great', 'awesome', 'top', 'again', 'back', 'earlier',
  'before', 'ago', 'just', 'also', 'like', 'something', 'anything', 'other', 'got', 'friend', 'somebody',
  'someone', 'app', 'may', 'might', 'see', 'seen', 'watch', 'read', 'check', 'try', 'tried', 'visited',
]);

const SOURCE_WORDS: Record<string, Source> = {
  youtube: 'youtube',
  yt: 'youtube',
  instagram: 'instagram',
  insta: 'instagram',
  ig: 'instagram',
  twitter: 'x',
  tweet: 'x',
  tweets: 'x',
  reddit: 'reddit',
  facebook: 'facebook',
  fb: 'facebook',
  linkedin: 'linkedin',
  threads: 'threads',
  pinterest: 'pinterest',
  spotify: 'spotify',
  whatsapp: 'whatsapp',
  telegram: 'telegram',
  maps: 'maps',
};

/** Words that only mean "the app X" right after "from", "on", "in" or "via". */
const SOURCE_AFTER_PREPOSITION: Record<string, Source> = { x: 'x', wa: 'whatsapp' };
const SOURCE_PREPOSITIONS = new Set(['from', 'on', 'in', 'via']);

export const SOURCE_NAMES: Record<Source, string> = {
  youtube: 'YouTube',
  instagram: 'Instagram',
  x: 'X',
  reddit: 'Reddit',
  facebook: 'Facebook',
  linkedin: 'LinkedIn',
  threads: 'Threads',
  pinterest: 'Pinterest',
  spotify: 'Spotify',
  maps: 'Maps',
  whatsapp: 'WhatsApp',
  telegram: 'Telegram',
  web: 'the web',
  shared: 'another app',
  manual: 'Adukku',
};

const KIND_WORDS: Record<string, KindFilter> = {
  video: 'video', videos: 'video', reel: 'video', reels: 'video', clip: 'video', clips: 'video',
  shorts: 'video', vlog: 'video', vlogs: 'video',
  link: 'link', links: 'link', article: 'link', articles: 'link', website: 'link', websites: 'link',
  photo: 'image', photos: 'image', image: 'image', images: 'image', picture: 'image', pictures: 'image',
  pic: 'image', pics: 'image', screenshot: 'image', screenshots: 'image',
  pdf: 'pdf', pdfs: 'pdf',
  note: 'note', notes: 'note',
  file: 'file', files: 'file', document: 'file', documents: 'file', doc: 'file', docs: 'file',
};

export const KIND_LABELS: Record<KindFilter, { icon: string; label: string }> = {
  video: { icon: '🎬', label: 'Videos' },
  link: { icon: '🔗', label: 'Links' },
  image: { icon: '🖼️', label: 'Photos' },
  pdf: { icon: '📄', label: 'PDFs' },
  note: { icon: '📝', label: 'Notes' },
  file: { icon: '📎', label: 'Files' },
};

const MONTHS: Record<string, number> = {
  january: 0, jan: 0, february: 1, feb: 1, march: 2, mar: 2, april: 3, apr: 3, may: 4, june: 5, jun: 5,
  july: 6, jul: 6, august: 7, aug: 7, september: 8, sep: 8, sept: 8, october: 9, oct: 9, november: 10,
  nov: 10, december: 11, dec: 11,
};
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November',
  'December',
];
/** Month words that are also ordinary words, only read as months next to "in"/"since" or a year. */
const AMBIGUOUS_MONTHS = new Set(['may', 'mar', 'jan', 'dec', 'sep', 'jun', 'jul', 'aug', 'oct', 'nov', 'feb', 'apr']);

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  a: 1, couple: 2, few: 3,
};

// ── Dates ──────────────────────────────────────────────────────────────────

function startOfDay(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Monday 00:00 of the week containing `ms`. */
function startOfWeek(ms: number): number {
  const d = new Date(startOfDay(ms));
  const back = (d.getDay() + 6) % 7;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime();
}

function monthRange(year: number, month: number): { from: number; to: number } {
  return { from: new Date(year, month, 1).getTime(), to: new Date(year, month + 1, 1).getTime() };
}

function yearRange(year: number): { from: number; to: number } {
  return { from: new Date(year, 0, 1).getTime(), to: new Date(year + 1, 0, 1).getTime() };
}

function isYear(token: string | undefined): boolean {
  return !!token && /^(19|20)\d\d$/.test(token);
}

function numberOf(token: string | undefined): number | undefined {
  if (!token) return undefined;
  if (/^\d{1,3}$/.test(token)) return Number(token);
  return NUMBER_WORDS[token];
}

interface DateMatch {
  range: DateRange;
  /** Token indexes used up by the date. */
  used: number[];
}

/**
 * Finds the first date phrase in the tokens. Ranges are local calendar time:
 * "last month" on 7 Dec is 1–30 Nov, "this week" starts on Monday.
 */
export function findDate(tokens: string[], now: number): DateMatch | undefined {
  const today = startOfDay(now);
  const end = now + 1;
  const d = new Date(now);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const next = tokens[i + 1];
    const prev = tokens[i - 1];
    const make = (from: number, to: number, label: string, used: number[]): DateMatch => ({
      range: { from, to, label },
      used,
    });

    if (t === 'today') return make(today, end, 'Today', [i]);
    if (t === 'yesterday') return make(today - DAY, today, 'Yesterday', [i]);
    if (t === 'tonight') return make(today, end, 'Today', [i]);
    if (t === 'recently' || t === 'recent' || t === 'lately') return make(today - 30 * DAY, end, 'Last 30 days', [i]);

    if ((t === 'this' || t === 'last' || t === 'past' || t === 'previous') && next) {
      const rolling = t === 'past';
      if (next === 'week' || next === 'weekend') {
        if (t === 'this') return make(startOfWeek(now), end, 'This week', [i, i + 1]);
        if (rolling) return make(today - 7 * DAY, end, 'Past week', [i, i + 1]);
        const thisWeek = startOfWeek(now);
        return make(thisWeek - 7 * DAY, thisWeek, 'Last week', [i, i + 1]);
      }
      if (next === 'month') {
        if (t === 'this') return make(monthRange(d.getFullYear(), d.getMonth()).from, end, 'This month', [i, i + 1]);
        if (rolling) return make(today - 30 * DAY, end, 'Past month', [i, i + 1]);
        const r = monthRange(d.getFullYear(), d.getMonth() - 1);
        return make(r.from, r.to, 'Last month', [i, i + 1]);
      }
      if (next === 'year') {
        if (t === 'this') return make(yearRange(d.getFullYear()).from, end, 'This year', [i, i + 1]);
        if (rolling) return make(today - 365 * DAY, end, 'Past year', [i, i + 1]);
        const r = yearRange(d.getFullYear() - 1);
        return make(r.from, r.to, 'Last year', [i, i + 1]);
      }
      // "last 3 days", "past two weeks"
      const n = numberOf(next);
      const unit = tokens[i + 2];
      if (t !== 'this' && n && n > 0 && unit) {
        const days = /^days?$/.test(unit) ? 1 : /^weeks?$/.test(unit) ? 7 : /^months?$/.test(unit) ? 30 : 0;
        if (days) {
          const label = `Last ${n} ${unit.replace(/s$/, '')}${n === 1 ? '' : 's'}`;
          return make(today - (n * days - 1) * DAY, end, label, [i, i + 1, i + 2]);
        }
      }
    }

    // "3 days ago", "two weeks ago": that day or week.
    const n = numberOf(t);
    if (n && next && tokens[i + 2] === 'ago') {
      if (/^days?$/.test(next)) {
        return make(today - n * DAY, today - (n - 1) * DAY, `${n} day${n === 1 ? '' : 's'} ago`, [i, i + 1, i + 2]);
      }
      if (/^weeks?$/.test(next)) {
        const w = startOfWeek(now) - n * 7 * DAY;
        return make(w, w + 7 * DAY, `${n} week${n === 1 ? '' : 's'} ago`, [i, i + 1, i + 2]);
      }
    }

    // "in October", "October 2025", "since March" is treated as "in March" (simple and predictable).
    const month = MONTHS[t];
    if (month !== undefined) {
      const hasYear = isYear(next);
      const anchored = prev === 'in' || prev === 'since' || prev === 'during' || prev === 'from' || prev === 'of';
      if (AMBIGUOUS_MONTHS.has(t) && !hasYear && !anchored) continue;
      let year = hasYear ? Number(next) : d.getFullYear();
      if (!hasYear && month > d.getMonth()) year -= 1;
      const r = monthRange(year, month);
      const label = hasYear || year !== d.getFullYear() ? `${MONTH_NAMES[month]} ${year}` : MONTH_NAMES[month];
      return make(r.from, Math.min(r.to, end), label, hasYear ? [i, i + 1] : [i]);
    }

    if (isYear(t)) {
      const year = Number(t);
      if (year > d.getFullYear()) continue;
      const r = yearRange(year);
      return make(r.from, Math.min(r.to, end), String(year), [i]);
    }
  }
  return undefined;
}

// ── Keywords ───────────────────────────────────────────────────────────────

/** Light English stemming so "cafés" finds "cafe" and "treks" finds "trek". */
export function stem(word: string): string {
  if (word.length <= 3 || /\d/.test(word)) return word;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (/(ches|shes|sses|xes|zes)$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss') && !word.endsWith('us') && !word.endsWith('is')) {
    return word.slice(0, -1);
  }
  return word;
}

function titleCase(phrase: string): string {
  return phrase.replace(/\b\w/g, ch => ch.toUpperCase());
}

function placeTerms(p: PlaceDef): string[] {
  return [...new Set([p.name, ...(p.aliases ?? []), ...(p.areas ?? [])].map(normalizePhrase))].filter(Boolean);
}

const topicTermsCache = new Map<string, string[]>();
function topicTerms(t: TopicDef): string[] {
  let terms = topicTermsCache.get(t.name);
  if (!terms) {
    const set = new Set<string>([normalizePhrase(t.name)]);
    for (const kw of t.strong) for (const v of phraseVariants(normalizePhrase(kw))) set.add(v);
    terms = [...set].filter(Boolean);
    topicTermsCache.set(t.name, terms);
  }
  return terms;
}

// ── Parsing ────────────────────────────────────────────────────────────────

export function parseQuery(raw: string, now: number): ParsedQuery {
  const tokens = normalizeText(raw).trim().split(' ').filter(Boolean);
  const used = new Set<number>();
  const out: ParsedQuery = { raw, keywords: [] };

  const date = findDate(tokens, now);
  if (date) {
    out.date = date.range;
    date.used.forEach(i => used.add(i));
  }

  for (let i = 0; i < tokens.length; i++) {
    if (used.has(i)) continue;
    const t = tokens[i];
    if (!out.source) {
      if (t === 'google' && tokens[i + 1] === 'maps') {
        out.source = 'maps';
        used.add(i).add(i + 1);
        continue;
      }
      const s = SOURCE_WORDS[t] ?? (SOURCE_PREPOSITIONS.has(tokens[i - 1]) ? SOURCE_AFTER_PREPOSITION[t] : undefined);
      if (s) {
        out.source = s;
        used.add(i);
        continue;
      }
    }
    if (!out.kind && KIND_WORDS[t]) {
      out.kind = KIND_WORDS[t];
      used.add(i);
    }
  }

  // Places and topics: the classifier reads what's left, as if it were a title.
  const rest = tokens.map((t, i) => (used.has(i) ? '' : t));
  const restText = rest.filter(Boolean).join(' ');
  if (restText) {
    const c = classify({ title: restText });
    if (c.place) {
      const p = c.place.place;
      const names = new Set([p.name, ...(p.aliases ?? [])].map(normalizePhrase));
      const areaPhrases = c.place.matched.filter(m => !names.has(m));
      const namedDirectly = c.place.matched.some(m => names.has(m));
      out.place = {
        name: p.name,
        emoji: p.emoji,
        terms: namedDirectly ? placeTerms(p) : areaPhrases,
        area: namedDirectly ? undefined : titleCase(areaPhrases[0] ?? p.name),
      };
      // The place words are now understood; they are not keywords.
      for (const phrase of c.place.matched) markPhrase(rest, phrase.split(' '));
    }
    if (c.topic) out.topic = { name: c.topic.topic.name, emoji: c.topic.topic.emoji, terms: topicTerms(c.topic.topic) };
  }

  const keywords: string[] = [];
  for (const t of rest) {
    if (!t || t.length < 2 || STOPWORDS.has(t) || /^\d+$/.test(t)) continue;
    const k = stem(t);
    if (!STOPWORDS.has(k) && !keywords.includes(k)) keywords.push(k);
  }
  // A topic named by its own name ("food", "memes") is fully understood.
  if (out.topic) {
    const own = stem(normalizePhrase(out.topic.name));
    out.keywords = keywords.filter(k => k !== own);
  } else {
    out.keywords = keywords;
  }
  return out;
}

function markPhrase(tokens: string[], words: string[]): void {
  for (let i = 0; i + words.length <= tokens.length; i++) {
    if (words.every((w, k) => tokens[i + k] === w)) {
      for (let k = 0; k < words.length; k++) tokens[i + k] = '';
    }
  }
}

/** True when the query was understood beyond plain words. */
export function isStructured(q: ParsedQuery): boolean {
  return !!(q.place || q.topic || q.date || q.source || q.kind);
}

export function chipsOf(q: ParsedQuery): QueryChip[] {
  const chips: QueryChip[] = [];
  if (q.place) {
    chips.push({ kind: 'place', icon: '📍', label: q.place.area ? `${q.place.area} (${q.place.name})` : q.place.name });
  }
  if (q.topic) chips.push({ kind: 'topic', icon: q.topic.emoji, label: q.topic.name });
  if (q.kind) chips.push({ kind: 'type', icon: KIND_LABELS[q.kind].icon, label: KIND_LABELS[q.kind].label });
  if (q.source) chips.push({ kind: 'source', icon: '📲', label: `From ${SOURCE_NAMES[q.source]}` });
  if (q.date) chips.push({ kind: 'date', icon: '🗓️', label: q.date.label });
  return chips;
}

/** The same query with one understood part removed (the user tapped its chip). */
export function withoutChip(q: ParsedQuery, kind: ChipKind): ParsedQuery {
  const next = { ...q };
  if (kind === 'place') delete next.place;
  if (kind === 'topic') delete next.topic;
  if (kind === 'date') delete next.date;
  if (kind === 'source') delete next.source;
  if (kind === 'type') delete next.kind;
  return next;
}

// ── Matching and ranking ───────────────────────────────────────────────────

/** Links that play as video: YouTube, Instagram reels, TikTok, Vimeo, Facebook watch. */
export function isVideoLink(url: string | undefined): boolean {
  if (!url) return false;
  const p = parseUrl(url);
  if (!p) return false;
  const host = p.host.replace(/^(www|m)\./, '');
  if (host === 'youtu.be' || host.endsWith('youtube.com')) return true;
  if (host.endsWith('instagram.com')) return /^\/(reels?|tv)\//.test(p.path);
  if (host.endsWith('tiktok.com') || host.endsWith('vimeo.com') || host === 'fb.watch') return true;
  if (host.endsWith('facebook.com')) return /^\/(watch|reel)/.test(p.path);
  return false;
}

function matchesKind(item: Item, kind: KindFilter): boolean {
  switch (kind) {
    case 'video':
      return item.type === 'video' || (item.type === 'link' && isVideoLink(item.meta.link?.finalUrl ?? item.url));
    case 'image':
      return item.type === 'image';
    case 'pdf':
      return (
        (item.type === 'file' && /pdf/i.test(item.meta.media?.mime ?? '')) ||
        /\.pdf$/i.test(item.meta.media?.fileName ?? '') ||
        /\.pdf(\?|#|$)/i.test(item.url ?? '')
      );
    default:
      return item.type === kind;
  }
}

interface ItemFacts {
  title: string;
  /** Tags and folder names. */
  labels: string;
  /** Everything searchable (never secrets; no body text for hidden items). */
  all: string;
  smartKeys: Set<string>;
}

/** Items and folder trees are never changed in place, so what was worked out for one stays right. */
const known = new WeakMap<FolderTree, WeakMap<Item, ItemFacts>>();

function factsOf(item: Item, tree: FolderTree): ItemFacts {
  let inTree = known.get(tree);
  if (!inTree) {
    inTree = new WeakMap();
    known.set(tree, inTree);
  }
  let facts = inTree.get(item);
  if (!facts) {
    facts = workOutFacts(item, tree);
    inTree.set(item, facts);
  }
  return facts;
}

function workOutFacts(item: Item, tree: FolderTree): ItemFacts {
  const smartKeys = new Set<string>();
  const folderNames: string[] = [];
  for (const id of item.folderIds) {
    for (const f of getPath(tree, id)) {
      if (f.smartKey) smartKeys.add(f.smartKey);
      folderNames.push(f.name);
    }
  }
  const link = item.meta.link;
  const title = normalizeText(item.title);
  const labels = normalizeText([...item.tags, ...folderNames].join(' '));
  const all = normalizeText(
    [
      item.title,
      item.sensitive ? '' : item.text,
      item.url,
      urlPathWords(item.url).join(' '),
      item.tags.join(' '),
      folderNames.join(' '),
      link?.author,
      link?.siteName,
      item.sensitive ? '' : link?.description,
      item.meta.media?.fileName,
      item.meta.card ? `${item.meta.card.issuer} ${item.meta.card.brand}` : '',
      item.meta.login ? item.meta.login.website : '',
    ]
      .filter(Boolean)
      .join(' '),
  );
  return { title, labels, all, smartKeys };
}

const has = (hay: string, phrase: string) => hay.includes(` ${phrase} `);
const hasPrefix = (hay: string, word: string) => hay.includes(` ${word}`);

export interface ScoreContext {
  tree: FolderTree;
  now: number;
}

/** How well an item answers the query, or null when it doesn't match at all. */
export function scoreItem(item: Item, q: ParsedQuery, ctx: ScoreContext): number | null {
  if (item.trashedAt) return null;
  if (q.date && (item.createdAt < q.date.from || item.createdAt >= q.date.to)) return null;
  if (q.source && item.source !== q.source) return null;
  if (q.kind && !matchesKind(item, q.kind)) return null;

  const facts = factsOf(item, ctx.tree);
  let score = 0;

  if (q.place) {
    const filed = !q.place.area && facts.smartKeys.has(placeKey(q.place.name));
    const mentioned = q.place.terms.some(t => has(facts.all, t));
    if (!filed && !mentioned) return null;
    score += filed ? 3 : 2;
  }

  let topicHit = false;
  if (q.topic) {
    const filed = facts.smartKeys.has(topicKey(q.topic.name)) || has(facts.labels, normalizePhrase(q.topic.name));
    topicHit = filed || q.topic.terms.some(t => has(facts.all, t));
    if (topicHit) score += filed ? 3 : 2;
  }

  let keywordHits = 0;
  for (const k of q.keywords) {
    if (hasPrefix(facts.title, k)) score += 3;
    else if (hasPrefix(facts.labels, k)) score += 2;
    else if (hasPrefix(facts.all, k)) score += 1;
    else continue;
    keywordHits++;
  }
  if (q.keywords.length > 1 && keywordHits === q.keywords.length) score += 2;

  // With a topic or keywords, the item must be about at least one of them.
  // Plain keyword searches (nothing understood) need every word, like before.
  if (q.topic || q.keywords.length) {
    if (!isStructured(q) && keywordHits < q.keywords.length) return null;
    if (!topicHit && keywordHits === 0) return null;
  }

  const ageDays = Math.max(0, (ctx.now - item.createdAt) / DAY);
  score += Math.exp(-ageDays / 60);
  if (item.pinned) score += 0.5;
  return Math.round(score * 1000) / 1000;
}

/** Items matching the query, best first (newest first on ties). */
export function searchVault(items: readonly Item[], q: ParsedQuery, ctx: ScoreContext, limit = 300): Item[] {
  if (!isStructured(q) && !q.keywords.length) return [];
  const scored: { item: Item; score: number }[] = [];
  for (const item of items) {
    const score = scoreItem(item, q, ctx);
    if (score !== null) scored.push({ item, score });
  }
  scored.sort((a, b) => b.score - a.score || b.item.createdAt - a.item.createdAt);
  return scored.slice(0, limit).map(s => s.item);
}
