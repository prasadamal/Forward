import { Unzip, UnzipInflate } from 'fflate';
import { utf8Decode } from '../utils/encoding';
import { isWantedZipEntry } from './detect';
import { SourceFile } from './types';

/** Largest single text file we read (a big Takeout CSV is a few MB). */
export const MAX_TEXT_BYTES = 64 * 1024 * 1024;
/** Total text we keep from one archive. */
export const MAX_ARCHIVE_TEXT_BYTES = 256 * 1024 * 1024;

export class ImportTooLargeError extends Error {
  constructor() {
    super('This file is too large to read.');
    this.name = 'ImportTooLargeError';
  }
}

export const isZip = (head: Uint8Array) => head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;

/**
 * Reads a picked file piece by piece. A ZIP (Instagram, Google Takeout, TikTok…)
 * is unpacked as it streams, keeping only the files that can hold saved things,
 * so even a large archive never sits in memory whole. Anything else is read as text.
 */
export async function readSourceFiles(name: string, chunks: AsyncIterable<Uint8Array>): Promise<SourceFile[]> {
  const iterator = chunks[Symbol.asyncIterator]();
  const first = await iterator.next();
  if (first.done) return [];
  const head = first.value;

  if (!isZip(head)) {
    const parts: Uint8Array[] = [head];
    let size = head.length;
    for (let r = await iterator.next(); !r.done; r = await iterator.next()) {
      size += r.value.length;
      if (size > MAX_TEXT_BYTES) throw new ImportTooLargeError();
      parts.push(r.value);
    }
    return [{ path: name, text: utf8Decode(join(parts, size)) }];
  }

  const files: SourceFile[] = [];
  let kept = 0;
  let failure: Error | null = null;
  const unzip = new Unzip(entry => {
    if (!isWantedZipEntry(entry.name)) return;
    if (entry.originalSize !== undefined && entry.originalSize > MAX_TEXT_BYTES) return;
    const parts: Uint8Array[] = [];
    let size = 0;
    entry.ondata = (err, data, final) => {
      if (err) {
        failure = err;
        return;
      }
      size += data.length;
      kept += data.length;
      if (size > MAX_TEXT_BYTES || kept > MAX_ARCHIVE_TEXT_BYTES) {
        entry.terminate();
        return;
      }
      parts.push(data);
      if (final) files.push({ path: entry.name, text: utf8Decode(join(parts, size)) });
    };
    try {
      entry.start();
    } catch {
      // compression method we can't read (rare); skip this file
    }
  });
  unzip.register(UnzipInflate);

  unzip.push(head, false);
  for (let r = await iterator.next(); !r.done; r = await iterator.next()) {
    unzip.push(r.value, false);
    if (failure) throw failure;
  }
  unzip.push(new Uint8Array(0), true);
  if (failure) throw failure;
  return files;
}

function join(parts: Uint8Array[], size: number): Uint8Array {
  if (parts.length === 1) return parts[0];
  const out = new Uint8Array(size);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}
