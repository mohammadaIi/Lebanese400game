import { type AvatarPreset, avatarSvg, botPreset, parseAvatar } from '@l400/shared';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { photoUrl } from '../net/api';
import { useApp } from '../net/store';
import { UNO_COLORS } from '../table/cardArt';

export function Modal({ title, children, onClose, testId }: { title: string; children: ReactNode; onClose?: () => void; testId?: string }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" onClick={onClose} data-testid={testId}>
      {/* `!`: the glass `.panel` background would otherwise show the page through the dialog */}
      <div className="panel pop w-full max-w-md max-h-[90vh] overflow-y-auto !bg-night-900/95 p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-xl font-black">{title}</h2>
          {onClose && (
            <button className="btn btn-ghost !px-3 !py-1" onClick={onClose} aria-label="close">
              ✕
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-4">
      {toasts.map((t) => (
        <div key={t.id} className={`pop rounded-full px-4 py-2 text-sm font-bold shadow-lg ${t.kind === 'error' ? 'bg-uno-red' : 'bg-night-700'}`} data-testid="toast" data-kind={t.kind}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function ConnectionBanner() {
  const { t } = useTranslation();
  const connection = useApp((s) => s.connection);
  if (connection !== 'offline' && connection !== 'connecting') return null;
  return (
    <div className="fixed inset-x-0 bottom-0 z-[55] bg-uno-red/90 py-1 text-center text-sm font-bold">
      {connection === 'offline' ? t('common.offline') : t('common.connecting')}
    </div>
  );
}

/** An on/off switch with an optional one-line explanation under its label. */
export function Toggle({
  checked,
  onChange,
  label,
  hint,
  testId,
  disabled = false,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
  testId?: string;
  disabled?: boolean;
}) {
  return (
    <label className={`flex items-center justify-between gap-3 py-2 ${disabled ? 'opacity-60' : ''}`} data-testid={testId} data-checked={checked}>
      <span className="min-w-0">
        <span className="block">{label}</span>
        {hint && <span className="block text-xs leading-snug opacity-65">{hint}</span>}
      </span>
      <input type="checkbox" className="h-5 w-5 shrink-0 accent-[#ffd400]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

/** D19: faces are pure UNO style, so the meaning is explained here. */
export function LegendModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const swatch = (c: string) => <span className="inline-block h-4 w-4 rounded" style={{ background: c }} />;
  return (
    <Modal title={t('legend.title')} onClose={onClose} testId="legend">
      <h3 className="mb-1 font-bold text-gold">{t('legend.colors')}</h3>
      <ul className="mb-3 space-y-1">
        <li className="flex items-center gap-2">{swatch(UNO_COLORS.red)} {t('legend.red')}</li>
        <li className="flex items-center gap-2">{swatch(UNO_COLORS.blue)} {t('legend.blue')}</li>
        <li className="flex items-center gap-2">{swatch(UNO_COLORS.yellow)} {t('legend.yellow')}</li>
        <li className="flex items-center gap-2">{swatch(UNO_COLORS.green)} {t('legend.green')}</li>
      </ul>
      <h3 className="mb-1 font-bold text-gold">{t('legend.ranks')}</h3>
      <ul className="space-y-1">
        <li>{t('legend.one')}</li>
        <li>{t('legend.skip')}</li>
        <li>{t('legend.draw2')}</li>
        <li>{t('legend.reverse')}</li>
        <li>{t('legend.zero')}</li>
      </ul>
      <p className="mt-3 text-sm opacity-80">{t('legend.order')}</p>
    </Modal>
  );
}

export function errorText(t: (k: string) => string, code: string | undefined, fallback?: string): string {
  if (code) {
    const k = `errors.${code}`;
    const v = t(k);
    if (v !== k) return v;
  }
  return fallback ?? t('errors.generic');
}

const presetCache = new Map<string, string>();
function presetUrl(p: AvatarPreset): string {
  let url = presetCache.get(p);
  if (!url) {
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(avatarSvg(p))}`;
    presetCache.set(p, url);
  }
  return url;
}

/** Bots get a fixed character of their own (by name), so the table looks alive. */
export function botAvatar(name: string): string {
  return `preset:${botPreset(name)}`;
}

/**
 * A player's picture (D27, D33): their photo, their preset character, or their
 * initials. With `team`, a ring in the team colour.
 */
export function Avatar({ name, team, size = 44, avatar, userId }: { name: string; team?: 0 | 1; size?: number; avatar?: string | null; userId?: string | null }) {
  const a = parseAvatar(avatar);
  const ring = team === undefined ? 'transparent' : team === 0 ? '#3aa7f0' : '#f0743a';
  const frame = { width: size, height: size, boxShadow: `0 0 0 3px ${ring}, 0 3px 0 3px rgb(0 0 0 / 0.35)` };
  const src = a?.kind === 'preset' ? presetUrl(a.preset) : a?.kind === 'photo' && userId ? photoUrl(userId, a.version) : null;
  if (src) return <img src={src} alt="" draggable={false} className="shrink-0 rounded-full bg-night-900 object-cover" style={frame} data-avatar={avatar ?? ''} />;
  const initials = name.trim().slice(0, 2).toUpperCase();
  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-full font-black"
      style={{
        ...frame,
        background: team === 1 ? 'linear-gradient(160deg,#ff9b6b,#c8452a)' : 'linear-gradient(160deg,#5cc8ff,#1e6fb8)',
        fontSize: size * 0.38,
      }}
    >
      {initials}
    </div>
  );
}

/** Keeps a name as typed inside a sentence of the other direction (e.g. «محمد_400» in English text). */
export function isolate(name: string): string {
  return `\u2068${name}\u2069`;
}

/** Keeps numbers like \u00ab25 / 100\u00bb or \u00ab+35\u00bb in left-to-right order inside Arabic text (otherwise \u00ab25 / 100\u00bb shows as \u00ab100 / 25\u00bb). */
export function ltr(text: string): string {
  return `\u2066${text}\u2069`;
}
