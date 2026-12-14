/**
 * WebCrypto helpers for the web version: AES-256-GCM for data at rest and
 * PBKDF2-SHA256 for passwords. Keys are imported as non-extractable, so page
 * scripts can use them but never read them back out.
 */
const subtle = (): SubtleCrypto => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('This browser has no WebCrypto. Open Adukku over https in a current browser.');
  return s;
};

export const PBKDF2_ITERATIONS = 600_000;

/** Copies into a fresh ArrayBuffer (WebCrypto rejects views over shared or offset buffers). */
export function buf(bytes: Uint8Array): ArrayBuffer {
  const out = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(out).set(bytes);
  return out;
}

export function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  globalThis.crypto.getRandomValues(out);
  return out;
}

export function importAesKey(raw: Uint8Array): Promise<CryptoKey> {
  return subtle().importKey('raw', buf(raw), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function deriveAesKey(secret: Uint8Array, salt: Uint8Array, iterations = PBKDF2_ITERATIONS): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', buf(secret), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: buf(salt), iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export interface Sealed {
  iv: Uint8Array;
  data: Uint8Array;
}

export async function seal(key: CryptoKey, plain: Uint8Array, aad?: Uint8Array): Promise<Sealed> {
  const iv = randomBytes(12);
  const params: AesGcmParams = { name: 'AES-GCM', iv: buf(iv) };
  if (aad) params.additionalData = buf(aad);
  const data = new Uint8Array(await subtle().encrypt(params, key, buf(plain)));
  return { iv, data };
}

/** Throws if the key is wrong or the data was changed. */
export async function open(key: CryptoKey, sealed: Sealed, aad?: Uint8Array): Promise<Uint8Array> {
  const params: AesGcmParams = { name: 'AES-GCM', iv: buf(sealed.iv) };
  if (aad) params.additionalData = buf(aad);
  return new Uint8Array(await subtle().decrypt(params, key, buf(sealed.data)));
}

/** A device-bound HMAC key that can be used but never exported. */
export function newDeviceKey(): Promise<CryptoKey> {
  return subtle().generateKey({ name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']) as Promise<CryptoKey>;
}

export async function hmac(key: CryptoKey, message: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await subtle().sign('HMAC', key, buf(message)));
}
