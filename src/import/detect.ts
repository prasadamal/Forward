import { normalizeUrl } from '../ingest/urls';
import {
  chatRecords,
  dedupe,
  isBookmarksHtml,
  isInstagramPost,
  isKeepNote,
  isPasswordCsv,
  isTelegramExport,
  isThreadsPost,
  looksLikeWhatsApp,
  parseBookmarksHtml,
  parseCsvLinks,
  parseFacebookSaved,
  parseInstagramCollections,
  parseInstagramSaved,
  parseKeepNote,
  parseMapsPlaces,
  parseNoteFile,
  parsePasswordCsv,
  parseRedditSaved,
  parseTelegramExport,
  parseTikTok,
  parseWhatsAppChat,
  parseYouTubePlaylistCsv,
  playlistName,
  textLinks,
} from './parsers';
import { APP_LABEL, ImportApp, ImportGroup, ImportRecord, ImportScan, SourceFile } from './types';

/**
 * Inside a ZIP we only open the files that hold saved things. Everything else
 * (photos, messages, ad interests…) is skipped without being read.
 */
export function isWantedZipEntry(path: string): boolean {
  const p = path.toLowerCase();
  if (p.endsWith('/') || /(^|\/)(__macosx|\.)/.test(p)) return false;
  if (!/\.(json|csv|html?|txt|md|markdown)$/.test(p)) return false;
  return (
    /saved_(posts|collections|threads)|saved_saved|your_saved_items|saved_items|saved items|saved_comments/.test(p) ||
    /playlists\/[^/]+\.csv$/.test(p) ||
    /saved places\.json$|maps[^/]*\/[^/]*\.json$|\/saved\/[^/]+\.csv$/.test(p) ||
    /(^|\/)keep\/[^/]+\.json$/.test(p) ||
    /user_data(_tiktok)?\.json$/.test(p) ||
    /(^|\/)result\.json$/.test(p) ||
    /_chat\.txt$|whatsapp chat.*\.txt$/.test(p) ||
    /bookmarks?[^/]*\.html?$/.test(p) ||
    /\.(md|markdown)$/.test(p) ||
    /(^|\/)pins?[^/]*\.(json|csv|html?)$/.test(p) ||
    /password|logins?\.csv$|vault.*\.csv$/.test(p)
  );
}

class Collector {
  private groups = new Map<string, ImportGroup>();
  ignored = 0;

  add(app: ImportApp, key: string, label: string, records: ImportRecord[], defaultOn = true): void {
    if (!records.length) return;
    const id = `${app}:${key}`;
    const g = this.groups.get(id);
    if (g) g.records.push(...records);
    else this.groups.set(id, { id, app, label, records: [...records], defaultOn });
  }

  result(): ImportScan {
    const groups = [...this.groups.values()].map(g => ({
      ...g,
      records: g.records.some(r => r.url) ? dedupe(g.records) : g.records,
    }));
    return { groups, ignored: this.ignored };
  }
}

const name = (path: string) => (path.split('/').pop() ?? path).toLowerCase();

/** Works out what each file is and turns everything into groups the user can tick. */
export function scanFiles(files: SourceFile[]): ImportScan {
  const out = new Collector();
  const igCollections = new Map<string, { url: string; collection: string }>();
  const igPosts: ImportRecord[] = [];

  // Instagram collections first, so saved posts can be put in theirs.
  for (const f of files) {
    if (/saved_collections/i.test(f.path)) {
      try {
        parseInstagramCollections(f.text).forEach((v, k) => igCollections.set(k, v));
      } catch {
        // an HTML copy carries no collection names; the posts still come from saved_posts
      }
    }
  }

  for (const f of files) {
    const n = name(f.path);
    const lower = f.path.toLowerCase();
    const text = f.text;
    try {
      if (/saved_collections/.test(lower)) {
        // Posts that are only in a collection (not in saved_posts) still come in.
        for (const { url, collection } of igCollections.values()) igPosts.push({ kind: 'link', url, collection });
        continue;
      }
      if (/saved_(posts|threads)|saved_saved_media/.test(lower) || (n.endsWith('.json') && /"saved_saved_media"/.test(text.slice(0, 2000)))) {
        igPosts.push(...parseInstagramSaved(text));
        continue;
      }
      if (n.endsWith('.csv') && /playlists\//.test(lower)) {
        const name = playlistName(f.path);
        const recs = parseYouTubePlaylistCsv(text, name);
        if (recs.length) out.add('youtube', name, `YouTube · ${name}`, recs);
        else out.ignored++;
        continue;
      }
      if (n.endsWith('.csv') && /^video id|,video id/i.test(text.slice(0, 400).toLowerCase())) {
        const name = playlistName(f.path);
        out.add('youtube', name, `YouTube · ${name}`, parseYouTubePlaylistCsv(text, name));
        continue;
      }
      if (/saved places\.json$/.test(lower) || (/maps/.test(lower) && n.endsWith('.json') && /"features"/.test(text.slice(0, 500)))) {
        out.add('maps', 'places', 'Google Maps · Saved places', parseMapsPlaces(text, f.path));
        continue;
      }
      if (/\/saved\/[^/]+\.csv$/.test(lower) && /google maps url|^title,note,url/i.test(text.slice(0, 300).toLowerCase())) {
        const recs = parseMapsPlaces(text, f.path);
        out.add('maps', recs[0]?.collection ?? 'list', `Google Maps · ${recs[0]?.collection ?? 'Saved'}`, recs);
        continue;
      }
      if (n.endsWith('.json') && isKeepNote(text)) {
        out.add('keep', 'notes', 'Google Keep notes', parseKeepNote(text));
        continue;
      }
      if (/user_data(_tiktok)?\.json$/.test(n) || (n.endsWith('.json') && /favoritevideolist|"favorite videos"/i.test(text))) {
        const { favorites, liked } = parseTikTok(text);
        out.add('tiktok', 'favorites', 'TikTok · Favourite videos', favorites);
        out.add('tiktok', 'liked', 'TikTok · Liked videos', liked, false);
        if (!favorites.length && !liked.length) out.ignored++;
        continue;
      }
      if (/your_saved_items|saved_items_and_collections|saved_items/.test(lower) && n.endsWith('.json')) {
        out.add('facebook', 'saved', 'Facebook saved items', parseFacebookSaved(text));
        continue;
      }
      if (/saved_(posts|comments)\.csv$/.test(n)) {
        out.add('reddit', 'saved', 'Reddit saved posts', parseRedditSaved(text));
        continue;
      }
      if (n.endsWith('.json') && isTelegramExport(text)) {
        const recs = chatRecords(parseTelegramExport(text));
        out.add('telegram', 'links', 'Telegram · Links', recs.links);
        out.add('telegram', 'notes', 'Telegram · Messages as notes', recs.notes, recs.senders <= 1);
        continue;
      }
      if (n.endsWith('.txt') && looksLikeWhatsApp(text)) {
        const recs = chatRecords(parseWhatsAppChat(text));
        out.add('whatsapp', 'links', 'WhatsApp · Links', recs.links);
        // Your "Message yourself" chat is one sender: those messages are your notes.
        out.add('whatsapp', 'notes', 'WhatsApp · Messages as notes', recs.notes, recs.senders <= 1);
        continue;
      }
      if (/\.html?$/.test(n) && isBookmarksHtml(text)) {
        const recs = parseBookmarksHtml(text);
        out.add('bookmarks', 'all', 'Browser bookmarks', recs);
        continue;
      }
      if (n.endsWith('.csv') && isPasswordCsv(text)) {
        const recs = parsePasswordCsv(text);
        out.add('passwords', 'logins', 'Passwords', recs.filter(r => r.kind === 'login'));
        out.add('passwords', 'notes', 'Secure notes', recs.filter(r => r.kind === 'secret'));
        continue;
      }
      if (/(^|\/)pins?[^/]*\.(json|csv|html?)$/.test(lower) || /pinterest/.test(lower)) {
        const recs = textLinks(text).filter(r => /pinterest\.[a-z.]+\/pin\//i.test(r.url ?? ''));
        out.add('pinterest', 'pins', 'Pinterest pins', recs);
        if (!recs.length) out.ignored++;
        continue;
      }
      if (/saved.?items?\.csv$/.test(n)) {
        out.add('linkedin', 'saved', 'LinkedIn saved posts', parseCsvLinks(text));
        continue;
      }
      if (/\.(md|markdown)$/.test(n) || (n.endsWith('.txt') && !/https?:\/\//.test(text.slice(0, 200)) && text.length < 200_000)) {
        out.add('notes', 'files', 'Notes', parseNoteFile(text, f.path));
        continue;
      }
      if (n.endsWith('.csv')) {
        const recs = parseCsvLinks(text);
        if (recs.length) out.add('links', 'csv', 'Links', recs);
        else out.ignored++;
        continue;
      }
      // Anything else: pick up the links in it.
      const recs = textLinks(text);
      if (recs.length) out.add('links', 'text', 'Links', recs);
      else out.ignored++;
    } catch {
      out.ignored++;
    }
  }

  if (igPosts.length) {
    const posts = dedupe(igPosts).map(r => ({ ...r, collection: r.collection ?? igCollections.get(normalizeUrl(r.url!))?.collection }));
    out.add('instagram', 'saved', 'Instagram · Saved posts and reels', posts.filter(r => isInstagramPost(r.url!)));
    out.add('threads', 'saved', 'Threads · Saved posts', posts.filter(r => isThreadsPost(r.url!)));
  }
  return out.result();
}

/** "Paste lots of links" box. */
export function scanPastedText(text: string): ImportScan {
  const recs = textLinks(text);
  return { groups: recs.length ? [{ id: 'links:paste', app: 'links', label: 'Pasted links', records: recs, defaultOn: true }] : [], ignored: 0 };
}

export function describeGroup(g: ImportGroup): string {
  const n = g.records.length;
  const what = g.app === 'passwords' ? (g.id.endsWith('notes') ? 'note' : 'password') : g.records[0]?.kind === 'note' ? 'note' : 'item';
  return `${n.toLocaleString('en-IN')} ${what}${n === 1 ? '' : 's'}`;
}

export { APP_LABEL };
