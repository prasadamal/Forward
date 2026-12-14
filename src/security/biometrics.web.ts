import { Platform } from 'react-native';

/**
 * Web version: browsers have no Face ID / fingerprint prompt that can protect a
 * key, so the web version always unlocks and reveals with the passcode.
 */

export type BiometricKind = 'face' | 'fingerprint' | 'iris' | 'none';

export interface BiometricSupport {
  available: boolean;
  kind: BiometricKind;
  deviceSecure: boolean;
}

export async function getBiometricSupport(): Promise<BiometricSupport> {
  return { available: false, kind: 'none', deviceSecure: false };
}

export function pickBiometricKind(_types: readonly number[], _os: string): BiometricKind {
  return 'none';
}

export function biometricLabel(kind: BiometricKind, os: string = Platform.OS): string {
  if (os === 'ios') {
    if (kind === 'face') return 'Face ID';
    if (kind === 'fingerprint') return 'Touch ID';
  }
  switch (kind) {
    case 'face':
      return 'face unlock';
    case 'fingerprint':
      return 'fingerprint';
    case 'iris':
      return 'iris unlock';
    default:
      return 'biometrics';
  }
}

export function capitalize(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

export type ConfirmResult = 'ok' | 'cancelled' | 'unavailable';

export async function confirmDeviceOwner(_reason: string): Promise<ConfirmResult> {
  return 'unavailable';
}
