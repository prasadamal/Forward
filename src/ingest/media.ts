import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { ImageRef } from 'expo-image-manipulator';
import { StoredBlob } from '../types';
import { newId } from '../utils/ids';
import { FileTooLargeError, MAX_FILE_BYTES, MAX_WHOLE_READ_BYTES, PART_BYTES, PreparedImage } from './mediaTypes';

export { FileTooLargeError, MAX_FILE_BYTES };
export type { PreparedImage };

/**
 * File and image handling for imports. Everything that ends up in the vault is
 * read into memory and stored inside the encrypted database; temporary
 * plaintext copies are deleted as soon as they're no longer needed.
 */

/** Images larger than this (pixels on the long side) are scaled down. */
const MAX_IMAGE_SIDE = 2560;
const THUMB_SIDE = 480;
/** Re-encode images above this size even if their dimensions are fine. */
const REENCODE_ABOVE_BYTES = 4 * 1024 * 1024;

export function fileSize(uri: string): number | undefined {
  try {
    const f = new File(uri);
    return f.exists ? f.size : undefined;
  } catch {
    return undefined;
  }
}

export async function readFileBytes(uri: string): Promise<Uint8Array> {
  const size = fileSize(uri);
  // Whole-file reads are for photos and small files only; big ones go through readFileChunks.
  if (size !== undefined && size > MAX_WHOLE_READ_BYTES) throw new FileTooLargeError(size, MAX_WHOLE_READ_BYTES);
  const bytes = await new File(uri).bytes();
  if (bytes.length > MAX_WHOLE_READ_BYTES) throw new FileTooLargeError(bytes.length, MAX_WHOLE_READ_BYTES);
  return bytes;
}

/**
 * Reads a file a piece at a time (for big videos and files), so it never has
 * to fit in memory at once. Stops with FileTooLargeError past the limit.
 */
export async function* readFileChunks(uri: string, partBytes = PART_BYTES): AsyncGenerator<Uint8Array> {
  // The handle opens files for reading and writing. A file we may not write to (read-only
  // location) is first copied natively into our cache, and that copy is deleted afterwards.
  let copy: string | undefined;
  let handle: ReturnType<File['open']>;
  try {
    handle = new File(uri).open();
  } catch {
    const dir = new Directory(Paths.cache, OPEN_DIR, newId());
    dir.create({ intermediates: true, idempotent: true });
    const target = new File(dir, safeName(uri.split('/').pop() || 'import'));
    new File(uri).copy(target);
    copy = target.uri;
    handle = target.open();
  }
  let total = 0;
  try {
    for (;;) {
      const bytes = handle.readBytes(partBytes);
      if (!bytes.length) break;
      total += bytes.length;
      if (total > MAX_FILE_BYTES) throw new FileTooLargeError(total);
      yield bytes;
      if (bytes.length < partBytes) break;
    }
  } finally {
    handle.close();
    deleteQuietly(copy);
  }
}

function containerUris(): string[] {
  const uris = [Paths.cache.uri];
  try {
    for (const dir of Object.values(Paths.appleSharedContainers ?? {})) uris.push(dir.uri);
  } catch {
    // not available on this platform
  }
  return uris.map(u => (u.endsWith('/') ? u : `${u}/`));
}

/**
 * Deletes a file handed to us by the share sheet or a picker, but only if it is
 * our own temporary copy (cache or app-group container) — never a user's file.
 */
export function deleteImportedCopy(uri: string | undefined): void {
  if (!uri) return;
  // iOS reports app-group paths both with and without the /private prefix.
  const norm = (u: string) => u.replace(/^file:\/\/+/, 'file:///').replace(/^file:\/\/\/private\//, 'file:///');
  const target = norm(uri);
  if (!containerUris().some(prefix => target.startsWith(norm(prefix)))) return;
  deleteQuietly(uri);
}

/** Deletes a temporary file; never throws. */
export function deleteQuietly(uri: string | undefined): void {
  if (!uri || !uri.startsWith('file://')) return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // ignore
  }
}

async function scaled(
  uri: string,
  maxSide: number,
  width: number | undefined,
  height: number | undefined,
  compress: number,
): Promise<{ blob: StoredBlob; tmpUri: string }> {
  let source: string | ImageRef = uri;
  if (!width || !height) {
    // Unknown size (a downloaded preview picture, some shared photos): measure it. Guessing blew small
    // pictures up to maxSide and treated every upright one as a wide one.
    const measured = await ImageManipulator.manipulate(uri).renderAsync();
    width = measured.width;
    height = measured.height;
    source = measured;
  }
  const ctx = ImageManipulator.manipulate(source);
  if (Math.max(width, height) > maxSide) {
    ctx.resize(width >= height ? { width: maxSide } : { height: maxSide });
  }
  const image = await ctx.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress });
  const data = await new File(saved.uri).bytes();
  return { blob: { mime: 'image/jpeg', data, width: saved.width, height: saved.height }, tmpUri: saved.uri };
}

/**
 * Reads an image for storage. GIFs are kept as-is (animated memes!); very
 * large photos and HEIC images are re-encoded as JPEG. A small JPEG thumbnail
 * is generated for lists.
 */
export async function prepareImage(
  uri: string,
  mime: string,
  size?: number,
  width?: number,
  height?: number,
): Promise<PreparedImage> {
  const temps: string[] = [];
  try {
    const isGif = /gif/i.test(mime);
    const isHeic = /hei[cf]/i.test(mime);
    const bytesSize = size ?? fileSize(uri) ?? 0;
    const tooBig = (width && height && Math.max(width, height) > MAX_IMAGE_SIDE) || bytesSize > REENCODE_ABOVE_BYTES;

    let original: StoredBlob;
    if (!isGif && (isHeic || tooBig)) {
      const r = await scaled(uri, MAX_IMAGE_SIDE, width, height, 0.85);
      temps.push(r.tmpUri);
      original = r.blob;
    } else {
      original = { mime, data: await readFileBytes(uri), width, height };
    }

    let thumb: StoredBlob | undefined;
    try {
      const t = await scaled(uri, THUMB_SIDE, width ?? original.width, height ?? original.height, 0.7);
      temps.push(t.tmpUri);
      thumb = t.blob;
      if (!original.width || !original.height) {
        // Derive the original's dimensions from the thumbnail's aspect ratio when unknown.
        original = { ...original, width: original.width ?? width, height: original.height ?? height };
      }
    } catch {
      thumb = undefined;
    }
    return { original, thumb };
  } finally {
    temps.forEach(deleteQuietly);
  }
}

/** Downloads a preview image (e.g. a YouTube thumbnail) and returns a small JPEG. */
export async function downloadThumbnail(url: string): Promise<StoredBlob | null> {
  const dir = new Directory(Paths.cache, 'previews');
  const temps: string[] = [];
  try {
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const dest = new File(dir, `${newId()}.img`);
    const file = await File.downloadFileAsync(url, dest, { idempotent: true });
    temps.push(file.uri);
    if (file.size > 8 * 1024 * 1024) return null;
    const t = await scaled(file.uri, THUMB_SIDE, undefined, undefined, 0.7);
    temps.push(t.tmpUri);
    return t.blob;
  } catch {
    return null;
  } finally {
    temps.forEach(deleteQuietly);
  }
}

const OPEN_DIR = 'opened';

function safeName(name: string): string {
  return name.replace(/[^\w.\- ]+/g, '_').slice(-80) || 'file';
}

/**
 * Writes decrypted bytes to a temporary file so another app (or the video
 * player) can open it. Call `clearOpenedFiles()` when locking.
 */
export function writeTempFile(bytes: Uint8Array, name: string): string {
  const dir = new Directory(Paths.cache, OPEN_DIR, newId());
  dir.create({ intermediates: true, idempotent: true });
  const file = new File(dir, safeName(name));
  file.write(bytes);
  return file.uri;
}

/**
 * Like writeTempFile, but the bytes arrive piece by piece (big files). The
 * same rules apply: cache folder, deleted after use and on lock.
 */
export async function writeTempFileStreamed(
  name: string,
  write: (sink: (bytes: Uint8Array) => void) => Promise<unknown>,
): Promise<string> {
  const dir = new Directory(Paths.cache, OPEN_DIR, newId());
  dir.create({ intermediates: true, idempotent: true });
  const file = new File(dir, safeName(name));
  file.create();
  const handle = file.open();
  try {
    await write(bytes => handle.writeBytes(bytes));
  } catch (e) {
    handle.close();
    deleteQuietly(file.uri);
    throw e;
  }
  handle.close();
  return file.uri;
}

export function clearOpenedFiles(): void {
  removeCacheDir(OPEN_DIR);
}

const MEMORY_DIR = 'memory';

/**
 * Writes an AI memory file (Markdown) to the cache so the share sheet can hand
 * it to another app. Delete it with `deleteQuietly` once shared; locking and
 * the next launch clear the folder too (`clearMemoryFiles`).
 */
export function writeMemoryFile(text: string, name: string): string {
  const dir = new Directory(Paths.cache, MEMORY_DIR, newId());
  dir.create({ intermediates: true, idempotent: true });
  const file = new File(dir, safeName(name));
  file.write(text);
  return file.uri;
}

export function clearMemoryFiles(): void {
  removeCacheDir(MEMORY_DIR);
}

function removeCacheDir(name: string): void {
  try {
    const dir = new Directory(Paths.cache, name);
    if (dir.exists) dir.delete();
  } catch {
    // ignore
  }
}

/**
 * Removes every temporary file Adukku may have left in its cache: decrypted
 * copies opened in other apps, downloaded preview images, exported backups and AI memory files.
 * Locking already clears these; this covers the app being killed (or crashing)
 * while the vault was open, which would otherwise leave decrypted files behind.
 */
export function clearLeftoverTempFiles(): void {
  removeCacheDir(OPEN_DIR);
  removeCacheDir('previews');
  removeCacheDir('backups');
  removeCacheDir(MEMORY_DIR);
  // Copies made by the file picker (an imported passwords CSV, a backup) if the app
  // closed before it could delete them.
  removeCacheDir('DocumentPicker');
}

/**
 * Removes the copies of files that other apps shared in (Android, see patches/expo-share-intent) if Adukku closed
 * before they were saved. Only for the very start of the app: later ones may still be waiting for the vault to open.
 */
export function clearLeftoverShares(): void {
  removeCacheDir('shared');
}
