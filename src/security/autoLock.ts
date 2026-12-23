import { useEffect, useRef } from 'react';
import { AppState, AppStateStatus } from 'react-native';

/**
 * Locks the vault after the app has been in the background for the
 * configured time. System sheets we open ourselves (photo picker, share
 * sheet, document picker, device-passcode prompt) briefly background the app
 * on Android, so those calls suspend auto-lock while they run.
 */

let suspended = 0;

/**
 * A sheet of ours can only hold the lock off this long. Leaving the app with one
 * open, or a sheet that never reports back, still locks the vault.
 */
export const MAX_SUSPENDED_MS = 2 * 60 * 1000;

export function suspendAutoLock(): void {
  suspended++;
}

export function resumeAutoLock(): void {
  suspended = Math.max(0, suspended - 1);
}

export async function withAutoLockSuspended<T>(task: () => Promise<T>): Promise<T> {
  suspendAutoLock();
  try {
    return await task();
  } finally {
    resumeAutoLock();
  }
}

export function isAutoLockSuspended(): boolean {
  return suspended > 0;
}

export interface AutoLockOptions {
  enabled: boolean;
  /** 0 = lock as soon as the app is backgrounded. */
  seconds: number;
  lock: () => void;
  /** The app left the screen with the vault open. Covering it now means coming back never shows it before a lock. */
  onHide?: () => void;
  /** Called every time the app returns to the foreground (e.g. to flush the clipboard). `locking`: the time was up. */
  onForeground?: (locking: boolean) => void;
}

export function useAutoLock({ enabled, seconds, lock, onHide, onForeground }: AutoLockOptions): void {
  /** When the app left the screen, and whether one of our own sheets was open then. */
  const left = useRef<{ at: number; sheet: boolean } | null>(null);
  const latest = useRef({ enabled, seconds, lock, onHide, onForeground });
  latest.current = { enabled, seconds, lock, onHide, onForeground };

  // The vault finished opening after the app had left the screen: hide or lock it now, as leaving would have.
  useEffect(() => {
    if (!enabled || !left.current || left.current.sheet) return;
    latest.current.onHide?.();
    if (latest.current.seconds === 0) latest.current.lock();
  }, [enabled]);

  useEffect(() => {
    const onChange = (state: AppStateStatus) => {
      const { enabled: on, seconds: delay, lock: doLock, onHide: hide, onForeground: fg } = latest.current;
      if (state === 'background') {
        // Asked now, not on the way back: a picker has usually reported its result before the app is in front again.
        const sheet = isAutoLockSuspended();
        // Written down even while the vault is locked: it may finish opening after the app has left the screen.
        left.current = { at: Date.now(), sheet };
        if (!on || sheet) return;
        hide?.();
        if (delay === 0) doLock();
      } else if (state === 'active') {
        const was = left.current;
        left.current = null;
        const allowed = Math.max(delay * 1000, was?.sheet ? MAX_SUSPENDED_MS : 0);
        const locking = on && was !== null && Date.now() - was.at >= allowed;
        if (locking) doLock();
        fg?.(locking);
      }
    };
    const sub = AppState.addEventListener('change', onChange);
    return () => sub.remove();
  }, []);
}
