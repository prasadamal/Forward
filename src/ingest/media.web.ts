import { StoredBlob } from '../types';
import { blobUrl, revokeAllBlobs, revokeBlob } from '../web/files';
import { FileTooLargeError, PART_BYTES, PreparedImage } from './mediaTypes';

export { FileTooLargeError };
export type { PreparedImage };

/**
 * Web version of file and image handling. Picked files arrive as Blob URLs;
 * everything stored goes into the encrypted vault, and decrypted copies for
 * viewing or sharing are Blob URLs that are revoked after use and on lock.
 *
 * The whole vault sits in the browser's memory while open, so files are capped
 * lower than on the phone.
 */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

const MAX_IMAGE_SIDE = 2560;
const THUMB_SIDE = 480;
const REENCODE_ABOVE_BYTES = 4 * 1024 * 1024;

const sizes = new Map<string, number>();

export function fileSize(uri: string): number | undefined {
  return sizes.get(uri);
}

async function fetchBlob(uri: string): Promise<Blob> {
  const res = await fetch(uri);
  if (!res.ok && res.status !== 0) throw new Error(`Could not read the file (${res.status})`);
  const blob = await res.blob();
  sizes.set(uri, blob.size);
  return blob;
}

export async function readFileBytes(uri: string): Promise<Uint8Array> {
  const blob = await fetchBlob(uri);
  if (blob.size > MAX_FILE_BYTES) throw new FileTooLargeError(blob.size, MAX_FILE_BYTES);
  return new Uint8Array(await blob.arrayBuffer());
}

export async function* readFileChunks(uri: string, partBytes = PART_BYTES): AsyncGenerator<Uint8Array> {
  const blob = await fetchBlob(uri);
  if (blob.size > MAX_FILE_BYTES) throw new FileTooLargeError(blob.size, MAX_FILE_BYTES);
  for (let at = 0; at < blob.size; at += partBytes) {
    yield new Uint8Array(await blob.slice(at, at + partBytes).arrayBuffer());
  }
}

/** Picked files are the browser's own temporary Blob URLs; nothing on disk to clean up. */
export function deleteImportedCopy(uri: string | undefined): void {
  revokeBlob(uri);
}

export function deleteQuietly(uri: string | undefined): void {
  revokeBlob(uri);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('This image can’t be read in the browser'));
    img.src = src;
  });
}

async function scaled(img: HTMLImageElement, maxSide: number, quality: number): Promise<StoredBlob> {
  const w0 = img.naturalWidth;
  const h0 = img.naturalHeight;
  const ratio = Math.min(1, maxSide / Math.max(w0, h0));
  const width = Math.max(1, Math.round(w0 * ratio));
  const height = Math.max(1, Math.round(h0 * ratio));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');
  ctx.drawImage(img, 0, 0, width, height);
  const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', quality));
  if (!blob) throw new Error('Could not encode the image');
  return { mime: 'image/jpeg', data: new Uint8Array(await blob.arrayBuffer()), width, height };
}

export async function prepareImage(
  uri: string,
  mime: string,
  size?: number,
  width?: number,
  height?: number,
): Promise<PreparedImage> {
  const bytes = await readFileBytes(uri);
  const isGif = /gif/i.test(mime);
  let img: HTMLImageElement | null = null;
  try {
    img = await loadImage(uri);
  } catch {
    img = null;
  }
  const w = img?.naturalWidth || width;
  const h = img?.naturalHeight || height;
  const tooBig = (w && h && Math.max(w, h) > MAX_IMAGE_SIDE) || (size ?? bytes.length) > REENCODE_ABOVE_BYTES;
  let original: StoredBlob = { mime, data: bytes, width: w, height: h };
  if (img && !isGif && (tooBig || /hei[cf]/i.test(mime))) original = await scaled(img, MAX_IMAGE_SIDE, 0.85);
  let thumb: StoredBlob | undefined;
  if (img) {
    try {
      thumb = await scaled(img, THUMB_SIDE, 0.7);
    } catch {
      thumb = undefined;
    }
  }
  return { original, thumb };
}

/** Most sites don't let a web page download their images (CORS), so this usually returns null. */
export async function downloadThumbnail(url: string): Promise<StoredBlob | null> {
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (blob.size > 8 * 1024 * 1024 || !blob.type.startsWith('image/')) return null;
    const local = URL.createObjectURL(blob);
    try {
      return await scaled(await loadImage(local), THUMB_SIDE, 0.7);
    } finally {
      URL.revokeObjectURL(local);
    }
  } catch {
    return null;
  }
}

function mimeFor(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = {
    mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', pdf: 'application/pdf', jpg: 'image/jpeg',
    jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', md: 'text/markdown', txt: 'text/plain',
  };
  return map[ext] ?? 'application/octet-stream';
}

export function writeTempFile(bytes: Uint8Array, name: string): string {
  return blobUrl(bytes, mimeFor(name), name);
}

export async function writeTempFileStreamed(
  name: string,
  write: (sink: (bytes: Uint8Array) => void) => Promise<unknown>,
): Promise<string> {
  const parts: Uint8Array[] = [];
  await write(bytes => parts.push(bytes.slice()));
  return blobUrl(parts, mimeFor(name), name);
}

export function clearOpenedFiles(): void {
  revokeAllBlobs();
}

export function writeMemoryFile(text: string, name: string): string {
  return blobUrl(new TextEncoder().encode(text), 'text/markdown', name);
}

export function clearMemoryFiles(): void {
  // Memory files are Blob URLs; clearOpenedFiles revokes them all.
}

export function clearLeftoverTempFiles(): void {
  // Nothing outlives the page on the web.
}

export function clearLeftoverShares(): void {
  // The same here.
}
