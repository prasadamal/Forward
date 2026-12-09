import { extractUrls, normalizeUrl, parseUrl } from '../ingest/urls';
import { csvObjects, parseCsv } from './csv';
import { ImportRecord, ImportedLogin } from './types';

/**
 * Readers for the "download your data" files other apps give you. Every one of
 * them is forgiving: apps change these formats without notice, so a reader
 * looks for links, names and dates wherever they are instead of trusting one
 * exact layout.
 */

// ── Small helpers ───────────────────────────────────────────────────────

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

const stripTags = (s: string) => decodeEntities(s.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();

/** Seconds, milliseconds, microseconds or a date string → ms. */
export function toMs(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
    if (v > 1e14) return Math.round(v / 1000); // microseconds (Google Keep)
    if (v > 1e11) return Math.round(v); // ms
    if (v > 1e8) return Math.round(v * 1000); // seconds
    return undefined;
  }
  if (typeof v === 'string' && v.trim()) {
    const s = v.trim();
    if (/^\d{9,16}$/.test(s)) return toMs(Number(s));
    const t = Date.parse(/^\d{4}-\d{2}-\d{2} \d/.test(s) ? s.replace(' ', 'T') : s);
    return Number.isFinite(t) && t > 0 ? t : undefined;
  }
  return undefined;
}

const isUrl = (s: unknown): s is string => typeof s === 'string' && /^https?:\/\/[^\s]+$/i.test(s.trim());
/** Same test without narrowing, for strings already known to be strings. */
const isUrlText = (s: string): boolean => isUrl(s);

const baseName = (path: string) => (path.split('/').pop() ?? path).replace(/\.[a-z0-9]+$/i, '');

/** Drops duplicates (same link after clean-up), merging what each copy knew. */
export function dedupe(records: ImportRecord[]): ImportRecord[] {
  const byKey = new Map<string, ImportRecord>();
  const out: ImportRecord[] = [];
  for (const r of records) {
    if (!r.url) {
      out.push(r);
      continue;
    }
    const key = normalizeUrl(r.url);
    const prev = byKey.get(key);
    if (!prev) {
      const copy = { ...r };
      byKey.set(key, copy);
      out.push(copy);
      continue;
    }
    prev.title ??= r.title;
    prev.author ??= r.author;
    prev.collection ??= r.collection;
    prev.text ??= r.text;
    if (r.savedAt && (!prev.savedAt || r.savedAt < prev.savedAt)) prev.savedAt = r.savedAt;
  }
  return out;
}

// ── Generic JSON walker ─────────────────────────────────────────────────

export interface FoundLink {
  url: string;
  title?: string;
  savedAt?: number;
  /** Object keys from the root down to this link, e.g. ["Activity", "Favorite Videos", "FavoriteVideoList"]. */
  path: string[];
}

const TITLE_KEYS = new Set(['title', 'name', 'username', 'author', 'caption', 'value', 'text', 'source']);
const TIME_KEY = /^(timestamp|date|time|creation_?timestamp|created_?at|saved_?at|added_?time|added time|saved on|creation time|update time)$/i;

type Obj = Record<string, unknown>;

/** Meta's exports wrap values as string_map_data / string_list_data / label_values; flatten those. */
function flattenMeta(o: Obj): Obj {
  const r: Obj = { ...o };
  const smd = o.string_map_data;
  if (smd && typeof smd === 'object' && !Array.isArray(smd)) {
    delete r.string_map_data;
    for (const [k, v] of Object.entries(smd as Obj)) {
      if (!v || typeof v !== 'object') continue;
      const e = v as Obj;
      if (isUrl(e.href)) {
        r[k] = e.href;
        if (typeof e.value === 'string' && e.value) r[`${k}_name`] = e.value;
      } else if (typeof e.value === 'string') r[k] = e.value;
      if (e.timestamp !== undefined && r.timestamp === undefined) r.timestamp = e.timestamp;
    }
  }
  const sld = o.string_list_data;
  if (Array.isArray(sld)) {
    delete r.string_list_data;
    for (const e of sld as Obj[]) {
      if (!e || typeof e !== 'object') continue;
      if (isUrl(e.href) && r.href === undefined) r.href = e.href;
      if (typeof e.value === 'string' && r.value === undefined) r.value = e.value;
      if (e.timestamp !== undefined && r.timestamp === undefined) r.timestamp = e.timestamp;
    }
  }
  const lv = o.label_values;
  if (Array.isArray(lv)) {
    delete r.label_values;
    for (const e of lv as Obj[]) {
      if (!e || typeof e !== 'object' || typeof e.label !== 'string') continue;
      const v = isUrl(e.href) ? e.href : e.value;
      if (v !== undefined) r[e.label] = v;
      if (isUrl(e.href) && typeof e.value === 'string') r[`${e.label}_name`] = e.value;
    }
  }
  return r;
}

function ownTitle(o: Obj): string | undefined {
  for (const [k, v] of Object.entries(o)) {
    if (typeof v !== 'string' || !v.trim() || isUrlText(v)) continue;
    if (TITLE_KEYS.has(k.toLowerCase()) || /_name$/i.test(k) || /^(username|name|title|author)$/i.test(k)) return v.trim();
  }
  return undefined;
}

function ownTime(o: Obj): number | undefined {
  for (const [k, v] of Object.entries(o)) {
    if (!TIME_KEY.test(k)) continue;
    const t = toMs(v) ?? (v && typeof v === 'object' ? toMs((v as Obj).timestamp) : undefined);
    if (t) return t;
  }
  return undefined;
}

export function jsonLinks(root: unknown): FoundLink[] {
  const out: FoundLink[] = [];
  const visit = (node: unknown, path: string[], inherited: { title?: string; time?: number }, depth: number) => {
    if (depth > 40 || node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child, path, inherited, depth + 1);
      return;
    }
    const o = flattenMeta(node as Obj);
    const title = ownTitle(o);
    const time = ownTime(o);
    for (const v of Object.values(o)) {
      if (isUrl(v)) out.push({ url: v.trim(), title: title ?? inherited.title, savedAt: time ?? inherited.time, path });
    }
    const next = { title: title ?? inherited.title, time: time ?? inherited.time };
    for (const [k, v] of Object.entries(o)) {
      if (v && typeof v === 'object') visit(v, [...path, k], next, depth + 1);
    }
  };
  visit(root, [], {}, 0);
  return out;
}

const looksLikeMedia = (url: string) =>
  /\.(jpe?g|png|gif|webp|heic|mp4|mov|m4a|mp3)(\?|$)/i.test(url) || /(fbcdn|cdninstagram|tiktokcdn|pinimg)\./i.test(url);

// ── Instagram & Threads ─────────────────────────────────────────────────

export const isInstagramPost = (url: string) => /instagram\.com\/(?:[A-Za-z0-9_.]+\/)?(p|reels?|tv)\/[A-Za-z0-9_-]+/i.test(url);
export const isThreadsPost = (url: string) => /threads\.(net|com)\/@[^/]+\/post\//i.test(url);

/** saved_posts.json (or .html): every saved post and reel. */
export function parseInstagramSaved(text: string): ImportRecord[] {
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const links = jsonLinks(JSON.parse(trimmed)).filter(l => isInstagramPost(l.url) || isThreadsPost(l.url));
    return dedupe(
      links.map(l => ({
        kind: 'link',
        url: l.url,
        author: l.title?.replace(/^@/, ''),
        savedAt: l.savedAt,
      })),
    );
  }
  return dedupe(
    htmlLinks(text)
      .filter(l => isInstagramPost(l.url) || isThreadsPost(l.url))
      .map(l => ({ kind: 'link' as const, url: l.url })),
  );
}

/**
 * saved_collections.json: a flat list where a collection's name is followed by
 * the posts in it. Returns cleaned-up url → the post's link and collection name.
 */
export function parseInstagramCollections(text: string): Map<string, { url: string; collection: string }> {
  const map = new Map<string, { url: string; collection: string }>();
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return map;
  const root = JSON.parse(trimmed) as unknown;
  const list = Array.isArray(root)
    ? root
    : (Object.values(root as Obj).find(v => Array.isArray(v)) as unknown[] | undefined) ?? [];
  let current: string | undefined;
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const posts = jsonLinks(entry).filter(l => isInstagramPost(l.url) || isThreadsPost(l.url));
    if (posts.length) {
      if (current) posts.forEach(p => map.set(normalizeUrl(p.url), { url: p.url, collection: current! }));
      continue;
    }
    const flat = flattenMeta(entry as Obj);
    const name = flat.Name ?? flat.name ?? flat.title;
    if (typeof name === 'string' && name.trim() && name.trim().toLowerCase() !== 'collection') current = name.trim();
    else if (typeof flat.title === 'string' && flat.title === 'Collection' && typeof flat.Name === 'string') current = flat.Name;
  }
  return map;
}

// ── HTML ────────────────────────────────────────────────────────────────

export function htmlLinks(html: string): { url: string; title?: string }[] {
  const out: { url: string; title?: string }[] = [];
  const re = /<a\s[^>]*?href\s*=\s*("([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi;
  for (let m; (m = re.exec(html)); ) {
    const url = decodeEntities(m[2] ?? m[3] ?? '').trim();
    if (!isUrl(url)) continue;
    const label = stripTags(m[4]);
    out.push({ url, title: label && !isUrl(label) ? label : undefined });
  }
  return out;
}

const GENERIC_BOOKMARK_FOLDERS = new Set([
  'bookmarks bar',
  'bookmarks toolbar',
  'bookmarks menu',
  'other bookmarks',
  'mobile bookmarks',
  'bookmarks',
  'favorites',
  'favourites',
  'favorites bar',
  'reading list',
]);

/** Chrome / Safari / Firefox / Edge "Export bookmarks" (Netscape HTML). */
export function parseBookmarksHtml(html: string): ImportRecord[] {
  const out: ImportRecord[] = [];
  const stack: (string | null)[] = [];
  let pending: string | null = null;
  const re = /<(\/?)dl\b[^>]*>|<h3\b[^>]*>([\s\S]*?)<\/h3>|<a\s([^>]*)>([\s\S]*?)<\/a>/gi;
  for (let m; (m = re.exec(html)); ) {
    if (m[1] !== undefined) {
      if (m[1] === '/') stack.pop();
      else {
        stack.push(pending);
        pending = null;
      }
      continue;
    }
    if (m[2] !== undefined) {
      pending = stripTags(m[2]);
      continue;
    }
    const attrs = m[3] ?? '';
    const href = /href\s*=\s*"([^"]*)"/i.exec(attrs)?.[1];
    if (!href) continue;
    const url = decodeEntities(href).trim();
    if (!isUrl(url)) continue;
    const added = /add_date\s*=\s*"(\d+)"/i.exec(attrs)?.[1];
    const folder = [...stack].reverse().find(f => f && !GENERIC_BOOKMARK_FOLDERS.has(f.toLowerCase()));
    const title = stripTags(m[4] ?? '');
    out.push({ kind: 'link', url, title: title || undefined, savedAt: toMs(added), collection: folder ?? undefined });
  }
  return dedupe(out);
}

export const isBookmarksHtml = (text: string) => /<!DOCTYPE NETSCAPE-Bookmark-file/i.test(text.slice(0, 500));

// ── Google Takeout: YouTube, Maps, Keep ─────────────────────────────────

/** "Watch later-videos.csv" → "Watch later". */
export function playlistName(path: string): string {
  return baseName(path).replace(/-videos$/i, '').trim() || 'YouTube playlist';
}

/** A YouTube playlist CSV from Takeout (new and old layouts). */
export function parseYouTubePlaylistCsv(text: string, playlist: string): ImportRecord[] {
  const rows = parseCsv(text);
  const headerIndex = rows.findIndex(r => r.some(c => /^video id$/i.test(c.trim())));
  if (headerIndex < 0) return [];
  const header = rows[headerIndex].map(c => c.trim().toLowerCase());
  const idCol = header.indexOf('video id');
  const timeCol = header.findIndex(h => /time|timestamp|added/.test(h));
  const out: ImportRecord[] = [];
  for (const r of rows.slice(headerIndex + 1)) {
    const id = (r[idCol] ?? '').trim();
    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) continue;
    out.push({
      kind: 'link',
      url: `https://www.youtube.com/watch?v=${id}`,
      savedAt: timeCol >= 0 ? toMs(r[timeCol]) : undefined,
      collection: playlist,
    });
  }
  return dedupe(out);
}

/** Google Maps saved places: "Saved Places.json" (GeoJSON) or a list CSV from Takeout's Saved folder. */
export function parseMapsPlaces(text: string, path: string): ImportRecord[] {
  const list = baseName(path);
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) {
    const root = JSON.parse(trimmed) as { features?: Obj[] };
    const out: ImportRecord[] = [];
    for (const f of root.features ?? []) {
      const p = (f.properties ?? {}) as Obj;
      const loc = (p.Location ?? p.location ?? {}) as Obj;
      const coords = (f.geometry as Obj | undefined)?.coordinates as number[] | undefined;
      let url = [p['Google Maps URL'], p.google_maps_url, p.url].find(isUrl) as string | undefined;
      if (!url && coords && (coords[0] || coords[1])) url = `https://www.google.com/maps/search/?api=1&query=${coords[1]},${coords[0]}`;
      if (!url) continue;
      const name = [loc['Business Name'], p.Title, p.title, p.name, loc.name].find(v => typeof v === 'string' && v.trim()) as string | undefined;
      const address = [loc.Address, loc.address, p.address].find(v => typeof v === 'string' && v.trim()) as string | undefined;
      out.push({
        kind: 'link',
        url,
        title: name ?? address,
        text: name && address ? address : undefined,
        savedAt: toMs(p.date ?? p.Published ?? p.Updated),
        collection: /saved places/i.test(list) ? 'Saved places' : list,
      });
    }
    return dedupe(out);
  }
  const objects = csvObjects(parseCsv(text));
  return dedupe(
    objects
      .map(o => {
        const url = [o.url, o['google maps url'], o.link].find(isUrl);
        if (!url) return null;
        const note = [o.note, o.comment].filter(Boolean).join('\n');
        return { kind: 'link' as const, url, title: o.title || o.name || undefined, text: note || undefined, collection: list };
      })
      .filter((r): r is NonNullable<typeof r> => !!r),
  );
}

/** One Google Keep note (Takeout JSON). Trashed notes are skipped. */
export function parseKeepNote(text: string): ImportRecord[] {
  const n = JSON.parse(text) as Obj;
  if (n.isTrashed) return [];
  const list = Array.isArray(n.listContent)
    ? (n.listContent as Obj[]).map(i => `${i.isChecked ? '☑' : '☐'} ${String(i.text ?? '').trim()}`).join('\n')
    : '';
  const body = [typeof n.textContent === 'string' ? n.textContent.trim() : '', list].filter(Boolean).join('\n\n');
  const links = Array.isArray(n.annotations)
    ? (n.annotations as Obj[]).map(a => a.url).filter(isUrl)
    : [];
  const title = typeof n.title === 'string' ? n.title.trim() : '';
  if (!title && !body && !links.length) return [];
  const labels = Array.isArray(n.labels) ? (n.labels as Obj[]).map(l => String(l.name ?? '').trim()).filter(Boolean) : [];
  return [
    {
      kind: 'note',
      title: title || body.split('\n')[0].slice(0, 80) || 'Note from Keep',
      text: [body, ...links.filter(u => !body.includes(u))].filter(Boolean).join('\n\n'),
      savedAt: toMs(n.createdTimestampUsec ?? n.userEditedTimestampUsec),
      pinned: !!n.isPinned,
      collection: labels[0],
    },
  ];
}

export const isKeepNote = (text: string) => /"(textContent|listContent)"\s*:/.test(text) && /"userEditedTimestampUsec"/.test(text);

// ── Chats: WhatsApp, Telegram ───────────────────────────────────────────

const WA_LINE =
  /^‎?\[?(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4}),?\s+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*([AaPp]\.?\s?[Mm]\.?)?\]?\s*(?:-\s+)?([^:\n]{1,80}?):\s([\s\S]*)$/;
const WA_SKIP =
  /^(‎)?(<media omitted>|<attached:.*>|image omitted|video omitted|audio omitted|sticker omitted|gif omitted|document omitted|this message was deleted|you deleted this message|null|.+\(file attached\)|missed (voice|video) call)$/i;

export interface ChatMessage {
  sender: string;
  text: string;
  at?: number;
}

export function parseWhatsAppChat(text: string): ChatMessage[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const raw: { d: number; m: number; y: number; h: number; min: number; s: number; ampm?: string; sender: string; text: string }[] = [];
  for (const line of lines) {
    const m = WA_LINE.exec(line);
    if (m) {
      raw.push({
        d: +m[1],
        m: +m[2],
        y: +m[3],
        h: +m[4],
        min: +m[5],
        s: +(m[6] ?? 0),
        ampm: m[7],
        sender: m[8].replace(/^‎/, '').trim(),
        text: m[9],
      });
    } else if (raw.length) raw[raw.length - 1].text += `\n${line}`;
  }
  // Day-first unless a month-first date proves otherwise (India uses dd/mm).
  const monthFirst = raw.some(r => r.m > 12) && !raw.some(r => r.d > 12);
  return raw
    .map(r => {
      const day = monthFirst ? r.m : r.d;
      const month = monthFirst ? r.d : r.m;
      const year = r.y < 100 ? 2000 + r.y : r.y;
      let hour = r.h;
      if (r.ampm) {
        const pm = /p/i.test(r.ampm);
        if (pm && hour < 12) hour += 12;
        if (!pm && hour === 12) hour = 0;
      }
      const at = new Date(year, month - 1, day, hour, r.min, r.s).getTime();
      return { sender: r.sender, text: r.text.replace(/‎/g, '').trim(), at: Number.isFinite(at) ? at : undefined };
    })
    .filter(msg => msg.text && !WA_SKIP.test(msg.text));
}

export const looksLikeWhatsApp = (text: string) =>
  text
    .slice(0, 4000)
    .split(/\r?\n/)
    .filter(l => WA_LINE.test(l)).length >= 2;

/** Telegram Desktop "Export chat history" → result.json. */
export function parseTelegramExport(text: string): ChatMessage[] {
  const root = JSON.parse(text) as Obj;
  const messages = Array.isArray(root.messages) ? (root.messages as Obj[]) : [];
  return messages
    .filter(m => m.type === 'message')
    .map(m => {
      const parts = Array.isArray(m.text) ? (m.text as unknown[]) : [m.text];
      const textOut = parts
        .map(p => (typeof p === 'string' ? p : p && typeof p === 'object' ? ((p as Obj).href ? `${(p as Obj).text} ${(p as Obj).href}` : String((p as Obj).text ?? '')) : ''))
        .join('')
        .trim();
      return { sender: String(m.from ?? ''), text: textOut, at: toMs(m.date_unixtime ?? m.date) };
    })
    .filter(m => m.text);
}

export const isTelegramExport = (text: string) => /"messages"\s*:\s*\[/.test(text) && /"date_unixtime"|"from_id"/.test(text);

/** Messages → link records (one per link) and note records (messages without links). */
export function chatRecords(messages: ChatMessage[]): { links: ImportRecord[]; notes: ImportRecord[]; senders: number } {
  const links: ImportRecord[] = [];
  const notes: ImportRecord[] = [];
  for (const msg of messages) {
    const urls = extractUrls(msg.text);
    if (urls.length) {
      let rest = msg.text;
      urls.forEach(u => (rest = rest.split(u).join(' ')));
      rest = rest.replace(/\s+/g, ' ').trim();
      for (const url of urls) links.push({ kind: 'link', url, text: rest || undefined, savedAt: msg.at });
    } else if (msg.text.length >= 3) {
      notes.push({ kind: 'note', title: msg.text.split('\n')[0].slice(0, 80), text: msg.text, savedAt: msg.at });
    }
  }
  return { links: dedupe(links), notes, senders: new Set(messages.map(m => m.sender)).size };
}

// ── TikTok, Facebook, Reddit, LinkedIn, Pinterest ───────────────────────

const isTikTokVideo = (url: string) => /tiktok(v)?\.com\/.*(video|share)/i.test(url) || /vm\.tiktok\.com\//i.test(url);

/** user_data.json from TikTok: favourite videos and liked videos, kept apart. */
export function parseTikTok(text: string): { favorites: ImportRecord[]; liked: ImportRecord[] } {
  const links = jsonLinks(JSON.parse(text)).filter(l => isTikTokVideo(l.url));
  const favorites: ImportRecord[] = [];
  const liked: ImportRecord[] = [];
  for (const l of links) {
    const where = l.path.join('/');
    const rec: ImportRecord = { kind: 'link', url: l.url, savedAt: l.savedAt };
    if (/favou?rite\s*video|favoritevideolist/i.test(where)) favorites.push(rec);
    else if (/like/i.test(where)) liked.push(rec);
  }
  return { favorites: dedupe(favorites), liked: dedupe(liked) };
}

/** Facebook "Saved items and collections". */
export function parseFacebookSaved(text: string): ImportRecord[] {
  return dedupe(
    jsonLinks(JSON.parse(text))
      .filter(l => !looksLikeMedia(l.url))
      .map(l => ({ kind: 'link' as const, url: l.url, title: l.title && !/ saved (a|an|this) /i.test(l.title) ? l.title : undefined, savedAt: l.savedAt })),
  );
}

/** Reddit saved_posts.csv / saved_comments.csv: id + permalink. */
export function parseRedditSaved(text: string): ImportRecord[] {
  return dedupe(
    csvObjects(parseCsv(text))
      .map(o => {
        const link = o.permalink || o.url || '';
        const url = isUrlText(link) ? link : link.startsWith('/') ? `https://www.reddit.com${link}` : '';
        return url ? { kind: 'link' as const, url } : null;
      })
      .filter((r): r is NonNullable<typeof r> => !!r),
  );
}

/** Any CSV: the column that holds links, plus a title and date column if there are ones. */
export function parseCsvLinks(text: string): ImportRecord[] {
  const rows = parseCsv(text);
  if (rows.length < 2) return [];
  const header = rows[0].map(h => h.trim().toLowerCase());
  const body = rows.slice(1);
  const urlCol = header
    .map((_, i) => body.filter(r => isUrl(r[i])).length)
    .reduce((best, n, i, arr) => (n > arr[best] ? i : best), 0);
  if (!body.some(r => isUrl(r[urlCol]))) return [];
  const titleCol = header.findIndex(h => /^(title|name|caption|description)$/.test(h));
  const timeCol = header.findIndex(h => /date|time|saved|added/.test(h));
  return dedupe(
    body
      .filter(r => isUrl(r[urlCol]))
      .map(r => ({
        kind: 'link' as const,
        url: r[urlCol].trim(),
        title: titleCol >= 0 ? r[titleCol]?.trim() || undefined : undefined,
        savedAt: timeCol >= 0 ? toMs(r[timeCol]) : undefined,
      })),
  );
}

/** Links anywhere in plain text, HTML or JSON. */
export function textLinks(text: string): ImportRecord[] {
  const found = /<a\s/i.test(text) ? htmlLinks(text) : extractUrls(text).map(url => ({ url, title: undefined as string | undefined }));
  return dedupe(found.filter(f => !looksLikeMedia(f.url) && parseUrl(f.url)).map(f => ({ kind: 'link' as const, url: f.url, title: f.title })));
}

// ── Notes ───────────────────────────────────────────────────────────────

/** A Markdown or text file (Apple Notes "Export as Markdown", Obsidian, Notion…). */
export function parseNoteFile(text: string, path: string): ImportRecord[] {
  const body = text.replace(/\r\n?/g, '\n').trim();
  if (!body) return [];
  const heading = /^#{1,3}\s+(.+)$/m.exec(body.split('\n').slice(0, 3).join('\n'))?.[1]?.trim();
  const title = heading || baseName(path) || body.split('\n')[0].slice(0, 80);
  const rest = heading ? body.replace(/^#{1,3}\s+.+\n?/, '').trim() : body;
  return [{ kind: 'note', title, text: rest }];
}

// ── Passwords ───────────────────────────────────────────────────────────

const COL = {
  title: ['name', 'title', 'account', 'item name'],
  url: ['url', 'login_uri', 'website', 'web site', 'uri', 'login url', 'origin', 'hostname'],
  username: ['username', 'login_username', 'user name', 'login name', 'login', 'email', 'username1', 'user'],
  password: ['password', 'login_password', 'pass'],
  totp: ['totp', 'otpauth', 'login_totp', 'one-time password', 'otp', 'otpsecret', 'otp secret', 'otpurl', 'authenticator key'],
  notes: ['note', 'notes', 'extra', 'comments', 'comment'],
  type: ['type'],
};

const pick = (o: Record<string, string>, keys: string[]) => {
  for (const k of keys) if (o[k]) return o[k];
  return '';
};

export function isPasswordCsv(text: string): boolean {
  const header = parseCsv(text.slice(0, 2000))[0]?.map(h => h.trim().toLowerCase()) ?? [];
  return header.some(h => COL.password.includes(h)) && header.some(h => [...COL.url, ...COL.username, ...COL.title].includes(h));
}

/** Chrome / Google Password Manager, Apple Passwords, 1Password, Bitwarden, LastPass, Firefox, Dashlane, KeePass CSVs. */
export function parsePasswordCsv(text: string): ImportRecord[] {
  const out: ImportRecord[] = [];
  for (const o of csvObjects(parseCsv(text))) {
    const type = pick(o, COL.type).toLowerCase();
    const title = pick(o, COL.title);
    const notes = pick(o, COL.notes);
    if (type === 'note' || type === 'securenote') {
      if (title || notes) out.push({ kind: 'secret', title: title || 'Secure note', text: notes });
      continue;
    }
    if (type && type !== 'login') continue; // Bitwarden cards and identities aren't mapped yet
    const password = pick(o, COL.password);
    const username = pick(o, COL.username);
    const website = pick(o, COL.url);
    if (!password && !username) continue;
    const login: ImportedLogin = { username, password, website, totp: pick(o, COL.totp) || undefined, notes: notes || undefined };
    out.push({ kind: 'login', title: title || hostTitle(website) || username || 'Login', login });
  }
  return out;
}

function hostTitle(website: string): string {
  const p = parseUrl(/^[a-z]+:\/\//i.test(website) ? website : `https://${website}`);
  if (!p) return '';
  const host = p.host.replace(/^(www|m|accounts|login|signin)\./, '');
  const name = host.split('.').slice(-2, -1)[0] ?? host;
  return name ? name[0].toUpperCase() + name.slice(1) : host;
}
