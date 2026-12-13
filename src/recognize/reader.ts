import { requireOptionalNativeModule } from 'expo';
import { bytesToBase64 } from '../utils/encoding';
import { AnyRecognition, recognizeAnything } from './everything';

/** modules/forward-text-reader: Google ML Kit's bundled (offline) text and QR reader. Android only. */
interface NativeTextReader {
  readAsync(base64: string): Promise<{ text: string; codes: string[] }>;
}

const native = requireOptionalNativeModule<NativeTextReader>('ForwardTextReader');

/** True when this phone can read pictures (the Android app, not Expo Go, web or tests). */
export const canReadPictures = !!native;

/**
 * Reads a saved picture's words and QR codes on the phone and guesses what it is.
 * Never throws: an unreadable picture is simply "nothing recognised".
 */
export async function recognizePicture(bytes: Uint8Array, now = Date.now()): Promise<AnyRecognition | null> {
  if (!native) return null;
  try {
    const { text, codes } = await native.readAsync(bytesToBase64(bytes));
    return recognizeAnything(text ?? '', codes ?? [], now);
  } catch {
    return null;
  }
}
