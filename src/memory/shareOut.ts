import { Share } from 'react-native';
import * as Sharing from 'expo-sharing';
import type { Item } from '../types';
import type { FolderTree } from '../folders/tree';
import { withAutoLockSuspended } from '../security/autoLock';
import { deleteQuietly, writeMemoryFile } from '../ingest/media';
import { buildContextPack, ContextPack, memoryFileName } from './contextPack';

/**
 * Hands a Context Pack to another app, only when the user taps Share. Forward
 * itself never sends it anywhere: the system share sheet lets the user pick
 * ChatGPT, Claude, Gemini, notes, email or anything else.
 */
export async function shareContextText(text: string): Promise<void> {
  await withAutoLockSuspended(() => Share.share({ message: text }));
}

/**
 * Writes `forward-memory-<scope>-<date>.md` to the app cache, opens the share
 * sheet, then deletes the file (SECURITY.md: temporary files are removed after
 * sharing and again on lock). Returns the pack, or null when nothing can be shared.
 */
export async function shareMemoryFile(
  items: readonly Item[],
  options: { tree: FolderTree; scope?: string; now?: number },
): Promise<ContextPack | null> {
  const now = options.now ?? Date.now();
  const pack = buildContextPack(items, { tree: options.tree, scope: options.scope, kind: 'file', now });
  if (!pack.included.length) return null;
  const uri = writeMemoryFile(pack.text, memoryFileName(options.scope, now));
  try {
    await withAutoLockSuspended(() =>
      Sharing.shareAsync(uri, {
        mimeType: 'text/markdown',
        UTI: 'net.daringfireball.markdown',
        dialogTitle: 'Save or send your AI memory file',
      }),
    );
  } finally {
    deleteQuietly(uri);
  }
  return pack;
}
