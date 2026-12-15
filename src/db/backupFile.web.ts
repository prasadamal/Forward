import { BackupFormatError, mergeFromAttached, MergeResult, MIN_BACKUP_PASSWORD, WrongBackupPasswordError } from './backup';
import { SCHEMA_VERSION } from './schema';
import { SQLDatabase } from './types';
import { WebSqlDatabase } from '../web/sqlite';
import { deriveAesKey, open, randomBytes, seal } from '../web/webCrypto';
import { rememberBlobName } from '../web/files';
import { utf8Encode } from '../utils/encoding';

/**
 * Web backups: the whole vault as a SQLite file, encrypted with AES-256-GCM
 * under a key made from the backup password (PBKDF2-SHA256, 600,000 rounds).
 * The file downloads to the device; restoring merges it into the open vault,
 * just like on the phone. Web backups use their own file type (.adukku), which
 * the web version reads.
 */

type Exclusive = <T>(task: (db: SQLDatabase) => Promise<T>) => Promise<T>;

const MAGIC = utf8Encode('ADUKKU-WEB-BACKUP-1');
const AAD = MAGIC;

function normalize(password: string): Uint8Array {
  let p = password;
  try {
    p = password.normalize('NFKC');
  } catch {
    // keep as-is
  }
  return utf8Encode(p);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export async function writeBackupFile(exclusive: Exclusive, password: string): Promise<string> {
  if (password.length < MIN_BACKUP_PASSWORD) {
    throw new Error(`Use at least ${MIN_BACKUP_PASSWORD} characters for the backup password.`);
  }
  const plain = await exclusive(async db => (db as WebSqlDatabase).exportBytes());
  const salt = randomBytes(16);
  const sealed = await seal(await deriveAesKey(normalize(password), salt), plain, AAD);
  plain.fill(0);
  const file = concat([MAGIC, salt, sealed.iv, sealed.data]);
  const url = URL.createObjectURL(new Blob([file as BlobPart], { type: 'application/octet-stream' }));
  const date = new Date().toISOString().slice(0, 10);
  rememberBlobName(url, `Adukku-backup-${date}.adukku`);
  return url;
}

function isWebBackup(bytes: Uint8Array): boolean {
  return bytes.length >= MAGIC.length + 16 + 12 + 16 && MAGIC.every((b, i) => bytes[i] === b);
}

function formatError(name: string | undefined): BackupFormatError {
  return new BackupFormatError(name && /\.forward$/i.test(name.trim()) ? 'phone-on-web' : 'not-a-backup');
}

/**
 * Checks a chosen file before asking for its password, so a phone backup (or any
 * other file) gets a clear message rather than "wrong password".
 */
export async function checkBackupFile(uri: string, name?: string): Promise<void> {
  const bytes = new Uint8Array(await (await fetch(uri)).arrayBuffer());
  if (!isWebBackup(bytes)) throw formatError(name);
}

export async function readBackupFile(exclusive: Exclusive, password: string, uri: string, now: number): Promise<MergeResult> {
  const bytes = new Uint8Array(await (await fetch(uri)).arrayBuffer());
  if (!isWebBackup(bytes)) throw formatError(undefined);
  const salt = bytes.subarray(MAGIC.length, MAGIC.length + 16);
  const iv = bytes.subarray(MAGIC.length + 16, MAGIC.length + 28);
  const data = bytes.subarray(MAGIC.length + 28);
  let plain: Uint8Array;
  try {
    plain = await open(await deriveAesKey(normalize(password), salt), { iv, data }, AAD);
  } catch {
    throw new WrongBackupPasswordError();
  }
  return exclusive(async db => {
    const web = db as WebSqlDatabase;
    const detach = web.attachBytes('bk', plain);
    try {
      const version = await db.get<{ user_version: number }>('PRAGMA bk.user_version;');
      const v = version?.user_version ?? 0;
      if (v > SCHEMA_VERSION) throw new Error('This backup was made by a newer version of Adukku. Refresh the page first.');
      return await mergeFromAttached(db, 'bk', now);
    } finally {
      detach();
      plain.fill(0);
    }
  });
}

export function deleteExportedBackup(uri: string): void {
  if (uri.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(uri), 60_000);
}
