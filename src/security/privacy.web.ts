/** Web version: browsers can't block screenshots or blur the app switcher. */
export async function applyScreenCapturePolicy(_block: boolean): Promise<void> {}

export async function enableAppSwitcherPrivacy(): Promise<void> {}

export function usePreventScreenCapture(_key?: string): void {}
