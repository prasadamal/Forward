import { requireOptionalNativeModule } from 'expo';
import type { Item } from '../types';
import type { FolderTree } from '../folders/tree';
import { buildAnswerPrompt, cleanAnswer } from './answerPrompt';

/**
 * Bridge to the phone's built-in AI model, through the local Expo module in
 * `modules/forward-ondevice-ai` (Apple Foundation Models on iOS 26+, Gemini Nano
 * through ML Kit's Prompt API on supported Android phones).
 *
 * The module is NOT built into the app yet (it is excluded from autolinking in
 * package.json until it has been tested on real phones), so today this always
 * reports "unsupported" and search simply shows its normal results.
 *
 * There is deliberately no cloud fallback: if the phone has no on-device model,
 * nothing happens.
 */

export type OnDeviceStatus = 'available' | 'downloading' | 'disabled' | 'unsupported';

interface NativeOnDeviceAI {
  getStatusAsync(): Promise<string>;
  generateAsync(instructions: string, prompt: string): Promise<string>;
}

const native = requireOptionalNativeModule<NativeOnDeviceAI>('ForwardOnDeviceAI');

export function hasOnDeviceModule(): boolean {
  return native !== null;
}

export async function getOnDeviceStatus(): Promise<OnDeviceStatus> {
  if (!native) return 'unsupported';
  try {
    const s = await native.getStatusAsync();
    return s === 'available' || s === 'downloading' || s === 'disabled' ? s : 'unsupported';
  } catch {
    return 'unsupported';
  }
}

export function describeStatus(status: OnDeviceStatus | null): string {
  switch (status) {
    case 'available':
      return 'Uses this phone’s built-in AI. Nothing leaves the phone.';
    case 'downloading':
      return 'Your phone is still getting its AI model ready.';
    case 'disabled':
      return 'Turn on Apple Intelligence in your phone’s settings first.';
    case null:
      return 'Checking this phone…';
    default:
      return 'Not available on this phone yet.';
  }
}

/** A short answer grounded in the given results, or null. Never throws. */
export async function smartAnswer(question: string, results: readonly Item[], tree: FolderTree): Promise<string | null> {
  if (!native) return null;
  const p = buildAnswerPrompt(question, results, tree);
  if (!p) return null;
  try {
    if ((await getOnDeviceStatus()) !== 'available') return null;
    return cleanAnswer(await native.generateAsync(p.instructions, p.prompt));
  } catch {
    return null;
  }
}
