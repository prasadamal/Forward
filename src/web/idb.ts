/**
 * A tiny IndexedDB key-value store for the web version. Everything Adukku keeps
 * in the browser lives in one database ("adukku") on this device only: the
 * encrypted vault, the encrypted keyring and a few small settings. Nothing is
 * ever sent to a server.
 */
const DB_NAME = 'adukku';
const STORE = 'kv';

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (opening) return opening;
  opening = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('This browser can’t store data on the device (IndexedDB is off). Private browsing may be on.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open on-device storage'));
  });
  opening.catch(() => {
    opening = null;
  });
  return opening;
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return open().then(
    db =>
      new Promise<T | undefined>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const req = run(t.objectStore(STORE));
        t.oncomplete = () => resolve(req ? (req.result as T) : undefined);
        t.onerror = () => reject(t.error ?? new Error('Storage error'));
        t.onabort = () => reject(t.error ?? new Error('Storage was full or blocked'));
      }),
  );
}

export async function idbGet<T>(key: string): Promise<T | null> {
  const v = await tx<T>('readonly', s => s.get(key) as IDBRequest<T>);
  return v === undefined ? null : v;
}

export async function idbSet(key: string, value: unknown): Promise<void> {
  await tx('readwrite', s => {
    s.put(value, key);
  });
}

export async function idbDelete(key: string): Promise<void> {
  await tx('readwrite', s => {
    s.delete(key);
  });
}

/** Asks the browser not to clear Adukku's storage when space runs low. Best effort. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    const sm = (globalThis.navigator as Navigator | undefined)?.storage;
    if (!sm?.persist) return false;
    if (await sm.persisted?.()) return true;
    return await sm.persist();
  } catch {
    return false;
  }
}

/**
 * Reads `key` and writes `value` in one storage transaction, but only when
 * `accept` approves what is stored now. Two tabs can't interleave inside it.
 * Resolves false (and writes nothing) when `accept` says no.
 */
export async function idbSetIf<T>(key: string, accept: (current: T | null) => boolean, value: unknown): Promise<boolean> {
  const db = await open();
  return new Promise<boolean>((resolve, reject) => {
    const t = db.transaction(STORE, 'readwrite');
    const store = t.objectStore(STORE);
    let wrote = false;
    const req = store.get(key);
    req.onsuccess = () => {
      const current = req.result === undefined ? null : (req.result as T);
      if (accept(current)) {
        store.put(value, key);
        wrote = true;
      }
    };
    t.oncomplete = () => resolve(wrote);
    t.onerror = () => reject(t.error ?? new Error('Storage error'));
    t.onabort = () => reject(t.error ?? new Error('Storage was full or blocked'));
  });
}
