import { useColorScheme } from 'react-native';
import { usePrefs } from '../store/prefs';

export interface Palette {
  bg: string;
  surface: string;
  surfaceAlt: string;
  elevated: string;
  border: string;
  borderStrong: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  /** Coral for text, icons and links. */
  accent: string;
  /** Coral for filled buttons (a touch brighter than the text colour, still 4.5:1 with white text). */
  accentFill: string;
  accentSoft: string;
  onAccent: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  overlay: string;
  tabBar: string;
  keypad: string;
}

/**
 * "Warm" look (chosen December 2026): cream and coral by day, warm charcoal and
 * soft coral by night. Every text colour passes WCAG AA (4.5:1) on the
 * backgrounds it is used on; checked with a contrast script, not by eye.
 */
const dark: Palette = {
  bg: '#17130F',
  surface: '#221D18',
  surfaceAlt: '#2C2620',
  elevated: '#2A241E',
  border: '#352E27',
  borderStrong: '#4A4037',
  text: '#F6EFE6',
  textSecondary: '#C9BDAE',
  textMuted: '#A89B8B',
  accent: '#FF8A5B',
  accentFill: '#FF8A5B',
  accentSoft: 'rgba(255,138,91,0.16)',
  onAccent: '#2A0E02',
  success: '#4ADE80',
  successSoft: 'rgba(74,222,128,0.14)',
  warning: '#FBBF24',
  warningSoft: 'rgba(251,191,36,0.14)',
  danger: '#F87171',
  dangerSoft: 'rgba(248,113,113,0.14)',
  overlay: 'rgba(0,0,0,0.6)',
  tabBar: '#1B1612',
  keypad: '#2C2620',
};

/**
 * "Bright" light look (December 2026, Amal's simpler mockup): white background,
 * warm ink, coral #C2410C fills and #B93A12 text. Every text colour passes WCAG AA
 * (4.5:1) on white.
 */
const light: Palette = {
  bg: '#FFFFFF',
  surface: '#FFFFFF',
  surfaceAlt: '#F5F3F0',
  elevated: '#FFFFFF',
  border: '#ECE8E3',
  borderStrong: '#DAD5CF',
  text: '#1A1714',
  textSecondary: '#5F574C',
  textMuted: '#6B635A',
  accent: '#B93A12',
  accentFill: '#C2410C',
  accentSoft: '#FFF1EB',
  onAccent: '#FFFFFF',
  success: '#2E7D4F',
  successSoft: 'rgba(46,125,79,0.10)',
  warning: '#A1450F',
  warningSoft: 'rgba(161,69,15,0.10)',
  danger: '#B42318',
  dangerSoft: 'rgba(180,35,24,0.09)',
  overlay: 'rgba(26,23,20,0.45)',
  tabBar: '#FFFFFF',
  keypad: '#F5F3F0',
};

export const radius = { sm: 10, md: 14, lg: 20, xl: 26, pill: 999 } as const;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28 } as const;

/** Headings use Space Grotesk (bundled, loaded at start-up in App.tsx); body text the system font. */
export const fonts = {
  display: 'SpaceGrotesk_700Bold',
  heading: 'SpaceGrotesk_600SemiBold',
} as const;

export const type = {
  largeTitle: { fontSize: 27, fontFamily: fonts.display, letterSpacing: -0.5 },
  title: { fontSize: 23, fontFamily: fonts.display, letterSpacing: -0.4 },
  h2: { fontSize: 18, fontFamily: fonts.heading, letterSpacing: -0.2 },
  h3: { fontSize: 17, fontFamily: fonts.heading },
  body: { fontSize: 15, fontWeight: '400' as const, lineHeight: 21 },
  bodyStrong: { fontSize: 15, fontWeight: '600' as const },
  caption: { fontSize: 13, fontWeight: '500' as const },
  small: { fontSize: 12, fontWeight: '500' as const },
  label: { fontSize: 12, fontWeight: '600' as const, letterSpacing: 0.7, textTransform: 'uppercase' as const },
};

export function useTheme(): { c: Palette; dark: boolean } {
  const pref = usePrefs(s => s.theme);
  const system = useColorScheme();
  const isDark = pref === 'dark' || (pref === 'system' && system === 'dark');
  return { c: isDark ? dark : light, dark: isDark };
}

/** Adds alpha to a #RRGGBB color. */
export function alpha(hex: string, a: number): string {
  const h = hex.replace('#', '');
  if (h.length !== 6) return hex;
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
