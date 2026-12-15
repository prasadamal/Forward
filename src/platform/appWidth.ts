import { Platform, useWindowDimensions } from 'react-native';

/**
 * On a wide browser window the web version shows the app in a phone-width
 * column (see public/index.html), so it keeps the phone layout. These must
 * match the CSS there.
 */
export const WEB_FRAME_FROM = 600;
export const WEB_FRAME_WIDTH = 480;

/** Width of the app itself: the window on phones, the column on wide browser windows. */
export function useAppWidth(): { width: number; height: number } {
  const { width, height } = useWindowDimensions();
  if (Platform.OS === 'web' && width >= WEB_FRAME_FROM) return { width: WEB_FRAME_WIDTH, height };
  return { width, height };
}

/**
 * Browsers report no status bar, so a screen's top would touch the edge where the
 * phone app has the status bar above it. This much room is added on the web.
 */
export const WEB_TOP_ROOM = Platform.OS === 'web' ? 12 : 0;
