/** The web's look (styles.css) for React Native: colours from @l400/client/theme, the Cairo font. */
import { colors as shared } from '@l400/client/theme';

export const colors = {
  ...shared,
  text: '#ffffff',
  muted: 'rgba(255,255,255,0.7)',
  panel: 'rgba(255,255,255,0.07)',
  panelBorder: 'rgba(255,255,255,0.12)',
  dialog: 'rgba(26,18,48,0.96)',
  glass: 'rgba(0,0,0,0.55)',
  ghost: 'rgba(255,255,255,0.1)',
  ghostBorder: 'rgba(255,255,255,0.18)',
  green: '#86efac',
  red: '#fca5a5',
} as const;

/** Cairo by weight: React Native picks a face by family name, not by weight. */
export const font = {
  regular: 'Cairo_400Regular',
  bold: 'Cairo_700Bold',
  black: 'Cairo_900Black',
} as const;

export type Weight = keyof typeof font;
