import { VaultRepository } from '../db/repository';
import { IncomingShare, Item, ItemType, StoredBlob, VaultSettings } from '../types';
import { draftsFromShare, ItemDraft } from './drafts';
import { LinkPreview } from './linkPreview';
import { autoFileItem, classifyInputFor, pruneEmptyAutoFolders } from '../organizer/fileItem';
import { tidy } from '../organizer/text';
import { FileTooLargeError, INLINE_MAX_BYTES, MAX_FILE_BYTES, PreparedImage } from './mediaTypes';

export type IngestOutcome =
  | { status: 'saved'; itemId: string; type: ItemType }
  | { status: 'duplicate'; itemId: string; type: ItemType }
  | { status: 'failed'; reason: string; name?: string; /** For 'too-large': the limit crossed. */ limit?: number };

/** Platform services, injected so the pipeline can be tested without native modules. */
export interface IngestDeps {
  repo: VaultRepository;
  settings: () => VaultSettings;
  fetchPreview: (url: string) => Promise<LinkPreview>;
  downloadThumbnail: (url: string) => Promise<StoredBlob | null>;
  prepareImage: (uri: string, mime: string, size?: number, width?: number, height?: number) => Promise<PreparedImage>;
  readFileBytes: (uri: string) => Promise<Uint8Array>;
  /** Reads a big file piece by piece. */
  readFileChunks: (uri: string) => AsyncIterable<Uint8Array>;
  /** Size of a file on disk, if known. */
  fileSize: (uri: string) => number | undefined;
  /** Deletes our temporary copy of an imported file (never user files). */
  deleteImportedCopy: (uri: string) => void;
  now: () => number;
  /** Called whenever an item or the folder list changed, so the UI can refresh. */
  onChange: () => void;
}

/** Saves one draft, then sorts it into folders. */
async function saveDraft(draft: ItemDraft, deps: IngestDeps, folderId?: string): Promise<IngestOutcome> {
  let stored: Awaited<ReturnType<typeof storeDraft>>;
  try {
    stored = await storeDraft(draft, deps, folderId);
  } finally {
    // Our plaintext copy goes once its bytes are in the vault (or the save failed), and not before.
    if (draft.file) deps.deleteImportedCopy(draft.file.uri);
    if (draft.file?.thumbnailUri) deps.deleteImportedCopy(draft.file.thumbnailUri);
  }
  if (!('item' in stored)) return stored;
  const { item } = stored;

  if (!folderId && deps.settings().autoFile) {
    try {
      await autoFileItem(deps.repo, item.id, classifyInputFor(item, { hint: draft.hint }));
    } catch {
      // Saved, just not sorted: it waits in the Inbox. Calling it a failure would invite a second copy.
    }
  }
  return { status: 'saved', itemId: item.id, type: item.type };
}

async function storeDraft(draft: ItemDraft, deps: IngestDeps, folderId?: string): Promise<IngestOutcome | { item: Item }> {
  const { repo } = deps;

  if (draft.type === 'link' && draft.url) {
    const existing = await repo.findByUrl(draft.url);
    if (existing) {
      // Keep any new note the user shared along with the link.
      if (draft.text && !existing.text.includes(draft.text)) {
        await repo.updateItem(existing.id, { text: [existing.text, draft.text].filter(Boolean).join('\n\n') });
      }
      return { status: 'duplicate', itemId: existing.id, type: existing.type };
    }
  }

  const blobs: { kind: 'original' | 'thumb'; blob: StoredBlob }[] = [];
  const file = draft.file;
  // Big videos and files are stored in pieces after the item exists (see below).
  const fileSize = file && draft.type !== 'image' ? (file.size ?? deps.fileSize(file.uri)) : undefined;
  // Unknown size: stream it too, so nothing big is ever read whole by accident.
  const streamed = !!file && draft.type !== 'image' && (fileSize === undefined || fileSize > INLINE_MAX_BYTES);
  if (file && fileSize !== undefined && fileSize > MAX_FILE_BYTES) {
    return { status: 'failed', reason: 'too-large', name: file.name, limit: MAX_FILE_BYTES };
  }
  if (file && !streamed) {
    try {
      if (draft.type === 'image') {
        const img = await deps.prepareImage(file.uri, file.mimeType, file.size, file.width, file.height);
        blobs.push({ kind: 'original', blob: img.original });
        if (img.thumb) blobs.push({ kind: 'thumb', blob: img.thumb });
      } else {
        const data = await deps.readFileBytes(file.uri);
        blobs.push({
          kind: 'original',
          blob: { mime: file.mimeType, data, width: file.width, height: file.height },
        });
      }
    } catch (e) {
      if (e instanceof FileTooLargeError) return { status: 'failed', reason: 'too-large', name: file.name, limit: e.limit };
      return { status: 'failed', reason: 'unreadable', name: file.name };
    }
  }

  const original = blobs.find(b => b.kind === 'original')?.blob;
  const item = await repo.createItem({
    type: draft.type,
    title: tidy(draft.title, 140),
    text: draft.text,
    url: draft.url,
    source: draft.source,
    filing: folderId ? 'manual' : 'auto',
    folderIds: folderId ? [folderId] : [],
    meta: {
      ...(draft.type === 'link' ? { link: { autoTitle: draft.titleIsGuess } } : {}),
      ...(file && streamed
        ? { media: { mime: file.mimeType, size: fileSize!, width: file.width, height: file.height, fileName: file.name } }
        : {}),
      ...(file && original
        ? {
            media: {
              mime: original.mime,
              size: original.data.length,
              width: original.width,
              height: original.height,
              fileName: file.name,
            },
          }
        : {}),
    },
    blobs,
  });

  if (file && streamed) {
    try {
      await repo.putBlobParts(item.id, 'original', { mime: file.mimeType, width: file.width, height: file.height }, deps.readFileChunks(file.uri));
    } catch (e) {
      await repo.deleteItems([item.id]);
      if (e instanceof FileTooLargeError) return { status: 'failed', reason: 'too-large', name: file.name, limit: e.limit };
      return { status: 'failed', reason: 'unreadable', name: file.name };
    }
  }
  return { item };
}

/** Saves everything in a share. Link previews are fetched afterwards by `enrichLink`. */
export async function ingestShare(share: IncomingShare, deps: IngestDeps): Promise<IngestOutcome[]> {
  const outcomes: IngestOutcome[] = [];
  for (const draft of draftsFromShare(share)) {
    try {
      outcomes.push(await saveDraft(draft, deps, share.folderId));
    } catch (e) {
      outcomes.push({ status: 'failed', reason: 'error', name: draft.file?.name ?? draft.title });
    }
  }
  deps.onChange();
  return outcomes;
}

/**
 * Fetches a link's title, description and thumbnail from the site itself, then
 * re-files the item if the user hasn't moved it by hand. Safe to call offline.
 */
export async function enrichLink(itemId: string, deps: IngestDeps): Promise<void> {
  const { repo } = deps;
  if (!deps.settings().linkPreviews) return;
  const item = await repo.getItem(itemId);
  if (!item?.url || item.trashedAt) return;

  const preview = await deps.fetchPreview(item.url);
  // Nothing came back (offline, Instagram's login wall…): note that we tried, so the receipt stops
  // saying "Reading the link…" and asks for a word instead. previewAt stays unset, so it's retried later.
  if (!preview.title && !preview.description && !preview.imageUrl && !preview.author) {
    const latest = await repo.getItem(itemId);
    if (latest) {
      await repo.updateItem(itemId, {
        meta: { ...latest.meta, link: { ...latest.meta.link, previewTriedAt: deps.now() } },
      });
      deps.onChange();
    }
    return;
  }
  const fresh = await repo.getItem(itemId);
  if (!fresh) return;

  const link = {
    ...fresh.meta.link,
    siteName: preview.siteName ?? fresh.meta.link?.siteName,
    author: preview.author ?? fresh.meta.link?.author,
    description: preview.description ? tidy(preview.description, 600) : fresh.meta.link?.description,
    imageUrl: preview.imageUrl ?? fresh.meta.link?.imageUrl,
    finalUrl: preview.finalUrl ?? fresh.meta.link?.finalUrl,
    previewAt: deps.now(),
  };
  const replaceTitle = !!preview.title && fresh.meta.link?.autoTitle !== false;
  if (replaceTitle) link.autoTitle = false;
  await repo.updateItem(itemId, {
    meta: { ...fresh.meta, link },
    ...(replaceTitle ? { title: tidy(preview.title, 140) } : {}),
  });

  if (preview.imageUrl && !fresh.hasThumb) {
    const thumb = await deps.downloadThumbnail(preview.imageUrl);
    if (thumb) await repo.putBlob(itemId, 'thumb', thumb);
  }

  const updated = await repo.getItem(itemId);
  if (updated && updated.filing === 'auto' && deps.settings().autoFile && (preview.title || preview.description)) {
    const before = updated.folderIds;
    const result = await autoFileItem(repo, itemId, classifyInputFor(updated));
    const dropped = before.filter(id => !result.folderIds.includes(id));
    if (dropped.length) await pruneEmptyAutoFolders(repo, dropped);
  }
  deps.onChange();
}
