import { Keyring } from '../security/keyring';
import { SecureStoreKV, SqlCipherKeyringFile } from '../security/keyringNative';
import { VaultRepository } from '../db/repository';
import { ExpoDatabase } from '../db/expoAdapter';
import { deleteVaultDatabase, openVaultDatabase } from '../db/vaultDatabase';
import { newId, secureRandomBytes } from '../utils/ids';
import { clearMemoryFiles, clearOpenedFiles } from '../ingest/media';
import { currentSaveProblem, whenSaved } from '../web/saveState';

/**
 * The open vault: database connection, repository and the vault key. Lives
 * outside React state so secrets never end up in dev tools or re-render diffs.
 */
export interface Session {
  db: ExpoDatabase;
  repo: VaultRepository;
  key: Uint8Array;
}

export const keyring = new Keyring({
  kv: new SecureStoreKV(),
  file: new SqlCipherKeyringFile(),
  randomBytes: secureRandomBytes,
  now: () => Date.now(),
});

let current: Session | null = null;

/** Locked, but a save that was running is still being finished (see keepOpen). Unlocking carries on with it. */
let finishing: Session | null = null;
let closing: Promise<void> = Promise.resolve();

/** Saves a lock must not cut in half: a shared video, an import, a login and its password. */
const running = new Set<Promise<unknown>>();
let stopWaiting: () => void = () => undefined;

/** A save that never ends doesn't hold the database open for ever. */
export const MAX_FINISH_MS = 5 * 60 * 1000;

/** Runs a change to the vault. A lock that comes meanwhile shows at once, and closes the database after the change. */
export async function keepOpen<T>(change: () => Promise<T>): Promise<T> {
  const work = change();
  running.add(work);
  try {
    return await work;
  } finally {
    running.delete(work);
  }
}

export function stillSaving(): boolean {
  return running.size > 0;
}

function savesDone(): Promise<void> {
  if (!running.size) return Promise.resolve();
  return new Promise(resolve => {
    const timer = setTimeout(resolve, MAX_FINISH_MS);
    stopWaiting = () => {
      clearTimeout(timer);
      resolve();
    };
    const settled = () => undefined;
    void Promise.all([...running].map(work => work.then(settled, settled))).then(stopWaiting);
  });
}

export async function openSession(key: Uint8Array): Promise<Session> {
  if (current) void closeSession();
  if (finishing) {
    current = { ...finishing, key };
    finishing = null;
    return current;
  }
  await closing;
  const db = await openVaultDatabase(key);
  current = { db, repo: new VaultRepository(db, { newId, now: () => Date.now() }), key };
  return current;
}

/** The open vault. Behind the lock screen, only a save that is still being finished gets it. */
export function getSession(): Session {
  const session = current ?? (running.size ? finishing : null);
  if (!session) throw new Error('Vault is locked');
  return session;
}

export function hasSession(): boolean {
  return current !== null;
}

/**
 * Makes sure every change is stored before the vault closes. On the web, writes
 * reach the browser's storage a moment after each change, so this writes now
 * and tries twice more if it fails. Always true on the phone apps.
 */
export async function savePendingChanges(): Promise<boolean> {
  if (!current) return true;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (await whenSaved()) return true;
    // Nothing is wrong, a save is just still running: it is finished and stored behind the lock screen.
    if (running.size && !currentSaveProblem()) return true;
    await new Promise<void>(r => setTimeout(r, 400));
  }
  return false;
}

/** Forgets the key and lets go of the vault at once. Resolves when the database is closed too. */
export function closeSession(): Promise<void> {
  const session = current;
  current = null;
  if (session) {
    session.key.fill(0);
    finishing = session;
    closing = (async () => {
      await savesDone();
      if (finishing !== session) return; // unlocked again meanwhile
      finishing = null;
      await session.db.close().catch(() => undefined);
      clearOpenedFiles();
      clearMemoryFiles();
    })();
  }
  clearOpenedFiles();
  clearMemoryFiles();
  return closing;
}

export async function eraseEverything(): Promise<void> {
  // Whatever is still being saved goes too.
  running.clear();
  stopWaiting();
  await closeSession();
  await deleteVaultDatabase();
  await keyring.erase();
}
