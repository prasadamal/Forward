import { idbDelete, idbGet, idbSet } from '../web/idb';
import { deriveAesKey, hmac, newDeviceKey, open, randomBytes, seal } from '../web/webCrypto';
import { utf8Decode, utf8Encode } from '../utils/encoding';
import { AuthCancelledError, KeyringFile, SecureKV, SecureKVOptions } from './keyring';

/**
 * Web version of the keyring storage.
 *
 * - SecureKV: kept in this browser's IndexedDB for this site only. Values that
 *   would sit behind Face ID / fingerprint on a phone are refused (the web
 *   version unlocks with the passcode only).
 * - Keyring file: the vault key, encrypted with AES-256-GCM under a key made
 *   from the passphrase with PBKDF2-SHA256 (600,000 rounds). The passphrase is
 *   first mixed with a device key that the browser keeps but will never hand
 *   out (non-extractable), so a copied keyring is useless on its own.
 */

const KV_PREFIX = 'kv:';
const KEYRING = 'keyring';
const DEVICE_KEY = 'device-key';

export class SecureStoreKV implements SecureKV {
  async get(key: string, o?: SecureKVOptions): Promise<string | null> {
    if (o?.requireAuth) throw new AuthCancelledError();
    return idbGet<string>(KV_PREFIX + key);
  }

  async set(key: string, value: string, o?: SecureKVOptions): Promise<void> {
    if (o?.requireAuth) throw new AuthCancelledError();
    await idbSet(KV_PREFIX + key, value);
  }

  async remove(key: string): Promise<void> {
    await idbDelete(KV_PREFIX + key);
  }
}

interface StoredKeyring {
  v: 1;
  salt: Uint8Array;
  iv: Uint8Array;
  data: Uint8Array;
}

async function deviceKey(create: boolean): Promise<CryptoKey | null> {
  const existing = await idbGet<CryptoKey>(DEVICE_KEY);
  if (existing || !create) return existing;
  const key = await newDeviceKey();
  await idbSet(DEVICE_KEY, key);
  return key;
}

async function passphraseKey(passphrase: string, salt: Uint8Array, device: CryptoKey): Promise<CryptoKey> {
  const mixed = await hmac(device, utf8Encode(passphrase));
  return deriveAesKey(mixed, salt);
}

const AAD = utf8Encode('adukku-keyring-v1');

export class SqlCipherKeyringFile implements KeyringFile {
  async exists(): Promise<boolean> {
    return (await idbGet<StoredKeyring>(KEYRING)) !== null;
  }

  async write(passphrase: string, vaultKeyHex: string): Promise<void> {
    const device = await deviceKey(true);
    if (!device) throw new Error('Could not create a device key');
    const salt = randomBytes(16);
    const sealed = await seal(await passphraseKey(passphrase, salt, device), utf8Encode(vaultKeyHex), AAD);
    const record: StoredKeyring = { v: 1, salt, iv: sealed.iv, data: sealed.data };
    // One put replaces the old keyring atomically.
    await idbSet(KEYRING, record);
    if ((await this.read(passphrase)) !== vaultKeyHex) throw new Error('Could not verify the new keyring');
  }

  async read(passphrase: string): Promise<string | null> {
    const record = await idbGet<StoredKeyring>(KEYRING);
    const device = await deviceKey(false);
    if (!record || !device) return null;
    try {
      const plain = await open(await passphraseKey(passphrase, record.salt, device), { iv: record.iv, data: record.data }, AAD);
      return utf8Decode(plain);
    } catch {
      return null;
    }
  }

  async remove(): Promise<void> {
    await idbDelete(KEYRING);
    await idbDelete(DEVICE_KEY);
  }
}
