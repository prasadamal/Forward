/** On phones Android and iOS go back a page by themselves (the web version has its own copy of this module). */
export function useBrowserBack(_ready: boolean, _moves: number): void {}
export function useBackCloses(_open: boolean, _close: () => void): void {}
export function useAskBeforeClosing(_on: boolean): void {}
