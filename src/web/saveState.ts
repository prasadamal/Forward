/**
 * How the web version's vault writes are going, for the parts of the app that
 * report a save (toasts) or end a session (lock). On the phone apps nothing is
 * registered: writes there finish before the call returns, so everything
 * reads as saved.
 */

export type SaveProblem = 'retrying' | 'recovered' | 'changed-elsewhere';

let waiter: (() => Promise<boolean>) | null = null;
let problemHandler: ((p: SaveProblem) => void) | null = null;

/** The open web database registers how to wait for its pending write. */
export function setSaveWaiter(fn: (() => Promise<boolean>) | null): void {
  waiter = fn;
  latest = null;
}

/** Resolves true once every change so far is on the device, false if writing it failed. */
export function whenSaved(): Promise<boolean> {
  return waiter ? waiter().catch(() => false) : Promise.resolve(true);
}

export function setSaveProblemHandler(fn: ((p: SaveProblem) => void) | null): void {
  problemHandler = fn;
}

let latest: SaveProblem | null = null;

/** The problem writes are having now, if any. */
export function currentSaveProblem(): SaveProblem | null {
  return latest;
}

export function reportSaveProblem(p: SaveProblem): void {
  latest = p === 'recovered' ? null : p;
  try {
    problemHandler?.(p);
  } catch {
    // never let a report break a write
  }
}

/** Another tab or window saved this vault after this tab opened it. */
export class VaultChangedElsewhereError extends Error {
  constructor() {
    super('Adukku was changed in another tab or window. Reload this page to see the latest, then make your change again.');
    this.name = 'VaultChangedElsewhereError';
  }
}
