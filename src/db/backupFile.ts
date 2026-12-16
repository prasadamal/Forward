import { Directory, File, Paths } from 'expo-file-system';
import { BackupFormatError, exportBackup, importBackup, MergeResult } from './backup';
import { SQLDatabase } from './types';

/**
 * Where backup files live on the phone: a fresh file in the app cache, shared
 * out through the share sheet and deleted afterwards. (The web version has its
 * own copy of this module.)
 */

type Exclusive = <T>(task: (db: SQLDatabase) => Promise<T>) => Promise<T>;

export async function writeBackupFile(exclusive: Exclusive, password: string): Promise<string> {
  const dir = new Directory(Paths.cache, 'backups');
  if (dir.exists) dir.delete();
  dir.create({ intermediates: true, idempotent: true });
  const date = new Date().toISOString().slice(0, 10);
  const file = new File(dir, `Adukku-backup-${date}.forward`);
  await exclusive(db => exportBackup(db, password, file.uri));
  return file.uri;
}

/** Catches a web backup (.adukku) before asking for its password: the phone app can't read those. */
export async function checkBackupFile(_uri: string, name?: string): Promise<void> {
  if (name && /\.adukku$/i.test(name.trim())) throw new BackupFormatError('web-on-phone');
}

export function readBackupFile(exclusive: Exclusive, password: string, uri: string, now: number): Promise<MergeResult> {
  return exclusive(db => importBackup(db, password, uri, now));
}

/** Removes an exported backup file from the cache once it has been shared. */
export function deleteExportedBackup(uri: string): void {
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // ignore
  }
}
