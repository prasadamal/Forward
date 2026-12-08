import { Platform } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { withAutoLockSuspended } from './autoLock';

export type BiometricKind = 'face' | 'fingerprint' | 'iris' | 'none';

export interface BiometricSupport {
  /** Hardware present and at least one biometric enrolled. */
  available: boolean;
  kind: BiometricKind;
  /** Device has a screen lock (PIN/pattern/passcode) at all. */
  deviceSecure: boolean;
}

export async function getBiometricSupport(): Promise<BiometricSupport> {
  try {
    const [hardware, enrolled, types, level] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
      LocalAuthentication.supportedAuthenticationTypesAsync(),
      LocalAuthentication.getEnrolledLevelAsync(),
    ]);
    const kind = pickBiometricKind(types, Platform.OS);
    return {
      available: hardware && enrolled && kind !== 'none',
      kind,
      deviceSecure: level !== LocalAuthentication.SecurityLevel.NONE,
    };
  } catch {
    return { available: false, kind: 'none', deviceSecure: false };
  }
}

/**
 * Which biometric to talk about. iPhones have one (Face ID or Touch ID). Android
 * phones often report "face" for a camera-only face unlock that isn't strong
 * enough to protect a key, so the fingerprint sensor is preferred there.
 */
export function pickBiometricKind(types: readonly number[], os: string): BiometricKind {
  const { FINGERPRINT, FACIAL_RECOGNITION, IRIS } = LocalAuthentication.AuthenticationType;
  if (os === 'ios') return types.includes(FACIAL_RECOGNITION) ? 'face' : types.includes(FINGERPRINT) ? 'fingerprint' : 'none';
  if (types.includes(FINGERPRINT)) return 'fingerprint';
  if (types.includes(FACIAL_RECOGNITION)) return 'face';
  if (types.includes(IRIS)) return 'iris';
  return 'none';
}

/**
 * The name people know: "Face ID" / "Touch ID" on iPhone, "fingerprint" /
 * "face unlock" on Android (Face ID is Apple's name and never right on Android).
 * Lower case except Apple's names, so it reads well mid-sentence; use
 * `capitalize` at the start of one.
 */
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

/**
 * Asks the OS to confirm it's the device owner (biometrics with the device
 * passcode as fallback). Used before revealing card numbers and passwords.
 */
export async function confirmDeviceOwner(reason: string): Promise<ConfirmResult> {
  const support = await getBiometricSupport();
  if (!support.available && !support.deviceSecure) return 'unavailable';
  const result = await withAutoLockSuspended(() =>
    LocalAuthentication.authenticateAsync({
      promptMessage: reason,
      cancelLabel: 'Cancel',
      disableDeviceFallback: false,
    }),
  );
  if (result.success) return 'ok';
  if (result.error === 'not_enrolled' || result.error === 'not_available' || result.error === 'passcode_not_set') {
    return 'unavailable';
  }
  return 'cancelled';
}
