/**
 * Files in the web version are Blob URLs that live only while the page is open.
 * Names are remembered here so a download or share keeps a sensible file name.
 */
const names = new Map<string, string>();

export function rememberBlobName(url: string, name: string): void {
  names.set(url, name);
}

export function blobName(url: string): string | undefined {
  return names.get(url);
}

export function revokeBlob(url: string | undefined): void {
  if (!url || !url.startsWith('blob:')) return;
  names.delete(url);
  try {
    URL.revokeObjectURL(url);
  } catch {
    // ignore
  }
}

const live = new Set<string>();

/** A Blob URL for bytes, tracked so locking the vault can revoke every one. */
export function blobUrl(bytes: Uint8Array | Uint8Array[], mime: string, name?: string): string {
  const parts = (Array.isArray(bytes) ? bytes : [bytes]) as BlobPart[];
  const url = URL.createObjectURL(new Blob(parts, { type: mime || 'application/octet-stream' }));
  live.add(url);
  if (name) rememberBlobName(url, name);
  return url;
}

export function revokeAllBlobs(): void {
  for (const url of live) revokeBlob(url);
  live.clear();
}

/** Saves a file to the device: the share sheet where the browser can share files, else a download. */
export async function saveOrShareFile(uri: string, opts: { mimeType?: string; title?: string; fileName?: string }): Promise<void> {
  const name = opts.fileName ?? blobName(uri) ?? 'adukku-file';
  const blob = await (await fetch(uri)).blob();
  const file = new File([blob], name, { type: opts.mimeType || blob.type || 'application/octet-stream' });
  const nav = globalThis.navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav?.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: opts.title });
      return;
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return;
      // Not allowed now (e.g. the tap was too long ago): fall back to a download.
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
