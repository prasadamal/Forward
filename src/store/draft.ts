import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { navigationRef } from '../navigation/navigationRef';
import { CardKind, ItemType } from '../types';
import { whenSaved } from '../web/saveState';
import { getSession, hasSession, keepOpen } from './session';
import { useVault } from './vault';

/**
 * Something half-written when the app is left. Adukku locks after a while away, and Android may close it even sooner,
 * so what is on the edit page goes into the vault at that moment (encrypted, like everything in it) and is opened
 * again after the next unlock. Saving it, or choosing "Discard", takes it out.
 */
export interface Draft {
  type: ItemType;
  /** The item being edited; none for a new one. */
  itemId?: string;
  folderId?: string;
  fields: DraftFields;
}

export interface DraftFields {
  title: string;
  text: string;
  url: string;
  sensitive: boolean;
  folderIds: string[];
  holder: string;
  expiry: string;
  issuer: string;
  kind: CardKind;
  theme: number;
  website: string;
  username: string;
  number: string;
  cvv: string;
  pin: string;
  password: string;
  totp: string;
  loginNotes: string;
  secretNote: string;
}

const KEY = 'draft';
/** The edit page that is open has one in the vault. */
let kept = false;

function write(draft: Draft | null): Promise<void> {
  kept = !!draft;
  return keepOpen(async () => {
    await getSession().repo.setMeta(KEY, draft ? JSON.stringify(draft) : '');
    await whenSaved(); // a browser may stop the page any moment now
  });
}

export async function readDraft(): Promise<Draft | null> {
  if (!hasSession()) return null;
  const json = await getSession().repo.getMeta(KEY);
  return json ? (JSON.parse(json) as Draft) : null;
}

/** It has been saved or thrown away. */
export async function forgetDraft(): Promise<void> {
  if (kept) await write(null);
}

/** For the edit page: `current` gives what is being written, or null while there is nothing to lose. */
export function useKeepDraft(current: () => Draft | null): void {
  const latest = useRef(current);
  latest.current = current;
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'background' || !hasSession()) return;
      const draft = latest.current();
      if (draft) void write(draft).catch(() => undefined);
    });
    return () => {
      sub.remove();
      // Left the page: saved or discarded. If the vault locked instead, the draft waits in it.
      if (useVault.getState().status === 'unlocked') void forgetDraft().catch(() => undefined);
    };
  }, []);
}

/**
 * After unlocking, opens what was left half-written. Something that came up by itself (a share, a tapped reminder)
 * goes first: the draft follows once that is closed. `moves` goes up with every page change.
 */
export function useDraftAgain(ready: boolean, moves: number): void {
  const looked = useRef(false);
  useEffect(() => {
    if (!ready) looked.current = false;
    if (!ready || looked.current || !navigationRef.isReady() || navigationRef.getRootState().index > 0) return;
    looked.current = true;
    readDraft()
      .then(draft => {
        if (!draft || !hasSession() || !navigationRef.isReady()) return;
        if (navigationRef.getRootState().index > 0) {
          looked.current = false; // opened meanwhile
          return;
        }
        kept = true;
        const { type, itemId, folderId, fields } = draft;
        navigationRef.navigate('EditItem', { type, itemId, folderId, draft: fields });
      })
      .catch(() => undefined);
  }, [ready, moves]);
}
