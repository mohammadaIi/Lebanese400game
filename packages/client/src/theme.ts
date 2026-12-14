/**
 * The look shared by the web app and the phone apps: the Cairo font and the
 * colours of the web's `styles.css` (@theme). A web test keeps the two equal.
 */
export const FONT_FAMILY = 'Cairo';

export const colors = {
  'night-950': '#120c22',
  'night-900': '#1a1230',
  'night-800': '#251a42',
  'night-700': '#33255a',
  gold: '#ffd400',
  'uno-red': '#e0262f',
  'uno-blue': '#1561c9',
  'uno-yellow': '#f4c20d',
  'uno-green': '#27a243',
  'team-a': '#3fb6ff',
  'team-b': '#ff7a59',
} as const;

export type ColorName = keyof typeof colors;
