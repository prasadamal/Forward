import {
  Bill,
  BillPayment,
  BlobKind,
  DEFAULT_SETTINGS,
  Folder,
  Item,
  ItemMeta,
  ItemSecret,
  ItemType,
  MoneyEntry,
  Occasion,
  Source,
  StoredBlob,
  VaultSettings,
} from '../types';
import { normalizeUrl } from '../ingest/urls';
import { buildTree, canMoveFolder, getDescendantIds } from '../folders/tree';
import { folderColor } from '../constants/palette';
import { AsyncQueue, SQLDatabase, SQLValue } from './types';

export interface NewItemInput {
  id?: string;
  type: ItemType;
  title: string;
  text?: string;
  url?: string;
  source: Source;
  tags?: string[];
  folderIds?: string[];
  pinned?: boolean;
  sensitive?: boolean;
  filing?: Item['filing'];
  meta?: ItemMeta;
  secret?: ItemSecret;
  blobs?: { kind: BlobKind; blob: StoredBlob }[];
  createdAt?: number;
  updatedAt?: number;
  trashedAt?: number;
}

export type ItemPatch = Partial<
  Pick<Item, 'title' | 'text' | 'url' | 'source' | 'tags' | 'pinned' | 'sensitive' | 'filing' | 'meta' | 'type'>
>;

export interface NewFolderInput {
  id?: string;
  parentId: string | null;
  name: string;
  emoji?: string;
  color?: string;
  keywords?: string[];
  auto?: boolean;
  smartKey?: string;
  createdAt?: number;
}

export type NewBillInput = Omit<Bill, 'id' | 'createdAt' | 'updatedAt' | 'lastPaidAt' | 'ended'> & {
  id?: string;
  ended?: boolean;
};

export type BillPatch = Partial<
  Pick<
    Bill,
    | 'kind'
    | 'name'
    | 'service'
    | 'emoji'
    | 'amount'
    | 'currency'
    | 'cycle'
    | 'dueAt'
    | 'anchorDay'
    | 'remindDays'
    | 'autopay'
    | 'cardItemId'
    | 'intervalDays'
    | 'minDue'
    | 'payMethod'
    | 'note'
    | 'ended'
  >
>;

export type NewMoneyInput = Omit<MoneyEntry, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };
export type MoneyPatch = Partial<Omit<MoneyEntry, 'id' | 'createdAt' | 'updatedAt'>>;
export type NewOccasionInput = Omit<Occasion, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };
export type OccasionPatch = Partial<Omit<Occasion, 'id' | 'createdAt' | 'updatedAt'>>;

interface MoneyRow {
  id: string;
  kind: string;
  amount: number;
  currency: string;
  category: string;
  method: string;
  card_item_id: string | null;
  bill_id: string | null;
  bill_due_at: number | null;
  person: string | null;
  settled_at: number | null;
  note: string;
  at: number;
  source: string;
  created_at: number;
  updated_at: number;
}

function toMoney(r: MoneyRow): MoneyEntry {
  return {
    id: r.id,
    kind: r.kind as MoneyEntry['kind'],
    amount: r.amount,
    currency: r.currency,
    category: r.category,
    method: r.method as MoneyEntry['method'],
    cardItemId: r.card_item_id ?? undefined,
    billId: r.bill_id ?? undefined,
    billDueAt: r.bill_due_at ?? undefined,
    person: r.person ?? undefined,
    settledAt: r.settled_at ?? undefined,
    note: r.note,
    at: r.at,
    source: r.source as MoneyEntry['source'],
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const MONEY_COLS: Record<keyof MoneyPatch, string> = {
  kind: 'kind',
  amount: 'amount',
  currency: 'currency',
  category: 'category',
  method: 'method',
  cardItemId: 'card_item_id',
  billId: 'bill_id',
  billDueAt: 'bill_due_at',
  person: 'person',
  settledAt: 'settled_at',
  note: 'note',
  at: 'at',
  source: 'source',
};

interface OccasionRow {
  id: string;
  kind: string;
  name: string;
  month: number;
  day: number;
  year: number | null;
  remind_days: number;
  note: string;
  created_at: number;
  updated_at: number;
}

function toOccasion(r: OccasionRow): Occasion {
  return {
    id: r.id,
    kind: r.kind as Occasion['kind'],
    name: r.name,
    month: r.month,
    day: r.day,
    year: r.year ?? undefined,
    remindDays: r.remind_days,
    note: r.note,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const OCCASION_COLS: Record<keyof OccasionPatch, string> = {
  kind: 'kind',
  name: 'name',
  month: 'month',
  day: 'day',
  year: 'year',
  remindDays: 'remind_days',
  note: 'note',
};

interface BillRow {
  id: string;
  kind: string;
  name: string;
  service: string | null;
  emoji: string;
  amount: number | null;
  currency: string;
  cycle: string;
  due_at: number;
  anchor_day: number;
  remind_days: number;
  autopay: number;
  card_item_id: string | null;
  interval_days: number | null;
  min_due: number | null;
  pay_method: string | null;
  note: string;
  ended: number;
  last_paid_at: number | null;
  created_at: number;
  updated_at: number;
}

interface PaymentRow {
  bill_id: string;
  due_at: number;
  paid_at: number;
  amount: number | null;
  auto: number;
}

function toBill(r: BillRow): Bill {
  return {
    id: r.id,
    kind: r.kind as Bill['kind'],
    name: r.name,
    service: r.service ?? undefined,
    emoji: r.emoji,
    amount: r.amount ?? undefined,
    currency: r.currency,
    cycle: r.cycle as Bill['cycle'],
    dueAt: r.due_at,
    anchorDay: r.anchor_day,
    remindDays: r.remind_days,
    autopay: r.autopay === 1,
    cardItemId: r.card_item_id ?? undefined,
    intervalDays: r.interval_days ?? undefined,
    minDue: r.min_due ?? undefined,
    payMethod: (r.pay_method as Bill['payMethod']) ?? undefined,
    note: r.note,
    ended: r.ended === 1,
    lastPaidAt: r.last_paid_at ?? undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function toPayment(r: PaymentRow): BillPayment {
  return { billId: r.bill_id, dueAt: r.due_at, paidAt: r.paid_at, amount: r.amount ?? undefined, auto: r.auto === 1 };
}

export type FolderPatch = Partial<Pick<Folder, 'name' | 'emoji' | 'color' | 'keywords' | 'auto' | 'smartKey'>>;

interface ItemRow {
  id: string;
  type: string;
  title: string;
  body: string;
  url: string | null;
  source: string;
  tags: string;
  meta: string;
  pinned: number;
  sensitive: number;
  filing: string;
  has_thumb: number;
  has_blob: number;
  created_at: number;
  updated_at: number;
  trashed_at: number | null;
}

interface FolderRow {
  id: string;
  parent_id: string | null;
  name: string;
  emoji: string;
  color: string;
  keywords: string;
  auto: number;
  smart_key: string | null;
  created_at: number;
  updated_at: number;
}

const ITEM_COLUMNS =
  'id, type, title, body, url, source, tags, meta, pinned, sensitive, filing, has_thumb, has_blob, created_at, updated_at, trashed_at';

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    const v = JSON.parse(raw);
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

function stringArray(raw: string): string[] {
  const v = parseJson<unknown>(raw, []);
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

function toItem(row: ItemRow, folderIds: string[]): Item {
  return {
    id: row.id,
    type: row.type as ItemType,
    title: row.title,
    text: row.body,
    url: row.url ?? undefined,
    source: row.source as Source,
    tags: stringArray(row.tags),
    folderIds,
    pinned: row.pinned === 1,
    sensitive: row.sensitive === 1,
    filing: row.filing === 'manual' ? 'manual' : 'auto',
    meta: parseJson<ItemMeta>(row.meta, {}),
    hasThumb: row.has_thumb === 1,
    hasBlob: row.has_blob === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    trashedAt: row.trashed_at ?? undefined,
  };
}

function toFolder(row: FolderRow): Folder {
  return {
    id: row.id,
    parentId: row.parent_id,
    name: row.name,
    emoji: row.emoji,
    color: row.color,
    keywords: stringArray(row.keywords),
    auto: row.auto === 1,
    smartKey: row.smart_key ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function placeholders(n: number): string {
  return new Array(n).fill('?').join(', ');
}

export interface RepositoryDeps {
  newId: () => string;
  now: () => number;
}

/**
 * All reads and writes of vault data. Writes go through a queue so that
 * transactions on the single connection never interleave.
 */
export class VaultRepository {
  private readonly writes = new AsyncQueue();

  constructor(
    readonly db: SQLDatabase,
    private readonly deps: RepositoryDeps,
  ) {}

  private write<T>(task: () => Promise<T>): Promise<T> {
    return this.writes.run(task);
  }

  /** Runs a multi-step operation (backup, import) with no other writes interleaved. */
  exclusive<T>(task: (db: SQLDatabase) => Promise<T>): Promise<T> {
    return this.writes.run(() => task(this.db));
  }

  // ── Folders ──────────────────────────────────────────────────────────────

  async listFolders(): Promise<Folder[]> {
    const rows = await this.db.all<FolderRow>('SELECT * FROM folders ORDER BY created_at');
    return rows.map(toFolder);
  }

  async getFolder(id: string): Promise<Folder | null> {
    const row = await this.db.get<FolderRow>('SELECT * FROM folders WHERE id = ?', [id]);
    return row ? toFolder(row) : null;
  }

  createFolder(input: NewFolderInput): Promise<Folder> {
    return this.write(async () => {
      const now = input.createdAt ?? this.deps.now();
      const folder: Folder = {
        id: input.id ?? this.deps.newId(),
        parentId: input.parentId,
        name: input.name.trim() || 'New folder',
        emoji: input.emoji ?? '📁',
        color: input.color ?? folderColor(input.name),
        keywords: input.keywords ?? [],
        auto: input.auto ?? false,
        smartKey: input.smartKey,
        createdAt: now,
        updatedAt: now,
      };
      await this.db.run(
        `INSERT INTO folders (id, parent_id, name, emoji, color, keywords, auto, smart_key, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          folder.id,
          folder.parentId,
          folder.name,
          folder.emoji,
          folder.color,
          JSON.stringify(folder.keywords),
          folder.auto ? 1 : 0,
          folder.smartKey ?? null,
          folder.createdAt,
          folder.updatedAt,
        ],
      );
      return folder;
    });
  }

  updateFolder(id: string, patch: FolderPatch): Promise<void> {
    return this.write(async () => {
      const sets: string[] = [];
      const params: SQLValue[] = [];
      if (patch.name !== undefined) {
        sets.push('name = ?');
        params.push(patch.name.trim() || 'Untitled');
      }
      if (patch.emoji !== undefined) {
        sets.push('emoji = ?');
        params.push(patch.emoji);
      }
      if (patch.color !== undefined) {
        sets.push('color = ?');
        params.push(patch.color);
      }
      if (patch.keywords !== undefined) {
        sets.push('keywords = ?');
        params.push(JSON.stringify(patch.keywords));
      }
      if (patch.auto !== undefined) {
        sets.push('auto = ?');
        params.push(patch.auto ? 1 : 0);
      }
      if (patch.smartKey !== undefined) {
        sets.push('smart_key = ?');
        params.push(patch.smartKey || null);
      }
      if (!sets.length) return;
      sets.push('updated_at = ?');
      params.push(this.deps.now(), id);
      await this.db.run(`UPDATE folders SET ${sets.join(', ')} WHERE id = ?`, params);
    });
  }

  moveFolder(id: string, newParentId: string | null): Promise<void> {
    return this.write(async () => {
      const tree = buildTree(await this.listFolders());
      if (!canMoveFolder(tree, id, newParentId)) {
        throw new Error('A folder can’t be moved inside itself.');
      }
      await this.db.run('UPDATE folders SET parent_id = ?, updated_at = ? WHERE id = ?', [
        newParentId,
        this.deps.now(),
        id,
      ]);
    });
  }

  /**
   * Deletes a folder and all of its subfolders.
   * - `keep`: items stay in the vault (they lose these folders; unfiled ones go to the Inbox).
   * - `trash`: items that were only filed inside this folder tree move to the Trash.
   */
  deleteFolder(id: string, items: 'keep' | 'trash'): Promise<{ folderIds: string[]; trashedItemIds: string[] }> {
    return this.write(async () => {
      const tree = buildTree(await this.listFolders());
      if (!tree.byId.has(id)) return { folderIds: [], trashedItemIds: [] };
      const folderIds = [id, ...getDescendantIds(tree, id)];
      const ph = placeholders(folderIds.length);
      let trashedItemIds: string[] = [];
      await this.db.transaction(async () => {
        if (items === 'trash') {
          const rows = await this.db.all<{ item_id: string }>(
            `SELECT item_id FROM item_folders GROUP BY item_id
             HAVING SUM(CASE WHEN folder_id IN (${ph}) THEN 1 ELSE 0 END) = COUNT(*)
                AND SUM(CASE WHEN folder_id IN (${ph}) THEN 1 ELSE 0 END) > 0`,
            [...folderIds, ...folderIds],
          );
          trashedItemIds = rows.map(r => r.item_id);
          if (trashedItemIds.length) {
            await this.db.run(
              `UPDATE items SET trashed_at = ?, pinned = 0 WHERE id IN (${placeholders(trashedItemIds.length)}) AND trashed_at IS NULL`,
              [this.deps.now(), ...trashedItemIds],
            );
          }
        }
        await this.db.run(`DELETE FROM item_folders WHERE folder_id IN (${ph})`, folderIds);
        // Children first is unnecessary with ON DELETE CASCADE, but explicit is predictable.
        await this.db.run(`DELETE FROM folders WHERE id IN (${ph})`, folderIds);
      });
      return { folderIds, trashedItemIds };
    });
  }

  // ── Items ────────────────────────────────────────────────────────────────

  private async folderMap(itemIds?: string[]): Promise<Map<string, string[]>> {
    const rows = itemIds
      ? await this.db.all<{ item_id: string; folder_id: string }>(
          `SELECT item_id, folder_id FROM item_folders WHERE item_id IN (${placeholders(itemIds.length)}) ORDER BY added_at`,
          itemIds,
        )
      : await this.db.all<{ item_id: string; folder_id: string }>(
          'SELECT item_id, folder_id FROM item_folders ORDER BY added_at',
        );
    const map = new Map<string, string[]>();
    for (const r of rows) map.set(r.item_id, [...(map.get(r.item_id) ?? []), r.folder_id]);
    return map;
  }

  async listItems(): Promise<Item[]> {
    const [rows, folders] = await Promise.all([
      this.db.all<ItemRow>(`SELECT ${ITEM_COLUMNS} FROM items ORDER BY created_at DESC`),
      this.folderMap(),
    ]);
    return rows.map(r => toItem(r, folders.get(r.id) ?? []));
  }

  async getItem(id: string): Promise<Item | null> {
    const row = await this.db.get<ItemRow>(`SELECT ${ITEM_COLUMNS} FROM items WHERE id = ?`, [id]);
    if (!row) return null;
    const folders = await this.folderMap([id]);
    return toItem(row, folders.get(id) ?? []);
  }

  /** A non-trashed item already saved with the same (normalised) link. */
  async findByUrl(url: string): Promise<Item | null> {
    const row = await this.db.get<ItemRow>(
      `SELECT ${ITEM_COLUMNS} FROM items WHERE url_key = ? AND trashed_at IS NULL ORDER BY created_at DESC LIMIT 1`,
      [normalizeUrl(url)],
    );
    if (!row) return null;
    const folders = await this.folderMap([row.id]);
    return toItem(row, folders.get(row.id) ?? []);
  }

  createItem(input: NewItemInput): Promise<Item> {
    return this.write(async () => {
      const now = this.deps.now();
      const id = input.id ?? this.deps.newId();
      const createdAt = input.createdAt ?? now;
      const updatedAt = input.updatedAt ?? createdAt;
      const folderIds = [...new Set(input.folderIds ?? [])];
      const original = input.blobs?.find(b => b.kind === 'original');
      const thumb = input.blobs?.find(b => b.kind === 'thumb');
      await this.db.transaction(async () => {
        await this.db.run(
          `INSERT INTO items (id, type, title, body, url, url_key, source, tags, meta, secret, pinned, sensitive, filing,
                              has_thumb, has_blob, created_at, updated_at, trashed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            input.type,
            input.title,
            input.text ?? '',
            input.url ?? null,
            input.url ? normalizeUrl(input.url) : null,
            input.source,
            JSON.stringify(input.tags ?? []),
            JSON.stringify(input.meta ?? {}),
            input.secret ? JSON.stringify(input.secret) : null,
            input.pinned ? 1 : 0,
            input.sensitive ? 1 : 0,
            input.filing ?? 'auto',
            thumb ? 1 : 0,
            original ? 1 : 0,
            createdAt,
            updatedAt,
            input.trashedAt ?? null,
          ],
        );
        for (const fid of folderIds) {
          // A folder deleted meanwhile (e.g. while a share was queued) is skipped, not an error.
          await this.db.run(
            `INSERT OR IGNORE INTO item_folders (item_id, folder_id, added_at)
             SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM folders WHERE id = ?)`,
            [id, fid, now, fid],
          );
        }
        for (const b of input.blobs ?? []) await this.insertBlob(id, b.kind, b.blob);
      });
      const item = await this.getItem(id);
      if (!item) throw new Error('Item was not saved');
      return item;
    });
  }

  updateItem(id: string, patch: ItemPatch): Promise<void> {
    return this.write(async () => {
      const sets: string[] = [];
      const params: SQLValue[] = [];
      const set = (col: string, value: SQLValue) => {
        sets.push(`${col} = ?`);
        params.push(value);
      };
      if (patch.title !== undefined) set('title', patch.title);
      if (patch.text !== undefined) set('body', patch.text);
      if (patch.type !== undefined) set('type', patch.type);
      if (patch.url !== undefined) {
        set('url', patch.url || null);
        set('url_key', patch.url ? normalizeUrl(patch.url) : null);
      }
      if (patch.source !== undefined) set('source', patch.source);
      if (patch.tags !== undefined) set('tags', JSON.stringify(patch.tags));
      if (patch.meta !== undefined) set('meta', JSON.stringify(patch.meta));
      if (patch.pinned !== undefined) set('pinned', patch.pinned ? 1 : 0);
      if (patch.sensitive !== undefined) set('sensitive', patch.sensitive ? 1 : 0);
      if (patch.filing !== undefined) set('filing', patch.filing);
      if (!sets.length) return;
      set('updated_at', this.deps.now());
      params.push(id);
      await this.db.run(`UPDATE items SET ${sets.join(', ')} WHERE id = ?`, params);
    });
  }

  /**
   * Replaces the item's folders, and optionally its filing mode in the same write.
   * With `onlyIfAuto`, nothing changes if the user has filed the item by hand
   * (the auto-filer must never overwrite a choice made while it was working).
   * Returns false when skipped.
   */
  setItemFolders(
    id: string,
    folderIds: string[],
    opts: { filing?: Item['filing']; onlyIfAuto?: boolean } = {},
  ): Promise<boolean> {
    return this.write(async () => {
      const unique = [...new Set(folderIds)];
      let applied = true;
      await this.db.transaction(async () => {
        if (opts.onlyIfAuto) {
          const row = await this.db.get<{ filing: string }>('SELECT filing FROM items WHERE id = ?', [id]);
          if (row?.filing !== 'auto') {
            applied = false;
            return;
          }
        }
        if (unique.length) {
          await this.db.run(
            `DELETE FROM item_folders WHERE item_id = ? AND folder_id NOT IN (${placeholders(unique.length)})`,
            [id, ...unique],
          );
        } else {
          await this.db.run('DELETE FROM item_folders WHERE item_id = ?', [id]);
        }
        const now = this.deps.now();
        for (const fid of unique) {
          // A folder deleted meanwhile (e.g. while a share was queued) is skipped, not an error.
          await this.db.run(
            `INSERT OR IGNORE INTO item_folders (item_id, folder_id, added_at)
             SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM folders WHERE id = ?)`,
            [id, fid, now, fid],
          );
        }
        await this.db.run('UPDATE items SET updated_at = ? WHERE id = ?', [now, id]);
        if (opts.filing) await this.db.run('UPDATE items SET filing = ? WHERE id = ?', [opts.filing, id]);
      });
      return applied;
    });
  }

  /** Deletes an auto-created folder only if it is still empty when the write runs. */
  deleteFolderIfEmpty(id: string): Promise<boolean> {
    return this.write(async () => {
      const used = await this.db.get<{ n: number }>(
        `SELECT (SELECT COUNT(*) FROM item_folders WHERE folder_id = ?) +
                (SELECT COUNT(*) FROM folders WHERE parent_id = ?) AS n`,
        [id, id],
      );
      if ((used?.n ?? 0) > 0) return false;
      const result = await this.db.run('DELETE FROM folders WHERE id = ?', [id]);
      return result.changes > 0;
    });
  }

  trashItems(ids: string[]): Promise<void> {
    if (!ids.length) return Promise.resolve();
    return this.write(async () => {
      await this.db.run(
        `UPDATE items SET trashed_at = ?, pinned = 0 WHERE id IN (${placeholders(ids.length)}) AND trashed_at IS NULL`,
        [this.deps.now(), ...ids],
      );
    });
  }

  restoreItems(ids: string[]): Promise<void> {
    if (!ids.length) return Promise.resolve();
    return this.write(async () => {
      await this.db.run(`UPDATE items SET trashed_at = NULL, updated_at = ? WHERE id IN (${placeholders(ids.length)})`, [
        this.deps.now(),
        ...ids,
      ]);
    });
  }

  /** Permanently deletes items and their files. */
  deleteItems(ids: string[]): Promise<void> {
    if (!ids.length) return Promise.resolve();
    return this.write(async () => {
      const ph = placeholders(ids.length);
      await this.db.transaction(async () => {
        await this.db.run(`DELETE FROM blob_parts WHERE item_id IN (${ph})`, ids);
        await this.db.run(`DELETE FROM blobs WHERE item_id IN (${ph})`, ids);
        await this.db.run(`DELETE FROM item_folders WHERE item_id IN (${ph})`, ids);
        await this.db.run(`DELETE FROM items WHERE id IN (${ph})`, ids);
      });
    });
  }

  /** Permanently deletes trashed items (older than `olderThan` ms ago, if given). Returns their ids. */
  async purgeTrash(olderThanMs?: number): Promise<string[]> {
    const cutoff = olderThanMs === undefined ? Number.MAX_SAFE_INTEGER : this.deps.now() - olderThanMs;
    const rows = await this.db.all<{ id: string }>(
      'SELECT id FROM items WHERE trashed_at IS NOT NULL AND trashed_at <= ?',
      [cutoff],
    );
    const ids = rows.map(r => r.id);
    await this.deleteItems(ids);
    return ids;
  }

  // ── Secrets & blobs ──────────────────────────────────────────────────────

  async getSecret(id: string): Promise<ItemSecret | null> {
    const row = await this.db.get<{ secret: string | null }>('SELECT secret FROM items WHERE id = ?', [id]);
    return row?.secret ? parseJson<ItemSecret | null>(row.secret, null) : null;
  }

  setSecret(id: string, secret: ItemSecret | null): Promise<void> {
    return this.write(async () => {
      await this.db.run('UPDATE items SET secret = ?, updated_at = ? WHERE id = ?', [
        secret ? JSON.stringify(secret) : null,
        this.deps.now(),
        id,
      ]);
    });
  }

  private async insertBlob(itemId: string, kind: BlobKind, blob: StoredBlob): Promise<void> {
    await this.db.run(
      `INSERT OR REPLACE INTO blobs (item_id, kind, mime, width, height, size, data) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [itemId, kind, blob.mime, blob.width ?? null, blob.height ?? null, blob.data.length, blob.data],
    );
  }

  putBlob(itemId: string, kind: BlobKind, blob: StoredBlob): Promise<void> {
    return this.write(async () => {
      await this.db.transaction(async () => {
        await this.insertBlob(itemId, kind, blob);
        const col = kind === 'thumb' ? 'has_thumb' : 'has_blob';
        await this.db.run(`UPDATE items SET ${col} = 1 WHERE id = ?`, [itemId]);
      });
    });
  }

  /**
   * Stores a big file piece by piece, reading the next piece only when the last
   * one is saved, so the whole file is never in memory. Replaces any earlier copy.
   */
  putBlobParts(
    itemId: string,
    kind: BlobKind,
    info: { mime: string; width?: number; height?: number },
    parts: AsyncIterable<Uint8Array>,
  ): Promise<number> {
    return this.write(async () => {
      let size = 0;
      await this.db.transaction(async () => {
        await this.db.run('DELETE FROM blob_parts WHERE item_id = ? AND kind = ?', [itemId, kind]);
        let seq = 0;
        for await (const part of parts) {
          if (!part.length) continue;
          await this.db.run('INSERT INTO blob_parts (item_id, kind, seq, data) VALUES (?, ?, ?, ?)', [itemId, kind, seq++, part]);
          size += part.length;
        }
        await this.db.run(
          'INSERT OR REPLACE INTO blobs (item_id, kind, mime, width, height, size, data) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [itemId, kind, info.mime, info.width ?? null, info.height ?? null, size, new Uint8Array(0)],
        );
        const col = kind === 'thumb' ? 'has_thumb' : 'has_blob';
        await this.db.run(`UPDATE items SET ${col} = 1 WHERE id = ?`, [itemId]);
      });
      return size;
    });
  }

  async getBlobInfo(itemId: string, kind: BlobKind): Promise<{ mime: string; size: number } | null> {
    return this.db.get<{ mime: string; size: number }>('SELECT mime, size FROM blobs WHERE item_id = ? AND kind = ?', [
      itemId,
      kind,
    ]);
  }

  /** Hands a stored file to `onPart` one piece at a time (small files arrive as one piece). */
  async readBlobParts(itemId: string, kind: BlobKind, onPart: (bytes: Uint8Array) => void | Promise<void>): Promise<boolean> {
    const row = await this.db.get<{ data: Uint8Array; size: number }>('SELECT data, size FROM blobs WHERE item_id = ? AND kind = ?', [
      itemId,
      kind,
    ]);
    if (!row) return false;
    if (row.data.length || !row.size) {
      await onPart(row.data);
      return true;
    }
    for (let seq = 0; ; seq++) {
      const part = await this.db.get<{ data: Uint8Array }>('SELECT data FROM blob_parts WHERE item_id = ? AND kind = ? AND seq = ?', [
        itemId,
        kind,
        seq,
      ]);
      if (!part) break;
      await onPart(part.data);
    }
    return true;
  }

  /** The whole file in memory. Fine for photos and thumbnails; big files should use `readBlobParts`. */
  async getBlob(itemId: string, kind: BlobKind): Promise<StoredBlob | null> {
    const row = await this.db.get<{ mime: string; width: number | null; height: number | null; data: Uint8Array; size: number }>(
      'SELECT mime, width, height, data, size FROM blobs WHERE item_id = ? AND kind = ?',
      [itemId, kind],
    );
    if (!row) return null;
    let data = row.data;
    if (!data.length && row.size) {
      data = new Uint8Array(row.size);
      let offset = 0;
      await this.readBlobParts(itemId, kind, part => {
        data.set(part, offset);
        offset += part.length;
      });
    }
    return { mime: row.mime, data, width: row.width ?? undefined, height: row.height ?? undefined };
  }

  // ── Bills & subscriptions ────────────────────────────────────────────────

  async listBills(): Promise<Bill[]> {
    const rows = await this.db.all<BillRow>('SELECT * FROM bills ORDER BY due_at, created_at');
    return rows.map(toBill);
  }

  async getBill(id: string): Promise<Bill | null> {
    const row = await this.db.get<BillRow>('SELECT * FROM bills WHERE id = ?', [id]);
    return row ? toBill(row) : null;
  }

  createBill(input: NewBillInput): Promise<Bill> {
    return this.write(async () => {
      const now = this.deps.now();
      const id = input.id ?? this.deps.newId();
      await this.db.run(
        `INSERT INTO bills (id, kind, name, service, emoji, amount, currency, cycle, due_at, anchor_day, remind_days,
                            autopay, card_item_id, interval_days, min_due, pay_method, note, ended, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          input.kind,
          input.name.trim() || 'Untitled',
          input.service ?? null,
          input.emoji,
          input.amount ?? null,
          input.currency,
          input.cycle,
          input.dueAt,
          input.anchorDay,
          input.remindDays,
          input.autopay ? 1 : 0,
          input.cardItemId ?? null,
          input.intervalDays ?? null,
          input.minDue ?? null,
          input.payMethod ?? null,
          input.note,
          input.ended ? 1 : 0,
          now,
          now,
        ],
      );
      const bill = await this.getBill(id);
      if (!bill) throw new Error('Bill was not saved');
      return bill;
    });
  }

  updateBill(id: string, patch: BillPatch): Promise<void> {
    return this.write(async () => {
      const cols: Record<keyof BillPatch, string> = {
        kind: 'kind',
        name: 'name',
        service: 'service',
        emoji: 'emoji',
        amount: 'amount',
        currency: 'currency',
        cycle: 'cycle',
        dueAt: 'due_at',
        anchorDay: 'anchor_day',
        remindDays: 'remind_days',
        autopay: 'autopay',
        cardItemId: 'card_item_id',
        intervalDays: 'interval_days',
        minDue: 'min_due',
        payMethod: 'pay_method',
        note: 'note',
        ended: 'ended',
      };
      const sets: string[] = [];
      const params: SQLValue[] = [];
      for (const key of Object.keys(cols) as (keyof BillPatch)[]) {
        if (!(key in patch)) continue;
        let v = patch[key] as unknown;
        if (typeof v === 'boolean') v = v ? 1 : 0;
        if (key === 'name') v = String(v ?? '').trim() || 'Untitled';
        sets.push(`${cols[key]} = ?`);
        params.push((v ?? null) as SQLValue);
      }
      if (!sets.length) return;
      sets.push('updated_at = ?');
      params.push(this.deps.now(), id);
      await this.db.run(`UPDATE bills SET ${sets.join(', ')} WHERE id = ?`, params);
    });
  }

  deleteBill(id: string): Promise<void> {
    return this.write(async () => {
      await this.db.transaction(async () => {
        await this.db.run('DELETE FROM bill_payments WHERE bill_id = ?', [id]);
        // Money already spent stays in spending; it just isn't tied to the bill any more.
        await this.db.run('UPDATE money_entries SET bill_id = NULL, bill_due_at = NULL WHERE bill_id = ?', [id]);
        await this.db.run('DELETE FROM bills WHERE id = ?', [id]);
      });
    });
  }

  /**
   * Records payments and moves the bill to its next due date in one step.
   * `nextDueAt` null means the bill is finished (a one-off bill or trial).
   */
  recordPayments(billId: string, payments: Omit<BillPayment, 'billId'>[], nextDueAt: number | null): Promise<void> {
    return this.write(async () => {
      await this.db.transaction(async () => {
        for (const p of payments) {
          await this.db.run(
            'INSERT OR REPLACE INTO bill_payments (bill_id, due_at, paid_at, amount, auto) VALUES (?, ?, ?, ?, ?)',
            [billId, p.dueAt, p.paidAt, p.amount ?? null, p.auto ? 1 : 0],
          );
        }
        const last = payments.length ? Math.max(...payments.map(p => p.paidAt)) : null;
        await this.db.run(
          `UPDATE bills SET due_at = COALESCE(?, due_at), ended = CASE WHEN ? IS NULL THEN 1 ELSE ended END,
             last_paid_at = COALESCE(?, last_paid_at), updated_at = ? WHERE id = ?`,
          [nextDueAt, nextDueAt, last, this.deps.now(), billId],
        );
      });
    });
  }

  /** Undoes the most recent payment: the bill goes back to that due date. Returns false when there is none. */
  undoLastPayment(billId: string): Promise<boolean> {
    return this.write(async () => {
      const last = await this.db.get<PaymentRow>(
        'SELECT * FROM bill_payments WHERE bill_id = ? ORDER BY due_at DESC LIMIT 1',
        [billId],
      );
      if (!last) return false;
      await this.db.transaction(async () => {
        await this.db.run('DELETE FROM bill_payments WHERE bill_id = ? AND due_at = ?', [billId, last.due_at]);
        // The payment that closed that due date goes too; part payments made earlier stay.
        await this.db.run(
          "DELETE FROM money_entries WHERE bill_id = ? AND bill_due_at = ? AND source IN ('bill', 'auto')",
          [billId, last.due_at],
        );
        const prev = await this.db.get<{ paid_at: number | null }>(
          'SELECT MAX(paid_at) AS paid_at FROM bill_payments WHERE bill_id = ?',
          [billId],
        );
        await this.db.run('UPDATE bills SET due_at = ?, ended = 0, last_paid_at = ?, updated_at = ? WHERE id = ?', [
          last.due_at,
          prev?.paid_at ?? null,
          this.deps.now(),
          billId,
        ]);
      });
      return true;
    });
  }

  async listPayments(billId?: string, limit = 50): Promise<BillPayment[]> {
    const rows = billId
      ? await this.db.all<PaymentRow>('SELECT * FROM bill_payments WHERE bill_id = ? ORDER BY due_at DESC LIMIT ?', [billId, limit])
      : await this.db.all<PaymentRow>('SELECT * FROM bill_payments ORDER BY paid_at DESC LIMIT ?', [limit]);
    return rows.map(toPayment);
  }

  // ── Money ────────────────────────────────────────────────────────────────

  async listMoney(): Promise<MoneyEntry[]> {
    const rows = await this.db.all<MoneyRow>('SELECT * FROM money_entries ORDER BY at DESC, created_at DESC');
    return rows.map(toMoney);
  }

  private async insertMoney(input: NewMoneyInput): Promise<string> {
    const now = this.deps.now();
    const id = input.id ?? this.deps.newId();
    await this.db.run(
      `INSERT INTO money_entries (id, kind, amount, currency, category, method, card_item_id, bill_id, bill_due_at,
         person, settled_at, note, at, source, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.kind,
        Math.abs(input.amount),
        input.currency,
        input.category,
        input.method,
        input.cardItemId ?? null,
        input.billId ?? null,
        input.billDueAt ?? null,
        input.person?.trim() || null,
        input.settledAt ?? null,
        input.note,
        input.at,
        input.source,
        now,
        now,
      ],
    );
    return id;
  }

  addMoney(inputs: NewMoneyInput[]): Promise<string[]> {
    return this.write(async () => {
      const ids: string[] = [];
      await this.db.transaction(async () => {
        for (const input of inputs) ids.push(await this.insertMoney(input));
      });
      return ids;
    });
  }

  updateMoney(id: string, patch: MoneyPatch): Promise<void> {
    return this.write(async () => {
      const sets: string[] = [];
      const params: SQLValue[] = [];
      for (const key of Object.keys(MONEY_COLS) as (keyof MoneyPatch)[]) {
        if (!(key in patch)) continue;
        let v = patch[key] as unknown;
        if (key === 'amount') v = Math.abs(Number(v));
        if (key === 'person') v = String(v ?? '').trim() || null;
        sets.push(`${MONEY_COLS[key]} = ?`);
        params.push((v ?? null) as SQLValue);
      }
      if (!sets.length) return;
      sets.push('updated_at = ?');
      params.push(this.deps.now(), id);
      await this.db.run(`UPDATE money_entries SET ${sets.join(', ')} WHERE id = ?`, params);
    });
  }

  deleteMoney(ids: string[]): Promise<void> {
    if (!ids.length) return Promise.resolve();
    return this.write(async () => {
      await this.db.run(`DELETE FROM money_entries WHERE id IN (${placeholders(ids.length)})`, ids);
    });
  }

  /**
   * A payment towards a bill: the money entry, and when it settles the due date,
   * the bill moves on (one transaction, so the two never disagree).
   */
  payBill(entry: NewMoneyInput, settle: { dueAt: number; amount?: number; nextDueAt: number | null } | null): Promise<void> {
    return this.write(async () => {
      await this.db.transaction(async () => {
        await this.insertMoney(entry);
        if (!settle || !entry.billId) return;
        await this.db.run(
          'INSERT OR REPLACE INTO bill_payments (bill_id, due_at, paid_at, amount, auto) VALUES (?, ?, ?, ?, 0)',
          [entry.billId, settle.dueAt, entry.at, settle.amount ?? null],
        );
        await this.db.run(
          `UPDATE bills SET due_at = COALESCE(?, due_at), ended = CASE WHEN ? IS NULL THEN 1 ELSE ended END,
             last_paid_at = ?, updated_at = ? WHERE id = ?`,
          [settle.nextDueAt, settle.nextDueAt, entry.at, this.deps.now(), entry.billId],
        );
      });
    });
  }

  // ── Birthdays & anniversaries ────────────────────────────────────────────

  async listOccasions(): Promise<Occasion[]> {
    const rows = await this.db.all<OccasionRow>('SELECT * FROM occasions ORDER BY month, day, name');
    return rows.map(toOccasion);
  }

  addOccasions(inputs: NewOccasionInput[]): Promise<number> {
    return this.write(async () => {
      let added = 0;
      await this.db.transaction(async () => {
        for (const o of inputs) {
          // The same person and date twice (a contacts file imported again) is skipped.
          const twin = await this.db.get<{ id: string }>(
            'SELECT id FROM occasions WHERE lower(name) = lower(?) AND kind = ? AND month = ? AND day = ?',
            [o.name.trim(), o.kind, o.month, o.day],
          );
          if (twin) continue;
          const now = this.deps.now();
          await this.db.run(
            `INSERT INTO occasions (id, kind, name, month, day, year, remind_days, note, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [o.id ?? this.deps.newId(), o.kind, o.name.trim() || 'Someone', o.month, o.day, o.year ?? null, o.remindDays, o.note, now, now],
          );
          added++;
        }
      });
      return added;
    });
  }

  updateOccasion(id: string, patch: OccasionPatch): Promise<void> {
    return this.write(async () => {
      const sets: string[] = [];
      const params: SQLValue[] = [];
      for (const key of Object.keys(OCCASION_COLS) as (keyof OccasionPatch)[]) {
        if (!(key in patch)) continue;
        let v = patch[key] as unknown;
        if (key === 'name') v = String(v ?? '').trim() || 'Someone';
        sets.push(`${OCCASION_COLS[key]} = ?`);
        params.push((v ?? null) as SQLValue);
      }
      if (!sets.length) return;
      sets.push('updated_at = ?');
      params.push(this.deps.now(), id);
      await this.db.run(`UPDATE occasions SET ${sets.join(', ')} WHERE id = ?`, params);
    });
  }

  deleteOccasion(id: string): Promise<void> {
    return this.write(async () => {
      await this.db.run('DELETE FROM occasions WHERE id = ?', [id]);
    });
  }

  // ── Settings & metadata ──────────────────────────────────────────────────

  async getSettings(): Promise<VaultSettings> {
    const rows = await this.db.all<{ key: string; value: string }>('SELECT key, value FROM settings');
    const stored: Record<string, unknown> = {};
    for (const r of rows) stored[r.key] = parseJson<unknown>(r.value, undefined);
    const out = { ...DEFAULT_SETTINGS };
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof VaultSettings)[]) {
      const v = stored[key];
      if (typeof v === typeof DEFAULT_SETTINGS[key]) (out as Record<string, unknown>)[key] = v;
    }
    return out;
  }

  saveSettings(settings: Partial<VaultSettings>): Promise<void> {
    return this.write(async () => {
      await this.db.transaction(async () => {
        for (const [key, value] of Object.entries(settings)) {
          await this.db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, JSON.stringify(value)]);
        }
      });
    });
  }

  async getMeta(key: string): Promise<string | null> {
    const row = await this.db.get<{ value: string }>('SELECT value FROM vault_meta WHERE key = ?', [key]);
    return row?.value ?? null;
  }

  setMeta(key: string, value: string): Promise<void> {
    return this.write(async () => {
      await this.db.run('INSERT OR REPLACE INTO vault_meta (key, value) VALUES (?, ?)', [key, value]);
    });
  }

  async stats(): Promise<{ items: number; folders: number; files: number; bytes: number }> {
    const items = await this.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM items WHERE trashed_at IS NULL');
    const folders = await this.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM folders');
    const blobs = await this.db.get<{ n: number; bytes: number | null }>(
      "SELECT COUNT(*) AS n, SUM(size) AS bytes FROM blobs WHERE kind = 'original'",
    );
    return { items: items?.n ?? 0, folders: folders?.n ?? 0, files: blobs?.n ?? 0, bytes: blobs?.bytes ?? 0 };
  }
}
