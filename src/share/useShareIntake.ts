import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { useLinkingURL } from 'expo-linking';
import { getScheme, getShareExtensionKey, ShareIntentModule } from 'expo-share-intent';
import { nativeShareId, parseNativeShare, shareSignature } from '../ingest/shareParser';
import { IncomingShare } from '../types';
import { newId } from '../utils/ids';
import { shareDone } from './shareDone';

/**
 * Receives content forwarded from other apps via the system share sheet.
 *
 * iPhone: the share extension saves the payload to the App Group and opens
 * forward://dataUrl=…; we ask the native module to read it, then clear it there.
 * Android: the native module keeps every share until we say it is saved, also one
 * that came before JavaScript was running (see shareDone, patches/expo-share-intent).
 *
 * Each payload is handed to `onShare` once. `onUnreadable` says that something
 * was shared but there was nothing in it we could read.
 */
export function useShareIntake(onShare: (share: IncomingShare) => void, onUnreadable: () => void): void {
  const url = useLinkingURL();
  const latest = useRef({ onShare, onUnreadable });
  latest.current = { onShare, onUnreadable };
  const recent = useRef<{ sig: string; at: number }[]>([]);

  useEffect(() => {
    const mod = ShareIntentModule;
    if (!mod) return;
    const changeSub = mod.addListener('onChange', event => {
      const id = nativeShareId(event.value) ?? newId();
      const share = parseNativeShare(event.value, id);
      if (Platform.OS === 'ios') {
        try {
          void mod.clearShareIntent(getShareExtensionKey({}));
        } catch {
          // ignore
        }
      }
      if (!share) {
        shareDone(id);
        return latest.current.onUnreadable();
      }
      // Native code can emit the same payload twice (link + app-active refresh).
      const sig = shareSignature(share);
      const now = Date.now();
      recent.current = recent.current.filter(r => now - r.at < 10_000);
      if (recent.current.some(r => r.sig === sig)) return shareDone(id);
      recent.current.push({ sig, at: now });
      latest.current.onShare({ ...share, origin: 'share' });
    });
    const errorSub = mod.addListener('onError', () => {
      console.warn('[share] could not read shared content'); // never log the content itself
      latest.current.onUnreadable();
    });
    return () => {
      changeSub.remove();
      errorSub.remove();
    };
  }, []);

  // iPhone: every share arrives as a forward://dataUrl=… link of its own. Read each link once: reading an
  // old one again, after the next share was written, can crash the module.
  const handledUrls = useRef(new Set<string>());
  useEffect(() => {
    const mod = ShareIntentModule;
    if (!mod || Platform.OS !== 'ios' || !url) return;
    const scheme = getScheme({});
    if (!scheme || !url.includes(`${scheme}://dataUrl=`) || handledUrls.current.has(url)) return;
    handledUrls.current.add(url);
    read(mod.getShareIntent(url), latest.current.onUnreadable);
  }, [url]);

  // Android: ask when the app starts or comes to the front, and when the module says a share has arrived.
  useEffect(() => {
    const mod = ShareIntentModule;
    if (!mod || Platform.OS !== 'android') return;
    const ask = () => read(mod.getShareIntent(''), latest.current.onUnreadable);
    const arrivedSub = mod.addListener('onStateChange', event => {
      if (event.value === 'pending') ask();
    });
    ask();
    const activeSub = AppState.addEventListener('change', state => {
      if (state === 'active') ask();
    });
    return () => {
      arrivedSub.remove();
      activeSub.remove();
    };
  }, []);
}

/** The library's types say this returns text; it is a promise that only ever fails or finishes. */
function read(reading: unknown, onUnreadable: () => void): void {
  Promise.resolve(reading).catch(() => {
    console.warn('[share] could not read shared content');
    onUnreadable();
  });
}
