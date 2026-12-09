import { hmac, sha1, sha256 } from '../utils/sha';

/**
 * Two-factor codes (TOTP, RFC 6238): the six-digit codes Google
 * Authenticator shows. Works fully offline from the "setup key" a site gives
 * you, or the otpauth:// link inside its QR code.
 */

export interface TotpConfig {
  secret: Uint8Array;
  digits: number;
  period: number;
  algorithm: 'SHA1' | 'SHA256';
  issuer?: string;
  account?: string;
}

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Decode(input: string): Uint8Array | null {
  const clean = input.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');
  if (!clean || /[^A-Z2-7]/.test(clean)) return null;
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return out.length ? new Uint8Array(out) : null;
}

function decode(s: string): string {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return s;
  }
}

/**
 * Accepts a setup key ("JBSW Y3DP EHPK 3PXP") or an otpauth://totp/… link.
 * Returns null when it isn't something we can make codes from.
 */
export function parseTotp(input: string | undefined | null): TotpConfig | null {
  const raw = (input ?? '').trim();
  if (!raw) return null;
  if (/^otpauth:\/\//i.test(raw)) {
    const m = /^otpauth:\/\/([^/?#]+)\/([^?#]*)(?:\?([^#]*))?/i.exec(raw);
    if (!m || m[1].toLowerCase() !== 'totp') return null;
    const params = new Map<string, string>();
    for (const pair of (m[3] ?? '').split('&')) {
      const [k, v = ''] = pair.split('=');
      if (k) params.set(k.toLowerCase(), decode(v));
    }
    const secret = base32Decode(params.get('secret') ?? '');
    if (!secret) return null;
    const label = decode(m[2]);
    const [labelIssuer, account] = label.includes(':') ? label.split(/:(.*)/s) : [undefined, label];
    const algo = (params.get('algorithm') ?? 'SHA1').toUpperCase();
    if (algo !== 'SHA1' && algo !== 'SHA256') return null;
    const digits = Number(params.get('digits') ?? 6);
    const period = Number(params.get('period') ?? 30);
    return {
      secret,
      digits: digits >= 6 && digits <= 8 ? digits : 6,
      period: period >= 10 && period <= 120 ? period : 30,
      algorithm: algo,
      issuer: params.get('issuer') || labelIssuer?.trim() || undefined,
      account: account?.trim() || undefined,
    };
  }
  const secret = base32Decode(raw);
  return secret && secret.length >= 10 ? { secret, digits: 6, period: 30, algorithm: 'SHA1' } : null;
}

export function totpCode(cfg: TotpConfig, nowMs: number): string {
  let counter = Math.floor(nowMs / 1000 / cfg.period);
  const msg = new Uint8Array(8);
  for (let i = 7; i >= 0; i--) {
    msg[i] = counter & 0xff;
    counter = Math.floor(counter / 256);
  }
  const mac = hmac(cfg.algorithm === 'SHA256' ? sha256 : sha1, cfg.secret, msg);
  const off = mac[mac.length - 1] & 0x0f;
  const bin = ((mac[off] & 0x7f) << 24) | (mac[off + 1] << 16) | (mac[off + 2] << 8) | mac[off + 3];
  return String(bin % 10 ** cfg.digits).padStart(cfg.digits, '0');
}

/** Seconds until the current code changes. */
export function totpSecondsLeft(cfg: Pick<TotpConfig, 'period'>, nowMs: number): number {
  return cfg.period - (Math.floor(nowMs / 1000) % cfg.period);
}

/** "123 456" for six digits, "1234 5678" for eight. */
export function formatCode(code: string): string {
  const half = Math.ceil(code.length / 2);
  return `${code.slice(0, half)} ${code.slice(half)}`;
}
