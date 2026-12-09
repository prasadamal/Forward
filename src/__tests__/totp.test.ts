import { hmac, sha1, sha256 } from '../utils/sha';
import { base32Decode, formatCode, parseTotp, totpCode, totpSecondsLeft } from '../wallet/totp';
import { passwordHealth } from '../wallet/health';
import { passwordStrength } from '../wallet/passwords';
import { bytesToHex, utf8Encode } from '../utils/encoding';

const ascii = (s: string) => utf8Encode(s);

describe('sha', () => {
  it('matches known digests', () => {
    expect(bytesToHex(sha1(ascii('abc')))).toBe('a9993e364706816aba3e25717850c26c9cd0d89d');
    expect(bytesToHex(sha1(ascii('')))).toBe('da39a3ee5e6b4b0d3255bfef95601890afd80709');
    expect(bytesToHex(sha256(ascii('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    const long = ascii('a'.repeat(1000));
    expect(bytesToHex(sha256(long))).toBe('41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3');
  });

  it('HMAC matches RFC 2104 / 4231 examples', () => {
    expect(bytesToHex(hmac(sha1, ascii('key'), ascii('The quick brown fox jumps over the lazy dog')))).toBe('de7c9b85b8b78aa6bc8a7a36f70a90701c9db4d9');
    expect(bytesToHex(hmac(sha256, ascii('key'), ascii('The quick brown fox jumps over the lazy dog')))).toBe(
      'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8',
    );
  });
});

describe('totp', () => {
  // RFC 6238 test vectors.
  const sha1Key = { secret: ascii('12345678901234567890'), digits: 8, period: 30, algorithm: 'SHA1' as const };
  const sha256Key = { secret: ascii('12345678901234567890123456789012'), digits: 8, period: 30, algorithm: 'SHA256' as const };
  it.each([
    [59, '94287082', '46119246'],
    [1111111109, '07081804', '68084774'],
    [1234567890, '89005924', '91819424'],
    [20000000000, '65353130', '77737706'],
  ])('at %i s', (t, a, b) => {
    expect(totpCode(sha1Key, t * 1000)).toBe(a);
    expect(totpCode(sha256Key, t * 1000)).toBe(b);
  });

  it('decodes base32 setup keys with spaces and lower case', () => {
    expect(bytesToHex(base32Decode('jbsw y3dp ehpk 3pxp')!)).toBe('48656c6c6f21deadbeef');
    expect(base32Decode('not base32!')).toBeNull();
  });

  it('parses otpauth links and plain keys', () => {
    const cfg = parseTotp('otpauth://totp/GitHub:amal%40x.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub&digits=6&period=30');
    expect(cfg).toMatchObject({ issuer: 'GitHub', account: 'amal@x.com', digits: 6, period: 30, algorithm: 'SHA1' });
    expect(parseTotp('JBSWY3DPEHPK3PXP')).toMatchObject({ digits: 6 });
    expect(parseTotp('otpauth://hotp/x?secret=JBSWY3DPEHPK3PXP')).toBeNull();
    expect(parseTotp('hello')).toBeNull();
    expect(parseTotp('')).toBeNull();
  });

  it('counts down and formats', () => {
    expect(totpSecondsLeft({ period: 30 }, 59_000)).toBe(1);
    expect(totpSecondsLeft({ period: 30 }, 60_000)).toBe(30);
    expect(formatCode('123456')).toBe('123 456');
  });
});

describe('password health', () => {
  it('finds weak, reused and old passwords', () => {
    const now = 1_800_000_000_000;
    const year = 366 * 24 * 3600 * 1000;
    const r = passwordHealth(
      [
        { id: 'a', password: 'password', changedAt: now, hasTotp: false },
        { id: 'b', password: 'Xk9#mQ2!vL7@pR4z', changedAt: now, hasTotp: true },
        { id: 'c', password: 'Xk9#mQ2!vL7@pR4z', changedAt: now, hasTotp: false },
        { id: 'd', password: 'Tr0ub4dor&3-horse-staple', changedAt: now - year, hasTotp: false },
        { id: 'e', password: '', changedAt: now, hasTotp: false },
      ],
      now,
    );
    expect(r.total).toBe(4);
    expect(r.weak).toEqual(['a']);
    expect(r.reused).toEqual([['b', 'c']]);
    expect(r.old).toEqual(['d']);
    expect(r.withTotp).toBe(1);
    expect(r.issuesById.get('c')).toEqual(['reused']);
    expect(r.score).toBeLessThan(40);
  });
});

describe('password strength patterns', () => {
  it('treats a name plus a year as weak', () => {
    expect(passwordStrength('amal1990').score).toBeLessThanOrEqual(1);
    expect(passwordStrength('Cricket@123').score).toBeLessThanOrEqual(1);
  });
  it('still rates long random and passphrase passwords highly', () => {
    expect(passwordStrength('Xk9#mQ2!vL7@pR4z').score).toBeGreaterThanOrEqual(3);
    expect(passwordStrength('sunflower-river-42-lamp').score).toBeGreaterThanOrEqual(3);
  });
});
