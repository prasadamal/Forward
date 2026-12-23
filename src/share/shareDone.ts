import { Platform } from 'react-native';
import { ShareIntentModule } from 'expo-share-intent';

/**
 * Android can close Adukku at any time, also while a share is waiting for the vault to be unlocked. The native module
 * keeps each one, and brings it back on the next start, until it hears that the share is saved or was turned down.
 */
export function shareDone(id: string): void {
  if (Platform.OS !== 'android') return;
  try {
    void ShareIntentModule?.clearShareIntent(id);
  } catch {
    // The worst that can happen: it is offered once more.
  }
}
