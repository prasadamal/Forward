import { VaultRepository } from '../db/repository';
import { detectSource, normalizeUrl } from '../ingest/urls';
import { placeholderTitle } from '../ingest/drafts';
import { autoFileItem, classifyInputFor } from '../organizer/fileItem';
import { tidy } from '../organizer/text';
import { Folder, Item } from '../types';
import { ImportGroup, ImportRecord } from './types';

export interface ImportOptions {
  /** Put things in folders named after their collection / playlist / bookmark folder. */
  keepCollections: boolean;
  /** Sort the rest into place and topic folders, as forwarded items are. */
  autoFile: boolean;
}

export interface ImportDeps {
  repo: VaultRepository;
  now: () => number;
  /** Called every few items so the screen can show progress. */
  onProgress?: (done: number, total: number) => void;
  /** Lets the event loop breathe on big imports. */
  yieldEvery?: number;
}

export interface ImportResult {
  saved: number;
  duplicates: number;
  failed: number;
  /** New link items, for fetching titles and pictures afterwards. */
  linkIds: string[];
}

const COLLECTION_EMOJI: [RegExp, string][] = [
  [/watch ?later|to watch|movies?|films?/i, '🍿'],
  [/want to go|travel|trip|places?/i, '🗺️'],
  [/food|eat|recipe|restaurant|caf[eé]/i, '🍽️'],
  [/music|songs?|playlist/i, '🎵'],
  [/favou?rite|starred|liked/i, '⭐'],
  [/read|articles?/i, '📖'],
];

function noteKey(title: string, text: string): string {
  return `${title.trim().toLowerCase()}\n${text.trim().toLowerCase()}`;
}

/** Saves the ticked groups into the vault. Links already in Adukku are skipped. */
export async function saveImport(groups: ImportGroup[], options: ImportOptions, deps: ImportDeps): Promise<ImportResult> {
  const { repo } = deps;
  const records = groups.flatMap(g => g.records);
  const total = records.length;
  const result: ImportResult = { saved: 0, duplicates: 0, failed: 0, linkIds: [] };

  const existing: Item[] = await repo.listItems();
  const notes = new Set(existing.filter(i => i.type === 'note' || i.type === 'secret').map(i => noteKey(i.title, i.text)));
  const logins = new Set(
    existing.filter(i => i.type === 'login').map(i => `${normalizeUrl(i.meta.login?.website ?? '')}|${(i.meta.login?.username ?? '').toLowerCase()}`),
  );
  const seenUrls = new Set<string>();

  let folders: Folder[] = await repo.listFolders();
  const folderFor = async (name: string): Promise<string> => {
    const clean = name.trim().slice(0, 60);
    const found = folders.find(f => f.parentId === null && f.name.toLowerCase() === clean.toLowerCase());
    if (found) return found.id;
    const emoji = COLLECTION_EMOJI.find(([re]) => re.test(clean))?.[1] ?? '📁';
    const folder = await repo.createFolder({ parentId: null, name: clean, emoji });
    folders = [...folders, folder];
    return folder.id;
  };

  let done = 0;
  const step = deps.yieldEvery ?? 25;
  for (const r of records) {
    try {
      const status = await saveRecord(r);
      if (status === 'dup') result.duplicates++;
      else result.saved++;
    } catch {
      result.failed++;
    }
    done++;
    if (done % step === 0 || done === total) {
      deps.onProgress?.(done, total);
      await new Promise(res => setTimeout(res, 0));
    }
  }
  return result;

  async function saveRecord(r: ImportRecord): Promise<'saved' | 'dup'> {
    const createdAt = r.savedAt && r.savedAt < deps.now() ? r.savedAt : undefined;
    const folderIds = options.keepCollections && r.collection && r.kind !== 'login' && r.kind !== 'secret' ? [await folderFor(r.collection)] : [];

    if (r.kind === 'login' && r.login) {
      const key = `${normalizeUrl(r.login.website)}|${r.login.username.toLowerCase()}`;
      if (logins.has(key)) return 'dup';
      logins.add(key);
      await repo.createItem({
        type: 'login',
        title: tidy(r.title || r.login.website || 'Login', 140),
        source: 'manual',
        sensitive: true,
        filing: 'manual',
        meta: { login: { username: r.login.username, website: r.login.website, hasTotp: !!r.login.totp, passwordChangedAt: deps.now() } },
        secret: { login: { password: r.login.password, totp: r.login.totp }, note: r.login.notes },
      });
      return 'saved';
    }

    if (r.kind === 'secret') {
      const key = noteKey(r.title ?? '', '');
      if (notes.has(key)) return 'dup';
      notes.add(key);
      await repo.createItem({
        type: 'secret',
        title: tidy(r.title || 'Secure note', 140),
        source: 'manual',
        sensitive: true,
        filing: 'manual',
        secret: { note: r.text ?? '' },
      });
      return 'saved';
    }

    if (r.kind === 'note') {
      const title = tidy(r.title || 'Note', 140);
      const text = r.text ?? '';
      const key = noteKey(title, text);
      if (notes.has(key)) return 'dup';
      notes.add(key);
      const item = await repo.createItem({
        type: 'note',
        title,
        text,
        source: 'manual',
        pinned: !!r.pinned,
        filing: folderIds.length ? 'manual' : 'auto',
        folderIds,
        createdAt,
      });
      if (!folderIds.length) await sort(item);
      return 'saved';
    }

    // Links
    const url = r.url!;
    const key = normalizeUrl(url);
    if (seenUrls.has(key) || (await repo.findByUrl(url))) return 'dup';
    seenUrls.add(key);
    const source = detectSource(url);
    const item = await repo.createItem({
      type: 'link',
      title: tidy(r.title || placeholderTitle('link', source, url), 140),
      text: r.text ?? '',
      url,
      source,
      filing: folderIds.length ? 'manual' : 'auto',
      folderIds,
      meta: { link: { autoTitle: !r.title, author: r.author } },
      createdAt,
    });
    result.linkIds.push(item.id);
    if (!folderIds.length) await sort(item);
    return 'saved';
  }

  /** Into folders, if asked. An item that can't be sorted is still saved (it waits in the Inbox), not failed. */
  async function sort(item: Item): Promise<void> {
    if (options.autoFile) await autoFileItem(repo, item.id, classifyInputFor(item)).catch(() => undefined);
  }
}
