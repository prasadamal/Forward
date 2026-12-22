import { useEffect, useRef } from 'react';
import { IncomingShare } from '../types';
import { newId } from '../utils/ids';

/**
 * Web version. On Android, once Adukku is installed from Chrome ("Add to Home
 * screen" / "Install app"), it appears in the share sheet. The browser hands
 * what was shared to Adukku's offline helper (public/sw.js) on the phone, which
 * keeps it on the device and opens the app; the address only says "?shared=1".
 * iPhone browsers don't offer this, so there people paste or use the + button.
 */

const SHARE_CACHE = 'adukku-share';

interface Shared {
  title?: string;
  text?: string;
  url?: string;
}

async function takeSharedFromDevice(): Promise<Shared | null> {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(SHARE_CACHE);
    const keys = await cache.keys();
    const hit = keys.find(k => new URL(k.url).pathname.endsWith('/__shared'));
    if (!hit) return null;
    const res = await cache.match(hit);
    await cache.delete(hit); // used once, then gone
    return res ? ((await res.json()) as Shared) : null;
  } catch {
    return null;
  }
}

/** Older installs shared through the address (before the helper took over); read and clear it. */
function takeSharedFromAddress(): Shared | null {
  const params = new URLSearchParams(window.location.search);
  const title = params.get('share_title') ?? '';
  const text = params.get('share_text') ?? '';
  const url = params.get('share_url') ?? '';
  return title || text || url ? { title, text, url } : null;
}

export function useShareIntake(onShare: (share: IncomingShare) => void, _onUnreadable?: () => void): void {
  const latest = useRef(onShare);
  latest.current = onShare;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const fromAddress = takeSharedFromAddress();
    const flagged = new URLSearchParams(window.location.search).has('shared');
    if (fromAddress || flagged) {
      // Clear the address so a reload doesn't save it twice, and nothing shared stays in history.
      window.history.replaceState(null, '', window.location.pathname + window.location.hash);
    }
    void (async () => {
      const shared = fromAddress ?? (await takeSharedFromDevice());
      if (!shared) return;
      const title = shared.title?.trim() ?? '';
      const text = shared.text?.trim() ?? '';
      const url = shared.url?.trim() ?? '';
      if (!title && !text && !url) return;
      const body = [text, url && !text.includes(url) ? url : ''].filter(Boolean).join('\n');
      latest.current({
        id: newId(),
        receivedAt: Date.now(),
        text: body || title,
        subject: title || undefined,
        files: [],
        origin: 'share',
      });
    })();
  }, []);
}
