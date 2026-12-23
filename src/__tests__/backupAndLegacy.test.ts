import { SqlJsDatabase } from '../testing/sqljsDatabase';
import { configureConnection, migrate } from '../db/schema';
import { VaultRepository } from '../db/repository';
import { backupPassphrase, exportBackup, importBackup, mergeFromAttached, WrongBackupPasswordError } from '../db/backup';
import { importLegacyData, LEGACY_STORAGE_KEY, LegacyStorage } from '../db/legacyImport';

let seq = 0;
const deps = () => ({ newId: () => `id${++seq}`, now: () => 5_000 });

async function freshRepo() {
  const db = await SqlJsDatabase.create();
  await configureConnection(db);
  await migrate(db);
  return { db, repo: new VaultRepository(db, deps()) };
}

describe('backup merge', () => {
  it('merges bills and their payments, once', async () => {
    const { db, repo } = await freshRepo();
    await db.exec("ATTACH DATABASE ':memory:' AS bk");
    const bkSql = (await db.all<{ sql: string }>(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND sql IS NOT NULL",
    )).map(r => r.sql.replace(/CREATE TABLE (IF NOT EXISTS )?(\w+)/, 'CREATE TABLE bk.$2'));
    for (const sql of bkSql) await db.exec(sql);
    await db.exec(`
      INSERT INTO bk.bills (id, kind, name, cycle, due_at, anchor_day, created_at, updated_at)
        VALUES ('b1', 'subscription', 'Netflix', 'monthly', 100, 5, 1, 1);
      INSERT INTO bk.bill_payments (bill_id, due_at, paid_at) VALUES ('b1', 50, 60);
    `);
    expect(await mergeFromAttached(db, 'bk', 9)).toEqual({ items: 0, folders: 0, bills: 1 });
    expect((await repo.listBills()).map(b => b.name)).toEqual(['Netflix']);
    expect(await repo.listPayments()).toEqual([{ billId: 'b1', dueAt: 50, paidAt: 60, amount: undefined, auto: false }]);
    expect(await mergeFromAttached(db, 'bk', 9)).toEqual({ items: 0, folders: 0, bills: 0 });
    await db.close();
  });

  it('restores a backup made before bills existed', async () => {
    const { db } = await freshRepo();
    await db.exec("ATTACH DATABASE ':memory:' AS bk");
    const v1Tables = (await db.all<{ sql: string; name: string }>(
      "SELECT sql, name FROM sqlite_master WHERE type = 'table' AND sql IS NOT NULL AND name NOT LIKE 'bill%'",
    )).map(r => r.sql.replace(/CREATE TABLE (IF NOT EXISTS )?(\w+)/, 'CREATE TABLE bk.$2'));
    for (const sql of v1Tables) await db.exec(sql);
    await db.exec("INSERT INTO bk.items (id, type, title, source, created_at, updated_at) VALUES ('old', 'note', 'Old note', 'manual', 1, 1)");
    expect(await mergeFromAttached(db, 'bk', 9)).toEqual({ items: 1, folders: 0, bills: 0 });
    await db.close();
  });

  it('restores money, part payments and birthdays (schema v4)', async () => {
    const { db } = await freshRepo();
    await db.exec("ATTACH DATABASE ':memory:' AS bk");
    const all = (await db.all<{ sql: string }>("SELECT sql FROM sqlite_master WHERE type = 'table' AND sql IS NOT NULL")).map(r =>
      r.sql.replace(/CREATE TABLE (IF NOT EXISTS )?(\w+)/, 'CREATE TABLE bk.$2'),
    );
    for (const sql of all) await db.exec(sql);
    await db.exec(`
      INSERT INTO bk.bills (id, kind, name, emoji, amount, currency, cycle, due_at, anchor_day, remind_days, autopay, note, ended,
        created_at, updated_at, interval_days, min_due, pay_method)
        VALUES ('b1', 'card', 'HDFC', '💳', 14000, 'INR', 'days', 100, 5, 3, 0, '', 0, 1, 1, 84, 700, 'upi');
      INSERT INTO bk.money_entries (id, kind, amount, currency, category, method, bill_id, bill_due_at, note, at, source, created_at, updated_at)
        VALUES ('m1', 'cardpay', 4000, 'INR', 'card-bill', 'upi', 'b1', 100, '', 50, 'part', 1, 1);
      INSERT INTO bk.occasions (id, kind, name, month, day, remind_days, note, created_at, updated_at)
        VALUES ('o1', 'birthday', 'Amma', 11, 14, 1, '', 1, 1);
    `);
    await mergeFromAttached(db, 'bk', 9);
    expect(await db.get('SELECT interval_days, min_due, pay_method FROM main.bills WHERE id = ?', ['b1'])).toEqual({
      interval_days: 84,
      min_due: 700,
      pay_method: 'upi',
    });
    expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM main.money_entries'))?.n).toBe(1);
    expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM main.occasions'))?.n).toBe(1);
    // A second restore changes nothing.
    await mergeFromAttached(db, 'bk', 9);
    expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM main.money_entries'))?.n).toBe(1);
    await db.close();
  });

  it('merges an attached vault, matching folders by name and place', async () => {
    const { db, repo } = await freshRepo();
    // Existing vault: Bangalore › Food, with one item.
    const blr = await repo.createFolder({ parentId: null, name: 'Bangalore' });
    const food = await repo.createFolder({ parentId: blr.id, name: 'Food' });
    await repo.createItem({ type: 'note', title: 'mine', source: 'manual', folderIds: [food.id] });

    // Backup (attached as "bk"): bangalore › food › cafes, Goa, with items and a blob.
    await db.exec("ATTACH DATABASE ':memory:' AS bk");
    const bkSql = (await db.all<{ sql: string }>(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND sql IS NOT NULL",
    )).map(r => r.sql.replace(/CREATE TABLE (IF NOT EXISTS )?(\w+)/, 'CREATE TABLE bk.$2'));
    for (const sql of bkSql) await db.exec(sql);
    await db.exec(`
      INSERT INTO bk.folders (id, parent_id, name, created_at, updated_at) VALUES
        ('b-food', 'b-blr', 'food', 1, 1),
        ('b-blr', NULL, 'bangalore', 1, 1),
        ('b-cafes', 'b-food', 'Cafes', 1, 1),
        ('b-goa', NULL, 'Goa', 1, 1);
      INSERT INTO bk.items (id, type, title, source, created_at, updated_at) VALUES
        ('i1', 'link', 'Third wave', 'web', 1, 1),
        ('i2', 'image', 'meme', 'shared', 1, 1);
      INSERT INTO bk.item_folders (item_id, folder_id, added_at) VALUES
        ('i1', 'b-cafes', 1), ('i1', 'b-food', 1), ('i2', 'b-goa', 1);
      INSERT INTO bk.blobs (item_id, kind, mime, size, data) VALUES ('i2', 'original', 'image/png', 3, x'010203');
    `);

    const result = await mergeFromAttached(db, 'bk', 9);
    expect(result).toEqual({ items: 2, folders: 2, bills: 0 });

    const folders = await repo.listFolders();
    const names = folders.map(f => `${f.name}<${folders.find(p => p.id === f.parentId)?.name ?? ''}`).sort();
    expect(names).toEqual(['Bangalore<', 'Cafes<Food', 'Food<Bangalore', 'Goa<']);
    const i1 = await repo.getItem('i1');
    expect(i1?.folderIds.sort()).toEqual(['b-cafes', food.id].sort());
    expect((await repo.getBlob('i2', 'original'))?.data).toEqual(new Uint8Array([1, 2, 3]));

    // Restoring the same backup again changes nothing.
    expect(await mergeFromAttached(db, 'bk', 9)).toEqual({ items: 0, folders: 0, bills: 0 });
    await db.close();
  });

  it('knows a folder it made by itself wherever it was moved, and takes over missing pictures', async () => {
    const { db, repo } = await freshRepo();
    const trips = await repo.createFolder({ parentId: null, name: 'Trips' });
    const goa = await repo.createFolder({ parentId: trips.id, name: 'Goa 2026', auto: true, smartKey: 'place:goa' });
    const old = await repo.createItem({ id: 'i1', type: 'link', title: 'Beach shack', source: 'web' });
    expect(old.hasThumb).toBe(false);

    await db.exec("ATTACH DATABASE ':memory:' AS bk");
    const bkSql = (await db.all<{ sql: string }>(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND sql IS NOT NULL",
    )).map(r => r.sql.replace(/CREATE TABLE (IF NOT EXISTS )?(\w+)/, 'CREATE TABLE bk.$2'));
    for (const sql of bkSql) await db.exec(sql);
    await db.exec(`
      INSERT INTO bk.folders (id, parent_id, name, auto, smart_key, created_at, updated_at) VALUES ('b-goa', NULL, 'Goa', 1, 'place:goa', 1, 1);
      INSERT INTO bk.items (id, type, title, source, has_thumb, created_at, updated_at) VALUES
        ('i1', 'link', 'Beach shack', 'web', 1, 1, 1), ('i2', 'link', 'Ferry times', 'web', 0, 1, 1);
      INSERT INTO bk.item_folders (item_id, folder_id, added_at) VALUES ('i2', 'b-goa', 1);
      INSERT INTO bk.blobs (item_id, kind, mime, size, data) VALUES ('i1', 'thumb', 'image/png', 1, x'01');
    `);
    expect(await mergeFromAttached(db, 'bk', 9)).toEqual({ items: 1, folders: 0, bills: 0 });
    expect((await repo.listFolders()).map(f => f.name).sort()).toEqual(['Goa 2026', 'Trips']);
    expect((await repo.getItem('i2'))?.folderIds).toEqual([goa.id]);
    expect((await repo.getItem('i1'))?.hasThumb).toBe(true);
    await db.close();
  });

  it('opens a backup with a space in its name, and says so when the password is wrong', async () => {
    const { db } = await freshRepo();
    const sent: string[] = [];
    // What SQLCipher answers to a wrong password: it reads the file's first page while attaching.
    const wrong = { ...db, exec: async (sql: string) => { sent.push(sql); throw new Error('file is not a database'); } };
    await expect(
      importBackup(wrong as unknown as typeof db, 'monsoon tea', 'file:///data/user/0/cache/My%20phone%20%231%27s.forward', 1),
    ).rejects.toThrow(WrongBackupPasswordError);
    expect(sent[0]).toContain("ATTACH DATABASE '/data/user/0/cache/My phone #1''s.forward' AS bk");
    const full = { ...db, exec: async () => { throw new Error('database or disk is full'); } };
    await expect(importBackup(full as unknown as typeof db, 'monsoon tea', '/x.forward', 1)).rejects.toThrow('disk is full');
    await db.close();
  });

  it('uses an ASCII-safe passphrase and validates the password length', async () => {
    expect(backupPassphrase("it's")).toBe('69742773');
    const { db } = await freshRepo();
    await expect(exportBackup(db, 'short', '/tmp/x.forward')).rejects.toThrow(/at least 8/);
    await db.close();
  });
});

describe('legacy import', () => {
  function storage(value: unknown): LegacyStorage & { removed: boolean } {
    const s = {
      removed: false,
      async getItem(key: string) {
        return key === LEGACY_STORAGE_KEY && value !== undefined ? JSON.stringify(value) : null;
      },
      async removeItem() {
        s.removed = true;
      },
    };
    return s;
  }

  it('imports v1 notes and folders, then deletes the plaintext copy', async () => {
    const { db, repo } = await freshRepo();
    const legacy = storage({
      notes: [
        {
          id: 'n1',
          title: 'Best biryani',
          content: 'Best biryani\n\nhttps://youtu.be/dQw4w9WgXcQ',
          platform: 'twitter',
          tags: ['food'],
          folderIds: ['f1'],
          createdAt: '2025-01-02T03:04:05.000Z',
          pinned: true,
        },
        { id: 'n2', title: '', content: 'buy milk', folderIds: [], createdAt: 'garbage', archived: true },
      ],
      folders: [
        { id: 'all', name: 'All Notes', isSystem: true },
        { id: 'f1', name: 'Bangalore', emoji: '🌆', color: '#123456' },
      ],
    });
    expect(await importLegacyData(repo, legacy, 7_000)).toBe(2);
    expect(legacy.removed).toBe(true);

    const items = await repo.listItems();
    const link = items.find(i => i.type === 'link')!;
    expect(link).toMatchObject({
      title: 'Best biryani',
      text: 'Best biryani',
      url: 'https://youtu.be/dQw4w9WgXcQ',
      source: 'x',
      pinned: true,
      createdAt: Date.parse('2025-01-02T03:04:05.000Z'),
    });
    const folders = await repo.listFolders();
    expect(folders.map(f => f.name).sort()).toEqual(['Archive', 'Bangalore']);
    expect(link.folderIds).toEqual([folders.find(f => f.name === 'Bangalore')!.id]);
    const note = items.find(i => i.type === 'note')!;
    expect(note).toMatchObject({ title: 'Note', text: 'buy milk', createdAt: 7_000, trashedAt: undefined });
    expect(note.folderIds).toEqual([folders.find(f => f.name === 'Archive')!.id]);
    await db.close();
  });

  it('picks up where it left off after an interruption, and skips malformed notes', async () => {
    const { db, repo } = await freshRepo();
    const data = {
      notes: [
        { id: 'a', title: 'First', content: 'one', folderIds: ['f1'] },
        { id: 'b', title: 42, content: { not: 'text' }, folderIds: 'f1', tags: 'x' },
        { id: 'c', title: 'Third', content: 'three' },
      ],
      folders: [{ id: 'f1', name: 'Kochi' }],
    };
    // First run dies after the first note is saved.
    const realCreate = repo.createItem.bind(repo);
    let calls = 0;
    repo.createItem = async input => {
      if (++calls === 2) throw new Error('app killed');
      return realCreate(input);
    };
    const first = storage(data);
    await expect(importLegacyData(repo, first, 1)).rejects.toThrow('app killed');
    expect(first.removed).toBe(false);
    repo.createItem = realCreate;

    const second = storage(data);
    expect(await importLegacyData(repo, second, 1)).toBe(2);
    expect(second.removed).toBe(true);
    const items = await repo.listItems();
    expect(items.map(i => i.title).sort()).toEqual(['First', 'Note', 'Third']);
    expect((await repo.listFolders()).map(f => f.name)).toEqual(['Kochi']);
    await db.close();
  });

  it('does nothing without legacy data and tolerates corrupt JSON', async () => {
    const { db, repo } = await freshRepo();
    expect(await importLegacyData(repo, storage(undefined), 1)).toBe(0);
    const corrupt: LegacyStorage = { getItem: async () => '{oops', removeItem: async () => undefined };
    expect(await importLegacyData(repo, corrupt, 1)).toBe(0);
    await db.close();
  });
});
