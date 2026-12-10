/**
 * The 12 preset avatar characters (D27, D33) — original art drawn in code as
 * 100×100 SVG, so the web app and the mobile apps render the same pictures.
 * Shown inside a circle by the apps.
 */
import type { AvatarPreset } from './accounts';

const SKIN = { light: '#f6cfa4', tan: '#e0a877', brown: '#b9794a' } as const;

const eyes = (y = 54, dx = 9, r = 3.2) => `<circle cx="${50 - dx}" cy="${y}" r="${r}" fill="#262626"/><circle cx="${50 + dx}" cy="${y}" r="${r}" fill="#262626"/>`;
const smile = (y = 66, w = 10) => `<path d="M${50 - w} ${y} Q50 ${y + 9} ${50 + w} ${y}" stroke="#7a2e1f" stroke-width="3" fill="none" stroke-linecap="round"/>`;
const cheeks = (y = 62) => `<circle cx="36" cy="${y}" r="4" fill="#ff8a80" opacity=".45"/><circle cx="64" cy="${y}" r="4" fill="#ff8a80" opacity=".45"/>`;
const face = (skin: string, cy = 58, r = 24) => `<circle cx="50" cy="${cy}" r="${r}" fill="${skin}"/>`;

const ART: Record<AvatarPreset, string> = {
  // a man in a red tarboosh with a proud mustache
  tarboosh: `<rect width="100" height="100" fill="#2f6fb5"/>${face(SKIN.tan, 60)}
    <path d="M33 42 L67 42 L63 16 L37 16 Z" fill="#c62828"/><rect x="33" y="38" width="34" height="6" rx="2" fill="#8e1b1b"/>
    <path d="M50 16 Q60 18 62 30" stroke="#1d1d1d" stroke-width="2.5" fill="none"/><circle cx="62" cy="31" r="3" fill="#1d1d1d"/>
    ${eyes(57)}<path d="M38 67 Q44 62 50 66 Q56 62 62 67 Q56 70 50 68 Q44 70 38 67 Z" fill="#2b1a12"/>${smile(73, 6)}`,
  // the cedar of Lebanon
  cedar: `<rect width="100" height="100" fill="#ffffff"/><rect width="100" height="24" fill="#e53935"/><rect y="76" width="100" height="24" fill="#e53935"/>
    <path d="M50 26 L62 40 L56 40 L68 52 L60 52 L72 66 L28 66 L40 52 L32 52 L44 40 L38 40 Z" fill="#1b8a3a"/><rect x="46" y="66" width="8" height="9" fill="#6d4c41"/>`,
  // Arabic coffee: a dallah and a small cup
  coffee: `<rect width="100" height="100" fill="#5d4037"/>
    <path d="M38 78 Q30 60 40 48 L60 48 Q70 60 62 78 Z" fill="#e0b13a"/><path d="M42 48 Q50 36 58 48 Z" fill="#c9971f"/><circle cx="50" cy="35" r="4" fill="#e0b13a"/>
    <path d="M62 56 Q78 50 82 38" stroke="#e0b13a" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M36 56 Q24 60 28 72" stroke="#c9971f" stroke-width="4" fill="none"/>
    <path d="M14 74 L28 74 L26 84 L16 84 Z" fill="#f5f5f5"/><path d="M17 70 Q19 66 17 62 M22 70 Q24 66 22 62" stroke="#f5f5f5" stroke-width="1.6" fill="none" opacity=".7"/>`,
  // cool guy with sunglasses
  shades: `<rect width="100" height="100" fill="#ff7043"/>${face(SKIN.light, 60)}
    <path d="M28 50 Q30 28 52 30 Q72 30 72 48 Q66 38 52 40 Q36 40 28 50 Z" fill="#3e2723"/>
    <rect x="31" y="51" width="16" height="10" rx="4" fill="#111"/><rect x="53" y="51" width="16" height="10" rx="4" fill="#111"/><rect x="46" y="54" width="8" height="3" fill="#111"/>
    ${smile(69, 9)}`,
  // a woman in a hijab
  hijab: `<rect width="100" height="100" fill="#7b1fa2"/><path d="M20 96 Q18 40 50 30 Q82 40 80 96 Z" fill="#26a69a"/>
    <ellipse cx="50" cy="60" rx="20" ry="23" fill="${SKIN.tan}"/><path d="M28 54 Q30 30 50 30 Q70 30 72 54 Q64 40 50 40 Q36 40 28 54 Z" fill="#1e8c80"/>
    ${eyes(58, 8, 3)}${cheeks(66)}${smile(70, 7)}`,
  // curly hair and gold earrings
  curls: `<rect width="100" height="100" fill="#ec407a"/>
    <g fill="#3b2314"><circle cx="30" cy="44" r="11"/><circle cx="40" cy="32" r="11"/><circle cx="55" cy="29" r="12"/><circle cx="68" cy="38" r="11"/><circle cx="72" cy="54" r="10"/><circle cx="28" cy="58" r="10"/></g>
    ${face(SKIN.light, 60, 21)}<circle cx="29" cy="70" r="3.5" fill="#ffd54f"/><circle cx="71" cy="70" r="3.5" fill="#ffd54f"/>${eyes(58, 8, 3)}${cheeks(66)}${smile(69, 7)}`,
  // teta: grandma with a grey bun and round glasses
  teta: `<rect width="100" height="100" fill="#8d6e63"/><circle cx="50" cy="26" r="11" fill="#cfd8dc"/>
    <path d="M26 56 Q26 32 50 32 Q74 32 74 56 Q66 42 50 42 Q34 42 26 56 Z" fill="#cfd8dc"/>${face(SKIN.light, 61, 22)}
    <circle cx="41" cy="58" r="6" fill="none" stroke="#5d4037" stroke-width="2"/><circle cx="59" cy="58" r="6" fill="none" stroke="#5d4037" stroke-width="2"/><line x1="47" y1="58" x2="53" y2="58" stroke="#5d4037" stroke-width="2"/>
    ${eyes(58, 9, 2.2)}${cheeks(67)}${smile(71, 7)}`,
  // jeddo: grandpa with a white mustache
  jeddo: `<rect width="100" height="100" fill="#455a64"/>${face(SKIN.tan, 58)}
    <path d="M26 56 Q24 44 30 40 Q28 52 32 58 Z M74 56 Q76 44 70 40 Q72 52 68 58 Z" fill="#eceff1"/>
    <rect x="34" y="50" width="12" height="9" rx="3" fill="none" stroke="#263238" stroke-width="2"/><rect x="54" y="50" width="12" height="9" rx="3" fill="none" stroke="#263238" stroke-width="2"/><line x1="46" y1="54" x2="54" y2="54" stroke="#263238" stroke-width="2"/>
    ${eyes(54, 10, 2)}<path d="M36 66 Q43 60 50 65 Q57 60 64 66 Q57 71 50 68 Q43 71 36 66 Z" fill="#eceff1"/>`,
  // a Beirut street cat
  cat: `<rect width="100" height="100" fill="#26c6da"/><path d="M28 40 L32 16 L46 32 Z M72 40 L68 16 L54 32 Z" fill="#ef8f2b"/>
    <circle cx="50" cy="56" r="26" fill="#ef8f2b"/><path d="M50 30 L46 44 L54 44 Z" fill="#d9771a"/>
    <ellipse cx="40" cy="54" rx="4" ry="5.5" fill="#1d1d1d"/><ellipse cx="60" cy="54" rx="4" ry="5.5" fill="#1d1d1d"/><path d="M47 62 L53 62 L50 66 Z" fill="#ff8a80"/>
    <path d="M24 62 L40 64 M24 70 L40 67 M76 62 L60 64 M76 70 L60 67" stroke="#3a2a1a" stroke-width="1.6"/><path d="M44 70 Q50 74 56 70" stroke="#3a2a1a" stroke-width="2" fill="none"/>`,
  // a smiling sun
  sun: `<rect width="100" height="100" fill="#29b6f6"/>
    <g stroke="#ffb300" stroke-width="6" stroke-linecap="round"><line x1="50" y1="8" x2="50" y2="20"/><line x1="50" y1="80" x2="50" y2="92"/><line x1="8" y1="50" x2="20" y2="50"/><line x1="80" y1="50" x2="92" y2="50"/><line x1="20" y1="20" x2="28" y2="28"/><line x1="72" y1="72" x2="80" y2="80"/><line x1="80" y1="20" x2="72" y2="28"/><line x1="20" y1="80" x2="28" y2="72"/></g>
    <circle cx="50" cy="50" r="26" fill="#ffca28"/>${eyes(46, 8, 3)}${cheeks(55)}${smile(57, 9)}`,
  // a hand of cards with the 400 back on top
  cards: `<rect width="100" height="100" fill="#1b5e20"/>
    <rect x="24" y="26" width="30" height="46" rx="5" fill="#e53935" transform="rotate(-18 39 49)"/><rect x="36" y="22" width="30" height="46" rx="5" fill="#1e88e5" transform="rotate(-4 51 45)"/>
    <g transform="rotate(12 60 52)"><rect x="46" y="28" width="30" height="46" rx="5" fill="#141414" stroke="#fff" stroke-width="2.5"/><ellipse cx="61" cy="51" rx="9" ry="17" fill="#e53935" transform="rotate(30 61 51)"/><text x="61" y="55" font-family="Arial Black, Arial, sans-serif" font-size="10" font-weight="900" fill="#ffca28" text-anchor="middle" transform="rotate(-24 61 52)">400</text></g>`,
  // the king's crown
  crown: `<rect width="100" height="100" fill="#212121"/>
    <path d="M20 70 L24 34 L38 52 L50 28 L62 52 L76 34 L80 70 Z" fill="#ffc107"/><rect x="20" y="68" width="60" height="10" rx="2" fill="#ffb300"/>
    <circle cx="50" cy="60" r="5" fill="#e53935"/><circle cx="34" cy="62" r="4" fill="#1e88e5"/><circle cx="66" cy="62" r="4" fill="#43a047"/>
    <circle cx="24" cy="34" r="3.5" fill="#ffe082"/><circle cx="50" cy="28" r="3.5" fill="#ffe082"/><circle cx="76" cy="34" r="3.5" fill="#ffe082"/>`,
};

/** The preset as a complete SVG document. */
export function avatarSvg(preset: AvatarPreset): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${ART[preset].replace(/\s*\n\s*/g, '')}</svg>`;
}
