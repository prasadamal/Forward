import { AuthenticationType } from 'expo-local-authentication';
import { biometricLabel, capitalize, pickBiometricKind } from '../security/biometrics';

const { FINGERPRINT, FACIAL_RECOGNITION, IRIS } = AuthenticationType;

describe('biometric names', () => {
  it('Android prefers the fingerprint sensor over camera face unlock', () => {
    expect(pickBiometricKind([FACIAL_RECOGNITION, FINGERPRINT], 'android')).toBe('fingerprint');
    expect(pickBiometricKind([FACIAL_RECOGNITION], 'android')).toBe('face');
    expect(pickBiometricKind([IRIS], 'android')).toBe('iris');
    expect(pickBiometricKind([], 'android')).toBe('none');
  });

  it('iPhone has Face ID or Touch ID', () => {
    expect(pickBiometricKind([FACIAL_RECOGNITION], 'ios')).toBe('face');
    expect(pickBiometricKind([FINGERPRINT], 'ios')).toBe('fingerprint');
    expect(pickBiometricKind([], 'ios')).toBe('none');
  });

  it('never says Face ID on Android', () => {
    expect(biometricLabel('face', 'ios')).toBe('Face ID');
    expect(biometricLabel('fingerprint', 'ios')).toBe('Touch ID');
    expect(biometricLabel('face', 'android')).toBe('face unlock');
    expect(biometricLabel('fingerprint', 'android')).toBe('fingerprint');
    expect(biometricLabel('none', 'android')).toBe('biometrics');
    for (const k of ['face', 'fingerprint', 'iris', 'none'] as const) expect(biometricLabel(k, 'android')).not.toMatch(/face id/i);
    expect(capitalize('fingerprint')).toBe('Fingerprint');
  });
});
