import { configureConnection, migrate } from './schema';
import { idbDelete, idbGet, idbSetIf, requestPersistentStorage } from '../web/idb';
import { VaultChangedElsewhereError } from '../web/saveState';
import { importAesKey, open, seal } from '../web/webCrypto';
import { loadSqlJs, WebSqlDatabase } from '../web/sqlite';
import { utf8Encode } from '../utils/encoding';

/**
 * Web version: the vault is a SQLite database kept in memory while open and
 * stored in IndexedDB as one AES-256-GCM blob under the vault key.
 */

export const VAULT_DB = 'vault.db';
const RECORD = 'vault';
const AAD = utf8Encode('adukku-vault-v1');

interface StoredVault {
  v: 1;
  iv: Uint8Array;
  data: Uint8Array;
  savedAt: number;
  /** Goes up by one with every write, so a tab never writes over a newer save. */
  rev?: number;
}

export class VaultOpenElsewhereError extends Error {
  constructor() {
    super('Adukku is already open in another tab or window. Close it there (or lock it), then tap Try again.');
    this.name = 'VaultOpenElsewhereError';
  }
}

type LockManager = {
  request: (name: string, opts: { ifAvailable: boolean }, cb: (lock: unknown) => Promise<void>) => Promise<void>;
};

/**
 * Only one tab or window may have the vault open, so two copies can't overwrite
 * each other. Resolves to a function that lets go, or throws if another tab
 * has it. Browsers without Web Locks rely on the revision check alone.
 */
async function holdOneTabLock(): Promise<() => void> {
  const locks = (globalThis.navigator as unknown as { locks?: LockManager } | undefined)?.locks;
  if (!locks?.request) return () => undefined;
  return new Promise<() => void>((resolve, reject) => {
    void locks
      .request('adukku-vault-open', { ifAvailable: true }, lock => {
        if (!lock) {
          reject(new VaultOpenElsewhereError());
          return Promise.resolve();
        }
        return new Promise<void>(release => resolve(release));
      })
      .catch(reject);
  });
}

export class EncryptionUnavailableError extends Error {
  constructor() {
    super('This browser can’t encrypt data (WebCrypto is missing). Open Adukku over https in a current browser.');
    this.name = 'EncryptionUnavailableError';
  }
}

export async function assertSqlCipher(): Promise<void> {
  if (!globalThis.crypto?.subtle) throw new EncryptionUnavailableError();
}

/** Not used on the web (storage is async); kept for the shared module shape. */
export function vaultExists(): boolean {
  return false;
}

export async function openVaultDatabase(key: Uint8Array): Promise<WebSqlDatabase> {
  if (key.length !== 32) throw new Error('Invalid vault key');
  await assertSqlCipher();
  const release = await holdOneTabLock();
  try {
    return await openHeld(key, release);
  } catch (e) {
    release();
    throw e;
  }
}

async function openHeld(key: Uint8Array, release: () => void): Promise<WebSqlDatabase> {
  const [SQL, aes, stored] = await Promise.all([loadSqlJs(), importAesKey(key), idbGet<StoredVault>(RECORD)]);
  let plain: Uint8Array | undefined;
  if (stored) {
    try {
      plain = await open(aes, { iv: stored.iv, data: stored.data }, AAD);
    } catch {
      throw new Error('file is not a database');
    }
  }
  // The revision this tab's copy is based on. A write only goes through while the
  // stored vault is still at that revision; otherwise another tab saved in between.
  let rev = stored ? (stored.rev ?? 0) : null;
  const persist = async (bytes: Uint8Array) => {
    const sealed = await seal(aes, bytes, AAD);
    const nextRev = (rev ?? 0) + 1;
    const record: StoredVault = { v: 1, iv: sealed.iv, data: sealed.data, savedAt: Date.now(), rev: nextRev };
    const wrote = await idbSetIf<StoredVault>(RECORD, current => (current ? (current.rev ?? 0) === rev : rev === null), record);
    if (!wrote) throw new VaultChangedElsewhereError();
    rev = nextRev;
  };
  const db = new WebSqlDatabase(SQL, plain ? new SQL.Database(plain) : new SQL.Database(), persist);
  db.onClosed = release;
  try {
    await configureConnection(db);
    await db.exec('PRAGMA secure_delete = ON;');
    await migrate(db);
    await db.flush();
    void requestPersistentStorage();
    return db;
  } catch (e) {
    await db.close().catch(() => undefined);
    throw e;
  }
}

export async function deleteVaultDatabase(): Promise<void> {
  await idbDelete(RECORD);
}
