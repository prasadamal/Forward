import { useEffect, useRef } from 'react';
import { IncomingShare } from '../types';
import { newId } from '../utils/ids';

/**
 * Web version. On Android, once Adukku is installed from Chrome ("Add to Home
 * screen" / "Install app"), it appears in the share sheet: the browser opens
 * Adukku with the shared title, text and link in the address (manifest
 * share_target). iPhone browsers don't offer this, so there people paste or
 * use the + button.
 */
export function useShareIntake(onShare: (share: IncomingShare) => void): void {
  const latest = useRef(onShare);
  latest.current = onShare;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const title = params.get('share_title')?.trim() ?? '';
    const text = params.get('share_text')?.trim() ?? '';
    const url = params.get('share_url')?.trim() ?? '';
    if (!title && !text && !url) return;
    // Clear the address so a reload doesn't save it twice, and nothing shared stays in history.
    const clean = window.location.pathname + window.location.hash;
    window.history.replaceState(null, '', clean);
    const body = [text, url && !text.includes(url) ? url : ''].filter(Boolean).join('\n');
    latest.current({
      id: newId(),
      receivedAt: Date.now(),
      text: body || title,
      subject: title || undefined,
      files: [],
      origin: 'share',
    });
  }, []);
}
