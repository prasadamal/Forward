import { SQLDatabase } from './types';
import { SCHEMA_VERSION } from './schema';
import { bytesToHex, utf8Encode } from '../utils/encoding';

/**
 * Encrypted backups.
 *
 * A backup is a complete SQLCipher database encrypted with a password the user
 * chooses (PBKDF2-HMAC-SHA512, 256k rounds), produced natively by
 * `sqlcipher_export`. The file can be kept anywhere (Files, Drive, a laptop);
 * without the password it is unreadable. Restoring merges it into the current
 * vault, so it also works for moving to a new phone.
 */

export const BACKUP_EXTENSION = 'forward';
export const MIN_BACKUP_PASSWORD = 8;

export class WrongBackupPasswordError extends Error {
  constructor() {
    super('Wrong password, or this file is not an Adukku backup.');
    this.name = 'WrongBackupPasswordError';
  }
}

/** The chosen file is a backup this version of Adukku can't read, whatever the password. */
export class BackupFormatError extends Error {
  constructor(public readonly kind: 'phone-on-web' | 'web-on-phone' | 'not-a-backup') {
    super(
      kind === 'phone-on-web'
        ? 'This is a backup from the Adukku phone app (a .forward file). The web version can’t open phone backups yet, so restore it in the phone app. Backups made here end in .adukku.'
        : kind === 'web-on-phone'
          ? 'This is a backup from Adukku on the web (a .adukku file). The phone app can’t open web backups yet, so restore it at ariyoo.app/adukku. Phone backups end in .forward.'
          : 'This file isn’t an Adukku backup. Backups made on the web end in .adukku.',
    );
    this.name = 'BackupFormatError';
  }
}

export function backupPassphrase(password: string): string {
  let normalized = password;
  try {
    normalized = password.normalize('NFKC');
  } catch {
    // keep as-is
  }
  return bytesToHex(utf8Encode(normalized));
}

function quotePath(path: string): string {
  let plain = path;
  if (path.startsWith('file://')) {
    plain = path.slice('file://'.length);
    try {
      // The address of "My backup.forward" ends in "My%20backup.forward"; the database wants the real name.
      plain = decodeURIComponent(plain);
    } catch {
      // not an encoded address: use it as it is
    }
  }
  return `'${plain.replace(/'/g, "''")}'`;
}

/** Writes an encrypted copy of the whole vault to `destPath` (a file path or file:// URI that doesn't exist yet). */
export async function exportBackup(db: SQLDatabase, password: string, destPath: string): Promise<void> {
  if (password.length < MIN_BACKUP_PASSWORD) {
    throw new Error(`Use at least ${MIN_BACKUP_PASSWORD} characters for the backup password.`);
  }
  await db.exec(`ATTACH DATABASE ${quotePath(destPath)} AS backup KEY '${backupPassphrase(password)}';`);
  try {
    await db.exec(`SELECT sqlcipher_export('backup');`);
    await db.exec(`PRAGMA backup.user_version = ${SCHEMA_VERSION};`);
  } finally {
    await db.exec('DETACH DATABASE backup;');
  }
}

export interface MergeResult {
  items: number;
  folders: number;
  bills: number;
}

interface FolderRow {
  id: string;
  parent_id: string | null;
  name: string;
}

/**
 * Merges data from an attached database (`schema`) into main. Folders with the
 * same name in the same place are merged rather than duplicated; items keep
 * their ids, so restoring the same backup twice changes nothing.
 */
export async function mergeFromAttached(db: SQLDatabase, schema: string, now: number): Promise<MergeResult> {
  let folders = 0;
  let items = 0;
  let bills = 0;
  await db.transaction(async () => {
    await db.exec('PRAGMA defer_foreign_keys = ON;');

    const existing = await db.all<FolderRow & { smart_key?: string | null }>('SELECT id, parent_id, name, smart_key FROM main.folders');
    const existingIds = new Set(existing.map(f => f.id));
    const incoming = await db.all<FolderRow & Record<string, unknown>>(
      `SELECT id, parent_id, name, emoji, color, keywords, auto, smart_key, created_at, updated_at FROM ${schema}.folders`,
    );
    const incomingIds = new Set(incoming.map(f => f.id));
    const idMap = new Map<string, string>();

    // Parents before children.
    const byParent = new Map<string | null, typeof incoming>();
    for (const f of incoming) {
      const parent = f.parent_id && incomingIds.has(f.parent_id) ? f.parent_id : null;
      byParent.set(parent, [...(byParent.get(parent) ?? []), f]);
    }
    const queue: (string | null)[] = [null];
    const visited = new Set<string>();
    while (queue.length) {
      const parentKey = queue.shift()!;
      for (const f of byParent.get(parentKey) ?? []) {
        if (visited.has(f.id)) continue;
        visited.add(f.id);
        queue.push(f.id);
        const mappedParent = parentKey === null ? null : idMap.get(parentKey) ?? null;
        if (existingIds.has(f.id)) {
          idMap.set(f.id, f.id);
          continue;
        }
        // A smart folder ("place:bangalore") is the same folder wherever the user moved it.
        const smartKey = (f.smart_key as string | null) ?? null;
        const twin =
          (smartKey ? existing.find(e => e.smart_key === smartKey) : undefined) ??
          existing.find(
            e => (e.parent_id ?? null) === mappedParent && e.name.trim().toLowerCase() === String(f.name).trim().toLowerCase(),
          );
        if (twin) {
          idMap.set(f.id, twin.id);
          continue;
        }
        await db.run(
          `INSERT INTO main.folders (id, parent_id, name, emoji, color, keywords, auto, smart_key, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            f.id,
            mappedParent,
            f.name,
            String(f.emoji ?? '📁'),
            String(f.color ?? '#7C6FE0'),
            String(f.keywords ?? '[]'),
            Number(f.auto ?? 0),
            (f.smart_key as string | null) ?? null,
            Number(f.created_at ?? now),
            Number(f.updated_at ?? now),
          ],
        );
        existing.push({ id: f.id, parent_id: mappedParent, name: f.name, smart_key: smartKey });
        existingIds.add(f.id);
        idMap.set(f.id, f.id);
        folders++;
      }
    }

    const before = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM main.items');
    await db.exec(
      `INSERT OR IGNORE INTO main.items (id, type, title, body, url, url_key, source, tags, meta, secret, pinned, sensitive,
         filing, has_thumb, has_blob, created_at, updated_at, trashed_at)
       SELECT id, type, title, body, url, url_key, source, tags, meta, secret, pinned, sensitive,
         filing, has_thumb, has_blob, created_at, updated_at, trashed_at FROM ${schema}.items;`,
    );
    const after = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM main.items');
    items = (after?.n ?? 0) - (before?.n ?? 0);

    const memberships = await db.all<{ item_id: string; folder_id: string; added_at: number }>(
      `SELECT item_id, folder_id, added_at FROM ${schema}.item_folders`,
    );
    for (const m of memberships) {
      const folderId = idMap.get(m.folder_id);
      if (!folderId) continue;
      await db.run(
        `INSERT OR IGNORE INTO main.item_folders (item_id, folder_id, added_at)
         SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM main.items WHERE id = ?)`,
        [m.item_id, folderId, m.added_at ?? now, m.item_id],
      );
    }

    await db.exec(
      `INSERT OR IGNORE INTO main.blobs (item_id, kind, mime, width, height, size, data)
       SELECT item_id, kind, mime, width, height, size, data FROM ${schema}.blobs
       WHERE item_id IN (SELECT id FROM main.items);`,
    );
    // Items that existed already may have gained a thumbnail or file from the backup.
    await db.exec(
      `UPDATE main.items SET
         has_thumb = EXISTS (SELECT 1 FROM main.blobs b WHERE b.item_id = main.items.id AND b.kind = 'thumb'),
         has_blob = EXISTS (SELECT 1 FROM main.blobs b WHERE b.item_id = main.items.id AND b.kind = 'original')
       WHERE id IN (SELECT item_id FROM ${schema}.blobs);`,
    );

    // Big files' pieces arrived in schema v3.
    const hasParts = await db.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM ${schema}.sqlite_master WHERE type = 'table' AND name = 'blob_parts'`,
    );
    if (hasParts?.n) {
      await db.exec(
        `INSERT OR IGNORE INTO main.blob_parts (item_id, kind, seq, data)
         SELECT item_id, kind, seq, data FROM ${schema}.blob_parts
         WHERE item_id IN (SELECT id FROM main.items);`,
      );
    }

    // Bills arrived in schema v2; older backups simply don't have them.
    const hasBills = await db.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM ${schema}.sqlite_master WHERE type = 'table' AND name = 'bills'`,
    );
    if (hasBills?.n) {
      const beforeBills = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM main.bills');
      await db.exec(
        `INSERT OR IGNORE INTO main.bills (id, kind, name, service, emoji, amount, currency, cycle, due_at, anchor_day,
           remind_days, autopay, card_item_id, note, ended, last_paid_at, created_at, updated_at)
         SELECT id, kind, name, service, emoji, amount, currency, cycle, due_at, anchor_day,
           remind_days, autopay, card_item_id, note, ended, last_paid_at, created_at, updated_at FROM ${schema}.bills;
         INSERT OR IGNORE INTO main.bill_payments (bill_id, due_at, paid_at, amount, auto)
         SELECT bill_id, due_at, paid_at, amount, auto FROM ${schema}.bill_payments
         WHERE bill_id IN (SELECT id FROM main.bills);`,
      );
      const afterBills = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM main.bills');
      bills = (afterBills?.n ?? 0) - (beforeBills?.n ?? 0);
    }

    // Schema v4: bill cycles, money and birthdays.
    const hasMoney = await db.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM ${schema}.sqlite_master WHERE type = 'table' AND name = 'money_entries'`,
    );
    if (hasMoney?.n && hasBills?.n) {
      await db.exec(
        `UPDATE main.bills SET
           interval_days = (SELECT b.interval_days FROM ${schema}.bills b WHERE b.id = main.bills.id),
           min_due = (SELECT b.min_due FROM ${schema}.bills b WHERE b.id = main.bills.id),
           pay_method = (SELECT b.pay_method FROM ${schema}.bills b WHERE b.id = main.bills.id)
         WHERE interval_days IS NULL AND min_due IS NULL AND pay_method IS NULL
           AND id IN (SELECT id FROM ${schema}.bills);`,
      );
    }
    if (hasMoney?.n) {
      await db.exec(
        `INSERT OR IGNORE INTO main.money_entries (id, kind, amount, currency, category, method, card_item_id, bill_id,
           bill_due_at, person, settled_at, note, at, source, created_at, updated_at)
         SELECT id, kind, amount, currency, category, method, card_item_id, bill_id,
           bill_due_at, person, settled_at, note, at, source, created_at, updated_at FROM ${schema}.money_entries;`,
      );
    }
    const hasOccasions = await db.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM ${schema}.sqlite_master WHERE type = 'table' AND name = 'occasions'`,
    );
    if (hasOccasions?.n) {
      await db.exec(
        `INSERT OR IGNORE INTO main.occasions (id, kind, name, month, day, year, remind_days, note, created_at, updated_at)
         SELECT id, kind, name, month, day, year, remind_days, note, created_at, updated_at FROM ${schema}.occasions;`,
      );
    }
  });
  return { items, folders, bills };
}

/** Restores an encrypted backup file into the open vault. */
export async function importBackup(db: SQLDatabase, password: string, srcPath: string, now: number): Promise<MergeResult> {
  try {
    await db.exec(`ATTACH DATABASE ${quotePath(srcPath)} AS bk KEY '${backupPassphrase(password)}';`);
  } catch (e) {
    // SQLCipher reads the first page while attaching, so a wrong key fails here.
    if (/not a database|NOTADB|encrypted/i.test(String(e instanceof Error ? e.message : e))) throw new WrongBackupPasswordError();
    throw e;
  }
  try {
    try {
      await db.get('SELECT count(*) AS n FROM bk.sqlite_master');
    } catch {
      throw new WrongBackupPasswordError();
    }
    const version = await db.get<{ user_version: number }>('PRAGMA bk.user_version;');
    const v = version?.user_version ?? 0;
    if (v === 0) throw new WrongBackupPasswordError();
    if (v > SCHEMA_VERSION) throw new Error('This backup was made by a newer version of Adukku. Update the app first.');
    return await mergeFromAttached(db, 'bk', now);
  } finally {
    await db.exec('DETACH DATABASE bk;').catch(() => undefined);
  }
}
