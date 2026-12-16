/**
 * The web version's database: SQLite compiled to WebAssembly (sql.js), held in
 * memory while the vault is open. Every change is written back to IndexedDB as
 * one AES-256-GCM encrypted blob under the vault key, a moment after the last
 * change and whenever the page is hidden. Nothing leaves the device.
 */
import type { Database, SqlJsStatic, SqlValue } from 'sql.js';
import { RunResult, SQLDatabase, SQLValue } from '../db/types';
import { reportSaveProblem, setSaveWaiter, VaultChangedElsewhereError } from './saveState';

type InitSqlJs = (config?: { locateFile?: (file: string) => string }) => Promise<SqlJsStatic>;
// The browser build has no Node fallbacks, so the web bundler can take it as is.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const initSqlJs: InitSqlJs = require('sql.js/dist/sql-wasm-browser.js');

/** Where the web build is served from ("/adukku"), read from the app's own script tag. */
export function webBaseUrl(): string {
  try {
    const scripts = Array.from(document.querySelectorAll('script[src]')) as HTMLScriptElement[];
    for (const s of scripts) {
      const src = s.getAttribute('src') ?? '';
      const at = src.indexOf('/_expo/');
      if (at >= 0) return src.slice(0, at).replace(/^https?:\/\/[^/]+/, '');
    }
  } catch {
    // not in a browser
  }
  return '';
}

let sqlPromise: Promise<SqlJsStatic> | null = null;

export function loadSqlJs(): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    const base = webBaseUrl();
    sqlPromise = initSqlJs({ locateFile: file => `${base}/${file}` });
    sqlPromise.catch(() => {
      sqlPromise = null;
    });
  }
  return sqlPromise;
}

function toSqlJs(params: SQLValue[]): SqlValue[] {
  return params.map(p => (p === undefined ? null : p)) as SqlValue[];
}

const SAVE_DELAY_MS = 400;
/** Waits before writing again after a failed write. */
const RETRY_DELAYS_MS = [2_000, 5_000, 15_000, 30_000];

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

export class WebSqlDatabase implements SQLDatabase {
  private closed = false;
  private dirty = false;
  private busy = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  /** Failed writes in a row; 0 while all is well. */
  private failures = 0;
  /** Another tab saved the vault: this copy must not overwrite it. */
  private stale = false;
  private chain: Promise<void> = Promise.resolve();
  private readonly onHide = () => {
    if (document.visibilityState === 'hidden') void this.flush().catch(() => undefined);
  };
  private readonly onPageHide = () => void this.flush().catch(() => undefined);

  constructor(
    private readonly SQL: SqlJsStatic,
    private raw: Database,
    private readonly persist: (bytes: Uint8Array) => Promise<void>,
  ) {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onHide);
      window.addEventListener('pagehide', this.onPageHide);
    }
    setSaveWaiter(() => this.whenSaved());
  }

  private ensureOpen() {
    if (this.closed) throw new Error('Database is closed');
  }

  private touch() {
    this.dirty = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush().catch(() => undefined);
    }, SAVE_DELAY_MS);
  }

  /** The whole database as a SQLite file. Re-applies connection settings, which sql.js resets. */
  exportBytes(): Uint8Array {
    this.ensureOpen();
    const bytes = this.raw.export();
    this.raw.exec('PRAGMA foreign_keys = ON;');
    return bytes;
  }

  /** Writes pending changes to the device now. Safe to call any time. Rejects if the write fails. */
  flush(): Promise<void> {
    const next = this.chain.then(async () => {
      if (this.closed || !this.dirty) return;
      if (this.stale) throw new VaultChangedElsewhereError();
      if (this.busy > 0) {
        this.touch();
        return;
      }
      this.dirty = false;
      try {
        await this.persist(this.exportBytes());
      } catch (e) {
        this.dirty = true;
        this.failed(e);
        throw e;
      }
      if (this.failures > 0) {
        this.failures = 0;
        reportSaveProblem('recovered');
      }
    });
    this.chain = next.catch(() => undefined);
    return next;
  }

  /** A write failed: say so once, and try again a little later (unless another tab owns the vault now). */
  private failed(e: unknown) {
    if (e instanceof VaultChangedElsewhereError) {
      if (!this.stale) reportSaveProblem('changed-elsewhere');
      this.stale = true;
      return;
    }
    if (this.failures === 0) reportSaveProblem('retrying');
    const delay = RETRY_DELAYS_MS[Math.min(this.failures, RETRY_DELAYS_MS.length - 1)];
    this.failures++;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.flush().catch(() => undefined);
    }, delay);
  }

  /**
   * Resolves true once every change made so far is stored on the device (writing
   * it now rather than after the usual short wait), false if it couldn't be.
   */
  async whenSaved(): Promise<boolean> {
    for (let i = 0; i < 50; i++) {
      if (this.closed) return !this.dirty;
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = null;
      }
      try {
        await this.flush();
      } catch {
        return false;
      }
      if (!this.dirty) return true;
      await sleep(50); // a transaction is still running
    }
    return !this.dirty;
  }

  /** True when changes are waiting to be written. */
  hasUnsavedChanges(): boolean {
    return this.dirty;
  }

  async exec(sql: string): Promise<void> {
    this.ensureOpen();
    this.raw.exec(sql);
    this.touch();
  }

  async run(sql: string, params: SQLValue[] = []): Promise<RunResult> {
    this.ensureOpen();
    this.raw.run(sql, toSqlJs(params));
    const changes = this.raw.getRowsModified();
    const last = this.raw.exec('SELECT last_insert_rowid() AS id')[0]?.values[0]?.[0];
    if (changes) this.touch();
    return { changes, lastInsertRowId: Number(last ?? 0) };
  }

  async all<T>(sql: string, params: SQLValue[] = []): Promise<T[]> {
    this.ensureOpen();
    const stmt = this.raw.prepare(sql);
    try {
      stmt.bind(toSqlJs(params));
      const rows: T[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject() as T);
      return rows;
    } finally {
      stmt.free();
    }
  }

  async get<T>(sql: string, params: SQLValue[] = []): Promise<T | null> {
    const rows = await this.all<T>(sql, params);
    return rows[0] ?? null;
  }

  async transaction(fn: () => Promise<void>): Promise<void> {
    this.ensureOpen();
    this.busy++;
    this.raw.exec('BEGIN');
    try {
      await fn();
      this.raw.exec('COMMIT');
    } catch (e) {
      try {
        this.raw.exec('ROLLBACK');
      } catch {
        // already rolled back
      }
      throw e;
    } finally {
      this.busy--;
      this.touch();
    }
  }

  /**
   * Opens a SQLite file from bytes and attaches it as `schema` (for restoring a
   * backup). Call the returned function to detach it again.
   */
  attachBytes(schema: string, bytes: Uint8Array): () => void {
    this.ensureOpen();
    if (!/^\w+$/.test(schema)) throw new Error('Bad schema name');
    const other = new this.SQL.Database(bytes);
    const file = (other as unknown as { filename: string }).filename;
    this.busy++;
    try {
      this.raw.exec(`ATTACH DATABASE '/${file}' AS ${schema};`);
    } catch (e) {
      this.busy--;
      other.close();
      throw e;
    }
    return () => {
      try {
        this.raw.exec(`DETACH DATABASE ${schema};`);
      } finally {
        other.close();
        this.busy--;
        this.touch();
      }
    };
  }

  async close(): Promise<void> {
    if (this.closed) return;
    if (this.timer) clearTimeout(this.timer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    await this.flush().catch(() => undefined);
    this.closed = true;
    setSaveWaiter(null);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onHide);
      window.removeEventListener('pagehide', this.onPageHide);
    }
    this.raw.close();
    this.onClosed?.();
  }

  /** Called once the database is closed (the web version lets go of its one-tab lock here). */
  onClosed: (() => void) | null = null;
}
