import { StoredBlob } from '../types';

/** Largest file Forward stores (videos, PDFs, APKs…). */
export const MAX_FILE_BYTES = 500 * 1024 * 1024;
/** Files up to this size are stored in one piece; bigger ones in PART_BYTES pieces. */
export const INLINE_MAX_BYTES = 8 * 1024 * 1024;
export const PART_BYTES = 4 * 1024 * 1024;
/**
 * Largest file read into memory in one go (photos, animated GIFs). Bigger
 * videos and files are read piece by piece instead; a photo this big is refused.
 */
export const MAX_WHOLE_READ_BYTES = 50 * 1024 * 1024;

export class FileTooLargeError extends Error {
  constructor(
    readonly size: number,
    /** The limit that was crossed. */
    readonly limit: number = MAX_FILE_BYTES,
  ) {
    super('File is too large');
    this.name = 'FileTooLargeError';
  }
}

export interface PreparedImage {
  original: StoredBlob;
  thumb?: StoredBlob;
}
