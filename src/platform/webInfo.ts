import { Platform } from 'react-native';

/** Facts about the browser the web version runs in. All false on the phone apps. */

export function isIOSBrowser(): boolean {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  // iPadOS reports itself as a Mac; a touch screen gives it away.
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1);
}

/** Opened from the Home Screen as an installed app, not in a browser tab. */
export function isInstalledWebApp(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || !!window.matchMedia?.('(display-mode: standalone)').matches;
}

/** How to add Adukku to the Home Screen on this device, in one sentence. */
export function installHint(): string {
  if (isIOSBrowser()) {
    return 'In Safari, tap the Share button, then “Add to Home Screen”. Adukku then opens like an app and the browser keeps your vault.';
  }
  return 'In Chrome, open the ⋮ menu and tap “Install app” (or “Add to Home screen”). Adukku then opens like an app and shows up in the Share menu.';
}
