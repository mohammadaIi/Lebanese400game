import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { setLang } from '../i18n';
import { type Quality, updateSettings, useApp } from '../net/store';
import { UNO_COLORS } from '../table/cardArt';

export function Modal({ title, children, onClose, testId }: { title: string; children: ReactNode; onClose?: () => void; testId?: string }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" onClick={onClose} data-testid={testId}>
      <div className="panel pop w-full max-w-md max-h-[90vh] overflow-y-auto bg-night-900/95 p-5" onClick={(e) => e.stopPropagation()}>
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
        <div key={t.id} className={`pop rounded-full px-4 py-2 text-sm font-bold shadow-lg ${t.kind === 'error' ? 'bg-uno-red' : 'bg-night-700'}`}>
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

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-center justify-between gap-3 py-2">
      <span>{label}</span>
      <input type="checkbox" className="h-5 w-5 accent-[#ffd400]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export function SettingsModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const s = useApp((st) => st.settings);
  return (
    <Modal title={t('settings.title')} onClose={onClose} testId="settings">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3 py-2">
          <span>{t('settings.language')}</span>
          <div className="flex gap-2">
            {(['ar', 'en'] as const).map((l) => (
              <button
                key={l}
                className={`btn !px-3 !py-1 ${s.lang === l ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => {
                  updateSettings({ lang: l });
                  void setLang(l);
                }}
              >
                {l === 'ar' ? 'العربية' : 'English'}
              </button>
            ))}
          </div>
        </div>
        <Toggle label={t('settings.sound')} checked={s.soundOn} onChange={(v) => updateSettings({ soundOn: v })} />
        <input type="range" min={0} max={1} step={0.05} value={s.soundVolume} onChange={(e) => updateSettings({ soundVolume: Number(e.target.value) })} className="w-full accent-[#ffd400]" aria-label={t('settings.volume')} />
        <Toggle label={t('settings.music')} checked={s.musicOn} onChange={(v) => updateSettings({ musicOn: v })} />
        <input type="range" min={0} max={1} step={0.05} value={s.musicVolume} onChange={(e) => updateSettings({ musicVolume: Number(e.target.value) })} className="w-full accent-[#ffd400]" aria-label={t('settings.volume')} />
        <div className="flex items-center justify-between gap-3 py-2">
          <span>{t('settings.quality')}</span>
          <select className="input !w-auto !py-1" value={s.quality} onChange={(e) => updateSettings({ quality: e.target.value as Quality })}>
            {(['auto', 'low', 'medium', 'high'] as const).map((q) => (
              <option key={q} value={q} className="bg-night-900">
                {t(`settings.${q}`)}
              </option>
            ))}
          </select>
        </div>
        <Toggle label={t('settings.reducedMotion')} checked={s.reducedMotion} onChange={(v) => updateSettings({ reducedMotion: v })} />
      </div>
    </Modal>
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

export function Avatar({ name, team, size = 44 }: { name: string; team: 0 | 1; size?: number }) {
  const initials = name.trim().slice(0, 2).toUpperCase();
  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-full font-black"
      style={{
        width: size,
        height: size,
        background: team === 0 ? 'linear-gradient(160deg,#5cc8ff,#1e6fb8)' : 'linear-gradient(160deg,#ff9b6b,#c8452a)',
        boxShadow: '0 3px 0 rgb(0 0 0 / 0.35)',
        fontSize: size * 0.38,
      }}
    >
      {initials}
    </div>
  );
}
