import { configureConnection, migrate } from './schema';
import { idbDelete, idbGet, idbSet, requestPersistentStorage } from '../web/idb';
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
  const [SQL, aes, stored] = await Promise.all([loadSqlJs(), importAesKey(key), idbGet<StoredVault>(RECORD)]);
  let plain: Uint8Array | undefined;
  if (stored) {
    try {
      plain = await open(aes, { iv: stored.iv, data: stored.data }, AAD);
    } catch {
      throw new Error('file is not a database');
    }
  }
  const persist = async (bytes: Uint8Array) => {
    const sealed = await seal(aes, bytes, AAD);
    const record: StoredVault = { v: 1, iv: sealed.iv, data: sealed.data, savedAt: Date.now() };
    await idbSet(RECORD, record);
  };
  const db = new WebSqlDatabase(SQL, plain ? new SQL.Database(plain) : new SQL.Database(), persist);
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
