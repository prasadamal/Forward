import { SqlJsDatabase } from '../testing/sqljsDatabase';
import { configureConnection, migrate, SCHEMA_VERSION } from '../db/schema';
import { VaultRepository } from '../db/repository';
import { autoFileItem } from '../organizer/fileItem';
import { DEFAULT_SETTINGS } from '../types';

let db: SqlJsDatabase;
let repo: VaultRepository;
let clock = 1000;
let seq = 0;

beforeEach(async () => {
  db = await SqlJsDatabase.create();
  await configureConnection(db);
  await migrate(db);
  clock = 1000;
  seq = 0;
  repo = new VaultRepository(db, { newId: () => `id${++seq}`, now: () => ++clock });
});

afterEach(async () => {
  await db.close();
});

describe('schema', () => {
  it('migrates to the latest version and is idempotent', async () => {
    const v = await db.get<{ user_version: number }>('PRAGMA user_version');
    expect(v?.user_version).toBe(SCHEMA_VERSION);
    await migrate(db);
    const tables = await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name");
    expect(tables.map(t => t.name)).toEqual([
      'bill_payments',
      'bills',
      'blob_parts',
      'blobs',
      'folders',
      'item_folders',
      'items',
      'money_entries',
      'occasions',
      'settings',
      'vault_meta',
    ]);
  });

  it('refuses to open a vault from a newer app version', async () => {
    await db.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    await expect(migrate(db)).rejects.toThrow(/newer version/);
  });
});

describe('folders', () => {
  it('creates nested folders to any depth', async () => {
    let parent: string | null = null;
    for (let i = 0; i < 12; i++) {
      const f = await repo.createFolder({ parentId: parent, name: `Level ${i}` });
      parent = f.id;
    }
    const folders = await repo.listFolders();
    expect(folders).toHaveLength(12);
    expect(folders[11].parentId).toBe(folders[10].id);
  });

  it('updates and moves folders but never into their own subtree', async () => {
    const a = await repo.createFolder({ parentId: null, name: 'A' });
    const b = await repo.createFolder({ parentId: a.id, name: 'B' });
    const c = await repo.createFolder({ parentId: null, name: 'C' });
    await repo.updateFolder(b.id, { name: 'Bee', emoji: '🐝', keywords: ['bees'] });
    expect(await repo.getFolder(b.id)).toMatchObject({ name: 'Bee', emoji: '🐝', keywords: ['bees'] });
    await repo.moveFolder(b.id, c.id);
    expect((await repo.getFolder(b.id))?.parentId).toBe(c.id);
    await expect(repo.moveFolder(c.id, b.id)).rejects.toThrow();
    await repo.moveFolder(b.id, null);
    expect((await repo.getFolder(b.id))?.parentId).toBeNull();
  });

  it('deletes a folder tree, keeping items by default', async () => {
    const a = await repo.createFolder({ parentId: null, name: 'A' });
    const b = await repo.createFolder({ parentId: a.id, name: 'B' });
    const other = await repo.createFolder({ parentId: null, name: 'Other' });
    const onlyInB = await repo.createItem({ type: 'note', title: '1', source: 'manual', folderIds: [b.id] });
    const alsoElsewhere = await repo.createItem({ type: 'note', title: '2', source: 'manual', folderIds: [b.id, other.id] });

    const result = await repo.deleteFolder(a.id, 'keep');
    expect(result.folderIds.sort()).toEqual([a.id, b.id].sort());
    expect((await repo.listFolders()).map(f => f.id)).toEqual([other.id]);
    expect((await repo.getItem(onlyInB.id))?.folderIds).toEqual([]);
    expect((await repo.getItem(alsoElsewhere.id))?.folderIds).toEqual([other.id]);
  });

  it('can trash items that only lived in the deleted folder tree', async () => {
    const a = await repo.createFolder({ parentId: null, name: 'A' });
    const b = await repo.createFolder({ parentId: a.id, name: 'B' });
    const other = await repo.createFolder({ parentId: null, name: 'Other' });
    const onlyInTree = await repo.createItem({ type: 'note', title: '1', source: 'manual', folderIds: [a.id, b.id] });
    const shared = await repo.createItem({ type: 'note', title: '2', source: 'manual', folderIds: [b.id, other.id] });
    const result = await repo.deleteFolder(a.id, 'trash');
    expect(result.trashedItemIds).toEqual([onlyInTree.id]);
    expect((await repo.getItem(onlyInTree.id))?.trashedAt).toBeDefined();
    expect((await repo.getItem(shared.id))?.trashedAt).toBeUndefined();
  });
});

describe('items', () => {
  it('round-trips every field', async () => {
    const f = await repo.createFolder({ parentId: null, name: 'Bangalore' });
    const item = await repo.createItem({
      type: 'link',
      title: 'Street food',
      text: 'try the dosa',
      url: 'https://youtu.be/dQw4w9WgXcQ?si=x',
      source: 'youtube',
      tags: ['bangalore', 'food'],
      folderIds: [f.id, f.id],
      meta: { link: { author: 'Food Ranger' } },
    });
    expect(item).toMatchObject({
      type: 'link',
      title: 'Street food',
      text: 'try the dosa',
      source: 'youtube',
      tags: ['bangalore', 'food'],
      folderIds: [f.id],
      pinned: false,
      sensitive: false,
      filing: 'auto',
      meta: { link: { author: 'Food Ranger' } },
      hasBlob: false,
      hasThumb: false,
    });
    expect(await repo.listItems()).toHaveLength(1);
  });

  it('finds duplicates by normalised URL and ignores trashed ones', async () => {
    const item = await repo.createItem({ type: 'link', title: 'x', url: 'https://youtu.be/dQw4w9WgXcQ', source: 'youtube' });
    expect((await repo.findByUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&feature=shared'))?.id).toBe(item.id);
    await repo.trashItems([item.id]);
    expect(await repo.findByUrl('https://youtu.be/dQw4w9WgXcQ')).toBeNull();
  });

  it('keeps a reminder with the item, alongside other details, until it is cleared', async () => {
    const item = await repo.createItem({ type: 'link', title: 'Cafe', url: 'https://a.com', source: 'web', meta: { link: { siteName: 'A' } } });
    await repo.updateItem(item.id, { meta: { ...item.meta, reminder: { at: 1_900_000_000_000 } } });
    const set = await repo.getItem(item.id);
    expect(set!.meta).toEqual({ link: { siteName: 'A' }, reminder: { at: 1_900_000_000_000 } });
    expect((await repo.listItems()).find(i => i.id === item.id)!.meta.reminder).toEqual({ at: 1_900_000_000_000 });
    const { reminder: _cleared, ...rest } = set!.meta;
    await repo.updateItem(item.id, { meta: rest });
    expect((await repo.getItem(item.id))!.meta).toEqual({ link: { siteName: 'A' } });
  });

  it('updates fields and folders', async () => {
    const f1 = await repo.createFolder({ parentId: null, name: 'One' });
    const f2 = await repo.createFolder({ parentId: null, name: 'Two' });
    const item = await repo.createItem({ type: 'note', title: 'n', source: 'manual', folderIds: [f1.id] });
    await repo.updateItem(item.id, { title: 'new', pinned: true, filing: 'manual', url: 'https://a.com/x?utm_source=y' });
    await repo.setItemFolders(item.id, [f2.id]);
    const updated = await repo.getItem(item.id);
    expect(updated).toMatchObject({ title: 'new', pinned: true, filing: 'manual', folderIds: [f2.id], url: 'https://a.com/x?utm_source=y' });
    expect(updated!.updatedAt).toBeGreaterThan(item.updatedAt);
    expect((await repo.findByUrl('https://a.com/x'))?.id).toBe(item.id);
    await repo.setItemFolders(item.id, []);
    expect((await repo.getItem(item.id))?.folderIds).toEqual([]);
  });

  it('keeps secrets out of listings and loads them on demand', async () => {
    const card = await repo.createItem({
      type: 'card',
      title: 'HDFC Millennia',
      source: 'manual',
      sensitive: true,
      meta: { card: { brand: 'visa', last4: '1111', holder: 'A', expiry: '12/30', issuer: 'HDFC', kind: 'credit', theme: 0 } },
      secret: { card: { number: '4111111111111111', cvv: '123', pin: '' } },
    });
    const listed = (await repo.listItems())[0];
    expect(JSON.stringify(listed)).not.toContain('4111111111111111');
    expect(await repo.getSecret(card.id)).toEqual({ card: { number: '4111111111111111', cvv: '123', pin: '' } });
    await repo.setSecret(card.id, { card: { number: '4111111111111111', cvv: '999', pin: '1234' } });
    expect((await repo.getSecret(card.id))?.card?.cvv).toBe('999');
  });

  it('stores binary blobs (memes, files) and thumbnails', async () => {
    const data = new Uint8Array(256 * 1024).map((_, i) => i % 251);
    const item = await repo.createItem({
      type: 'image',
      title: 'meme',
      source: 'shared',
      blobs: [{ kind: 'original', blob: { mime: 'image/gif', data, width: 10, height: 20 } }],
    });
    expect(item.hasBlob).toBe(true);
    expect(item.hasThumb).toBe(false);
    const blob = await repo.getBlob(item.id, 'original');
    expect(blob?.mime).toBe('image/gif');
    expect(blob?.width).toBe(10);
    expect(Buffer.from(blob!.data).equals(Buffer.from(data))).toBe(true);
    await repo.putBlob(item.id, 'thumb', { mime: 'image/jpeg', data: new Uint8Array([1, 2, 3]) });
    expect((await repo.getItem(item.id))?.hasThumb).toBe(true);
    expect((await repo.stats()).bytes).toBe(data.length);
  });

  it('trashes, restores and purges', async () => {
    const f = await repo.createFolder({ parentId: null, name: 'F' });
    const a = await repo.createItem({ type: 'note', title: 'a', source: 'manual', folderIds: [f.id], pinned: true });
    const b = await repo.createItem({
      type: 'image',
      title: 'b',
      source: 'manual',
      blobs: [{ kind: 'original', blob: { mime: 'image/png', data: new Uint8Array([1]) } }],
    });
    await repo.trashItems([a.id, b.id]);
    const trashed = await repo.getItem(a.id);
    expect(trashed?.trashedAt).toBeDefined();
    expect(trashed?.pinned).toBe(false);
    expect(trashed?.folderIds).toEqual([f.id]);
    await repo.restoreItems([a.id]);
    expect((await repo.getItem(a.id))?.trashedAt).toBeUndefined();
    expect(await repo.purgeTrash()).toEqual([b.id]);
    expect(await repo.getItem(b.id)).toBeNull();
    expect(await repo.getBlob(b.id, 'original')).toBeNull();
  });

  it('purges only items trashed long enough ago', async () => {
    const a = await repo.createItem({ type: 'note', title: 'a', source: 'manual' });
    await repo.trashItems([a.id]);
    expect(await repo.purgeTrash(1_000_000)).toEqual([]);
    clock += 2_000_000;
    expect(await repo.purgeTrash(1_000_000)).toEqual([a.id]);
  });

  it('serialises concurrent writes without interleaving transactions', async () => {
    const f = await repo.createFolder({ parentId: null, name: 'F' });
    await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        repo.createItem({ type: 'note', title: `n${i}`, source: 'manual', folderIds: [f.id] }),
      ),
    );
    expect(await repo.listItems()).toHaveLength(25);
  });
});

describe('settings & meta', () => {
  it('returns defaults and persists changes', async () => {
    expect(await repo.getSettings()).toEqual(DEFAULT_SETTINGS);
    await repo.saveSettings({ autoLockSeconds: 0, linkPreviews: false });
    expect(await repo.getSettings()).toEqual({ ...DEFAULT_SETTINGS, autoLockSeconds: 0, linkPreviews: false });
  });

  it('ignores corrupt or mistyped settings', async () => {
    await db.run("INSERT INTO settings (key, value) VALUES ('autoLockSeconds', '\"soon\"'), ('autoFile', '{bad')");
    expect(await repo.getSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('stores vault metadata', async () => {
    expect(await repo.getMeta('createdAt')).toBeNull();
    await repo.setMeta('createdAt', '123');
    expect(await repo.getMeta('createdAt')).toBe('123');
  });
});

describe('bills', () => {
  const input = {
    kind: 'subscription' as const,
    name: '  Netflix ',
    service: 'netflix',
    emoji: '🎬',
    amount: 649,
    currency: 'INR',
    cycle: 'monthly' as const,
    dueAt: 100,
    anchorDay: 10,
    remindDays: 2,
    autopay: false,
    note: '',
  };

  it('creates, lists by due date, updates and deletes bills', async () => {
    const a = await repo.createBill(input);
    expect(a).toMatchObject({ name: 'Netflix', amount: 649, ended: false, autopay: false, cardItemId: undefined });
    await repo.createBill({ ...input, name: 'Rent', service: undefined, amount: undefined, dueAt: 50 });
    expect((await repo.listBills()).map(b => b.name)).toEqual(['Rent', 'Netflix']);
    await repo.updateBill(a.id, { amount: undefined, autopay: true, name: '', cardItemId: 'card1' });
    expect(await repo.getBill(a.id)).toMatchObject({ amount: undefined, autopay: true, name: 'Untitled', cardItemId: 'card1' });
    await repo.deleteBill(a.id);
    expect(await repo.getBill(a.id)).toBeNull();
  });

  it('records a payment, moves the due date, and undoes it', async () => {
    const b = await repo.createBill(input);
    await repo.recordPayments(b.id, [{ dueAt: 100, paidAt: 90, amount: 649, auto: false }], 200);
    expect(await repo.getBill(b.id)).toMatchObject({ dueAt: 200, lastPaidAt: 90, ended: false });
    await repo.recordPayments(b.id, [{ dueAt: 200, paidAt: 190, auto: true }], 300);
    expect((await repo.listPayments(b.id)).map(p => [p.dueAt, p.auto])).toEqual([
      [200, true],
      [100, false],
    ]);
    expect(await repo.undoLastPayment(b.id)).toBe(true);
    expect(await repo.getBill(b.id)).toMatchObject({ dueAt: 200, lastPaidAt: 90 });
    expect(await repo.undoLastPayment(b.id)).toBe(true);
    expect(await repo.getBill(b.id)).toMatchObject({ dueAt: 100, lastPaidAt: undefined });
    expect(await repo.undoLastPayment(b.id)).toBe(false);
  });

  it('a one-off bill ends when paid, and undo brings it back', async () => {
    const b = await repo.createBill({ ...input, cycle: 'once' });
    await repo.recordPayments(b.id, [{ dueAt: 100, paidAt: 90, auto: false }], null);
    expect(await repo.getBill(b.id)).toMatchObject({ ended: true, dueAt: 100 });
    await repo.undoLastPayment(b.id);
    expect(await repo.getBill(b.id)).toMatchObject({ ended: false });
  });

  it('deleting a bill deletes its payments', async () => {
    const b = await repo.createBill(input);
    await repo.recordPayments(b.id, [{ dueAt: 100, paidAt: 90, auto: false }], 200);
    await repo.deleteBill(b.id);
    expect(await repo.listPayments()).toEqual([]);
  });
});

describe('big files in pieces', () => {
  async function* parts(...chunks: number[][]) {
    for (const c of chunks) yield new Uint8Array(c);
  }

  it('stores a file piece by piece and reads it back the same, piece by piece or whole', async () => {
    const item = await repo.createItem({ type: 'video', title: 'clip', source: 'shared' });
    const size = await repo.putBlobParts(item.id, 'original', { mime: 'video/mp4' }, parts([1, 2, 3], [4, 5], [6]));
    expect(size).toBe(6);
    expect(await repo.getItem(item.id)).toMatchObject({ hasBlob: true });
    expect(await repo.getBlobInfo(item.id, 'original')).toEqual({ mime: 'video/mp4', size: 6 });
    const seen: number[][] = [];
    expect(await repo.readBlobParts(item.id, 'original', p => void seen.push([...p]))).toBe(true);
    expect(seen).toEqual([[1, 2, 3], [4, 5], [6]]);
    expect([...(await repo.getBlob(item.id, 'original'))!.data]).toEqual([1, 2, 3, 4, 5, 6]);
    expect((await repo.stats()).bytes).toBe(6);
  });

  it('reads a small file as one piece', async () => {
    const item = await repo.createItem({
      type: 'file',
      title: 'small',
      source: 'shared',
      blobs: [{ kind: 'original', blob: { mime: 'application/pdf', data: new Uint8Array([9, 9]) } }],
    });
    const seen: number[][] = [];
    await repo.readBlobParts(item.id, 'original', p => void seen.push([...p]));
    expect(seen).toEqual([[9, 9]]);
    expect(await repo.readBlobParts('missing', 'original', () => undefined)).toBe(false);
  });

  it('a failed read stores nothing, and deleting the item removes its pieces', async () => {
    const item = await repo.createItem({ type: 'video', title: 'clip', source: 'shared' });
    async function* broken() {
      yield new Uint8Array([1]);
      throw new Error('disk');
    }
    await expect(repo.putBlobParts(item.id, 'original', { mime: 'video/mp4' }, broken())).rejects.toThrow('disk');
    expect(await repo.getBlobInfo(item.id, 'original')).toBeNull();
    await repo.putBlobParts(item.id, 'original', { mime: 'video/mp4' }, parts([1], [2]));
    await repo.deleteItems([item.id]);
    expect((await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM blob_parts'))?.n).toBe(0);
  });
});

describe('money', () => {
  const bill = {
    kind: 'card' as const,
    name: 'HDFC card',
    emoji: '💳',
    amount: 14000,
    minDue: 700,
    currency: 'INR',
    cycle: 'monthly' as const,
    dueAt: 100,
    anchorDay: 5,
    remindDays: 3,
    autopay: false,
    note: '',
  };
  const entry = {
    kind: 'expense' as const,
    amount: 499,
    currency: 'INR',
    category: 'food',
    method: 'upi' as const,
    note: 'Swiggy',
    at: 50,
    source: 'manual' as const,
  };

  it('keeps new bill fields', async () => {
    const b = await repo.createBill({ ...bill, cycle: 'days', intervalDays: 84, payMethod: 'upi' });
    expect(b).toMatchObject({ minDue: 700, intervalDays: 84, payMethod: 'upi' });
    await repo.updateBill(b.id, { minDue: 900, intervalDays: 28 });
    expect(await repo.getBill(b.id)).toMatchObject({ minDue: 900, intervalDays: 28 });
  });

  it('adds, updates and deletes entries', async () => {
    const [id] = await repo.addMoney([entry, { ...entry, amount: -120, at: 60 }]);
    let list = await repo.listMoney();
    expect(list.map(e => e.amount)).toEqual([120, 499]);
    await repo.updateMoney(id, { amount: 520, person: '  ' });
    list = await repo.listMoney();
    expect(list.find(e => e.id === id)).toMatchObject({ amount: 520, person: undefined });
    await repo.deleteMoney([id]);
    expect((await repo.listMoney()).length).toBe(1);
  });

  it('a part payment stays on the bill; the closing one moves it and undo brings it back', async () => {
    const b = await repo.createBill(bill);
    await repo.payBill({ ...entry, kind: 'cardpay', amount: 4000, billId: b.id, billDueAt: 100, at: 70, source: 'part' }, null);
    expect((await repo.getBill(b.id))?.dueAt).toBe(100);
    await repo.payBill(
      { ...entry, kind: 'cardpay', amount: 10000, billId: b.id, billDueAt: 100, at: 80, source: 'bill' },
      { dueAt: 100, amount: 14000, nextDueAt: 200 },
    );
    expect(await repo.getBill(b.id)).toMatchObject({ dueAt: 200, lastPaidAt: 80 });
    expect((await repo.listMoney()).length).toBe(2);
    await repo.undoLastPayment(b.id);
    expect((await repo.getBill(b.id))?.dueAt).toBe(100);
    // The part payment stays; the closing payment is gone.
    expect((await repo.listMoney()).map(e => e.amount)).toEqual([4000]);
  });

  it('deleting a bill keeps its money as plain spending', async () => {
    const b = await repo.createBill({ ...bill, kind: 'bill' });
    await repo.payBill({ ...entry, billId: b.id, billDueAt: 100 }, { dueAt: 100, amount: 499, nextDueAt: 200 });
    await repo.deleteBill(b.id);
    const [e] = await repo.listMoney();
    expect(e).toMatchObject({ amount: 499, billId: undefined });
  });
});

describe('occasions', () => {
  it('adds, skips twins, updates and deletes', async () => {
    const o = { kind: 'birthday' as const, name: 'Amma', month: 7, day: 15, remindDays: 1, note: '' };
    expect(await repo.addOccasions([o, { ...o, name: 'amma ' }, { ...o, name: 'Rahul', year: 1994 }])).toBe(2);
    const list = await repo.listOccasions();
    expect(list.map(x => x.name)).toEqual(['Amma', 'Rahul']);
    await repo.updateOccasion(list[1].id, { day: 21, month: 2 });
    expect((await repo.listOccasions())[0]).toMatchObject({ name: 'Rahul', month: 2, day: 21, year: 1994 });
    await repo.deleteOccasion(list[0].id);
    expect((await repo.listOccasions()).length).toBe(1);
  });
});

describe('filing races', () => {
  it('lets a hand-picked folder win over a slower auto-filer, and cleans up its folders', async () => {
    const recipes = await repo.createFolder({ parentId: null, name: 'Recipes', emoji: '🍲' });
    const item = await repo.createItem({ type: 'link', title: 'Best biryani in Bangalore', text: '', source: 'web', filing: 'auto' });
    // The user picks a folder while the link preview is still loading…
    await repo.setItemFolders(item.id, [recipes.id], { filing: 'manual' });
    // …then the auto-filer finishes.
    await autoFileItem(repo, item.id, { title: item.title });
    const after = await repo.getItem(item.id);
    expect(after?.folderIds).toEqual([recipes.id]);
    expect(after?.filing).toBe('manual');
    expect((await repo.listFolders()).map(f => f.name)).toEqual(['Recipes']);
  });

  it('skips folders deleted while a save was pending', async () => {
    const gone = await repo.createFolder({ parentId: null, name: 'Gone', emoji: '📁' });
    await repo.deleteFolder(gone.id, 'keep');
    const item = await repo.createItem({ type: 'note', title: 'Kept', text: '', source: 'manual', folderIds: [gone.id] });
    expect((await repo.getItem(item.id))?.folderIds).toEqual([]);
  });

  it('only prunes an auto folder that is still empty', async () => {
    const auto = await repo.createFolder({ parentId: null, name: 'Goa', emoji: '🏖️', auto: true });
    await repo.createItem({ type: 'note', title: 'x', text: '', source: 'manual', folderIds: [auto.id] });
    expect(await repo.deleteFolderIfEmpty(auto.id)).toBe(false);
    const empty = await repo.createFolder({ parentId: null, name: 'Empty', emoji: '📁', auto: true });
    expect(await repo.deleteFolderIfEmpty(empty.id)).toBe(true);
  });
});
