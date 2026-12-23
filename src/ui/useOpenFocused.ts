import { useEffect, useRef } from 'react';
import { Platform, TextInput } from 'react-native';

/**
 * A box that opens ready to type in. On Android, React Native's `autoFocus` brings up the keyboard and, a moment later,
 * empties the new box once more. If the keyboard is still starting then, it misses that, and everything typed is thrown
 * away until the box is left and tapped again (seen on Android 16: "Session id mismatch" in the phone's log). So here
 * the box gets the keyboard once it has settled.
 */
export const SETTLED_MS = 300;

export function useOpenFocused(autoFocus: boolean | undefined) {
  const ref = useRef<TextInput>(null);
  const wanted = useRef(Platform.OS === 'android' && !!autoFocus);

  useEffect(() => {
    if (!wanted.current) return;
    const before = TextInput.State.currentlyFocusedInput();
    const timer = setTimeout(() => {
      // Someone quicker than this has already tapped a box: leave them there.
      if (TextInput.State.currentlyFocusedInput() === before) ref.current?.focus();
    }, SETTLED_MS);
    return () => clearTimeout(timer);
  }, []);

  return { ref, autoFocus: Platform.OS === 'android' ? false : autoFocus };
}
