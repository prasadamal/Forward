import { useEffect, useRef } from 'react';
import { navigationRef } from './navigationRef';

/**
 * The browser's Back button, which on an Android phone is the phone's Back too.
 *
 * All pages of the web version share one address. The browser would only know "Adukku" and whatever was open before
 * it, so Back would leave from any page, close the vault and drop what is being typed. Instead every page and panel
 * opened on top of the first page adds a step to the browser's history, and Back closes the top one.
 */

const panels: { close: () => void }[] = [];
/** The step of the browser's history we are on: how many pages and panels were open when it was made. */
let step = 0;
let queued = false;

const stepOf = (state: unknown): number => Number((state as { adukku?: number } | null)?.adukku) || 0;

/** Pages and panels open now on top of the first page. None on the lock screen. */
function openNow(): number {
  if (!navigationRef.isReady()) return panels.length;
  const pages = navigationRef.getRootState();
  return panels.length + pages.index + (pages.routes[0]?.state?.index ? 1 : 0); // a tab other than the first counts too
}

/** Gives the browser as many steps as there are pages and panels open, after everything that changes in one go. */
function keepInStep(): void {
  if (queued) return;
  queued = true;
  setTimeout(() => {
    queued = false;
    const now = openNow();
    if (now < step) window.history.go(now - step);
    while (step < now) window.history.pushState({ adukku: ++step }, '');
    step = now;
  }, 0);
}

function onPopState(event: PopStateEvent): void {
  step = stepOf(event.state);
  let back = openNow() - step;
  // Panels lie over the pages, the last one on top.
  for (const panel of [...panels].reverse()) if (back-- > 0) panel.close();
  while (back-- > 0 && navigationRef.isReady() && navigationRef.canGoBack()) navigationRef.goBack();
  // A page may have stayed ("Discard changes?"), and Forward has nowhere to go: put the browser's steps right again.
  keepInStep();
}

/** `moves` goes up with every page change. */
export function useBrowserBack(ready: boolean, moves: number): void {
  useEffect(() => {
    // The page was reloaded on one of our steps: Adukku starts on its first page, so go back to the first step too.
    const was = stepOf(window.history.state);
    if (was) {
      window.history.replaceState(null, '');
      window.history.go(-was);
    }
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  useEffect(keepInStep, [ready, moves]);
}

/** Back closes this panel or dialog while it is open. */
export function useBackCloses(open: boolean, close: () => void): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return;
    const panel = { close: () => latest.current() };
    panels.push(panel);
    keepInStep();
    return () => {
      panels.splice(panels.indexOf(panel), 1);
      keepInStep();
    };
  }, [open]);
}

/** Closing the tab or reloading it with something half-written: the browser asks first. */
export function useAskBeforeClosing(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    const ask = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true; // older browsers
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [on]);
}
