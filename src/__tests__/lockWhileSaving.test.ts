import { VaultRepository } from '../db/repository';
import { configureConnection, migrate } from '../db/schema';
import {
  closeSession,
  eraseEverything,
  getSession,
  hasSession,
  keepOpen,
  keyring,
  MAX_FINISH_MS,
  openSession,
  stillSaving,
} from '../store/session';
import { loadImageUri } from '../store/thumbs';
import { useVault } from '../store/vault';
import { SqlJsDatabase } from '../testing/sqljsDatabase';

/** Locking at the worst moment: while something is still being saved. */

jest.mock('expo-sqlite', () => ({})); // the phone's database: sql.js stands in for it below
const mockOpen: (() => Promise<SqlJsDatabase>) = jest.fn();
jest.mock('../db/vaultDatabase', () => ({
  openVaultDatabase: () => mockOpen(),
  deleteVaultDatabase: async () => undefined,
}));

let db: SqlJsDatabase;
/** What the vault held at the moment its database was closed. */
let atClose: { titles: string[]; secrets: unknown[] } | null;
let paused: Promise<void>;
let carryOn: () => void;

const PASSWORD = { login: { password: 'monsoon tea 27' } };
const key = () => new Uint8Array(32).fill(7);
const vault = () => useVault.getState();
const settle = () => new Promise<void>(r => setImmediate(r));

beforeEach(async () => {
  db = await SqlJsDatabase.create();
  await configureConnection(db);
  await migrate(db);
  atClose = null;
  const close = db.close.bind(db);
  db.close = async () => {
    const repo = new VaultRepository(db, { newId: () => 'unused', now: () => 1 });
    const items = await repo.listItems();
    atClose = { titles: items.map(i => i.title), secrets: await Promise.all(items.map(i => repo.getSecret(i.id))) };
    await close();
  };
  (mockOpen as jest.Mock).mockReset().mockResolvedValue(db);
  paused = new Promise<void>(r => (carryOn = r));
  jest.spyOn(keyring, 'getState').mockResolvedValue(null);
  jest.spyOn(keyring, 'erase').mockResolvedValue(undefined);
  await openSession(key());
  useVault.setState({ status: 'unlocked', items: [], folders: [] });
});

afterEach(async () => {
  carryOn();
  jest.useRealTimers();
  await closeSession();
  jest.restoreAllMocks();
});

/** What the "new login" page does: the login first, then its password. The lock comes in between. */
function saveLogin(): Promise<string> {
  return keepOpen(async () => {
    const item = await vault().createItem({ type: 'login', title: 'Bank', source: 'manual' }, { autoFile: false });
    await paused;
    await vault().setSecret(item.id, PASSWORD);
    return item.id;
  });
}

it('shows the lock at once, and closes the vault only after the save is complete', async () => {
  const save = saveLogin();
  while (!vault().items.length) await settle();
  const session = getSession();

  await vault().lock();
  expect(vault()).toMatchObject({ status: 'locked', items: [], folders: [], revealUntil: 0 });
  expect(hasSession()).toBe(false);
  expect(session.key.every(byte => byte === 0)).toBe(true);
  expect(stillSaving()).toBe(true);
  expect(atClose).toBeNull();

  carryOn();
  await save;
  await closeSession();
  expect(atClose).toEqual({ titles: ['Bank'], secrets: [PASSWORD] });
  // Nothing of it came back onto the locked screen, and nothing can be read any more.
  expect(vault()).toMatchObject({ status: 'locked', items: [] });
  expect(() => getSession()).toThrow('Vault is locked');
});

it('unlocking meanwhile carries on with the same vault, and the save lands in it', async () => {
  const save = saveLogin();
  while (!vault().items.length) await settle();
  await vault().lock();

  await openSession(key());
  useVault.setState({ status: 'unlocked' });
  expect(mockOpen).toHaveBeenCalledTimes(1);
  carryOn();
  const id = await save;
  await settle();
  expect(atClose).toBeNull();
  expect(getSession().key.every(byte => byte === 7)).toBe(true);
  expect(vault().items.map(i => i.title)).toEqual(['Bank']);
  expect(await vault().getSecret(id)).toEqual(PASSWORD);
});

it('closes at once when nothing is being saved, and a later change is refused', async () => {
  await vault().lock();
  expect(atClose).toEqual({ titles: [], secrets: [] });
  await expect(vault().createItem({ type: 'note', title: 'Too late', source: 'manual' })).rejects.toThrow('Vault is locked');
});

it('does not hold the vault open for ever for a save that never ends', async () => {
  void keepOpen(() => new Promise<void>(() => undefined));
  jest.useFakeTimers();
  const closed = closeSession();
  await jest.advanceTimersByTimeAsync(MAX_FINISH_MS - 1);
  expect(atClose).toBeNull();
  await jest.advanceTimersByTimeAsync(1);
  await closed;
  expect(atClose).not.toBeNull();
  await eraseEverything(); // forgets that save, for the next test
});

it('erasing the vault does not wait for a save', async () => {
  const save = saveLogin().catch(() => 'refused');
  while (!vault().items.length) await settle();
  await vault().eraseVault();
  expect(atClose).not.toBeNull();
  expect(vault()).toMatchObject({ status: 'setup', items: [] });
  carryOn();
  expect(await save).toBe('refused');
});

it('locks even when the phone will not say what the lock screen needs', async () => {
  useVault.setState({ keyringState: { kind: 'pin' } as never });
  jest.spyOn(keyring, 'getState').mockRejectedValue(new Error('The phone is locked'));
  await vault().lock();
  expect(vault()).toMatchObject({ status: 'locked', keyringState: { kind: 'pin' } });
  expect(hasSession()).toBe(false);
});

it('a picture that finishes loading after the lock is not kept', async () => {
  const { repo } = getSession();
  const blob = { mime: 'image/png', data: new Uint8Array([1, 2, 3]) };
  const photo = await repo.createItem({ type: 'image', title: 'Photo', source: 'shared', blobs: [{ kind: 'thumb', blob }] });
  expect(await loadImageUri(photo.id, 'thumb')).toMatch(/^data:image\/png/);

  const other = await repo.createItem({ type: 'image', title: 'Other', source: 'shared', blobs: [{ kind: 'thumb', blob }] });
  const read = jest.spyOn(repo, 'getBlob').mockImplementation(async () => {
    await paused;
    return blob;
  });
  const late = loadImageUri(other.id, 'thumb');
  while (!read.mock.calls.length) await settle();
  await vault().lock();
  carryOn();
  expect(await late).toBeNull();
  expect(await loadImageUri(photo.id, 'thumb')).toBeNull(); // forgotten too
});
