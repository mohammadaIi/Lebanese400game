/**
 * Phase 5c — badges on profiles (D39): all 20 in a grid, unlocked ones in
 * their tier colour with the date, locked ones grey with their progress; a tap
 * shows what a badge takes. Public, like the rest of the profile.
 */
import { type Achievement, ACHIEVEMENTS, type AchievementsView, progressOf } from '@l400/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useApp } from '@l400/client/net';
import { badgeGoal, badgeName, type BadgeTier, badgeTitle, starsOf, tierOf } from '@l400/client/ui';
import { Modal } from './ui';

/** Ring and glow per tier. */
const TIER_STYLE: Record<BadgeTier, string> = {
  bronze: 'ring-[#d08a4a] bg-[#d08a4a]/20',
  silver: 'ring-[#cfd8e3] bg-[#cfd8e3]/20',
  gold: 'ring-gold bg-gold/20',
  feat: 'ring-fuchsia-400 bg-fuchsia-400/20',
};
const TIER_TEXT: Record<BadgeTier, string> = { bronze: 'text-[#e3a46b]', silver: 'text-[#dfe6ee]', gold: 'text-gold', feat: 'text-fuchsia-300' };
const LOCKED = 'bg-white/5 opacity-40 ring-white/15 grayscale';

function date(iso: string, lang: string, year: boolean): string {
  return new Date(iso).toLocaleDateString(lang === 'ar' ? 'ar-LB' : 'en-GB', year ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' });
}

function Stars({ a, dim }: { a: Achievement; dim: boolean }) {
  const n = starsOf(a);
  if (!n) return null;
  return (
    <span className={`text-[10px] leading-none ${dim ? 'opacity-40' : TIER_TEXT[tierOf(a)]}`} aria-hidden>
      {'★'.repeat(n)}
    </span>
  );
}

function Progress({ value, goal, big = false }: { value: number; goal: number; big?: boolean }) {
  return (
    <div className="w-full">
      <div className={`overflow-hidden rounded-full bg-white/15 ${big ? 'h-2.5' : 'h-1.5'}`}>
        <div className="h-full rounded-full bg-gradient-to-r from-gold to-uno-red" style={{ width: `${Math.round((value / goal) * 100)}%` }} />
      </div>
      <div className={`mt-0.5 font-bold opacity-75 ${big ? 'text-sm' : 'text-[10px]'}`} dir="ltr" data-testid="ach-progress">
        {value}/{goal}
      </div>
    </div>
  );
}

export function AchievementGrid({ view }: { view: AchievementsView }) {
  const { t } = useTranslation();
  const lang = useApp((s) => s.settings.lang);
  const [open, setOpen] = useState<Achievement | null>(null);
  const at = new Map<string, string | null>(view.unlocked.map((u) => [u.id, u.at]));
  return (
    <>
      <ul className="grid grid-cols-4 gap-2 sm:grid-cols-5" data-testid="achievements">
        {ACHIEVEMENTS.map((a) => {
          const has = at.has(a.id);
          const when = at.get(a.id);
          const p = has ? null : progressOf(a.id, view.progress);
          return (
            <li key={a.id}>
              <button
                className={`flex h-full w-full flex-col items-center gap-1 rounded-2xl p-1.5 pt-2 text-center transition hover:bg-white/10 ${has ? 'bg-white/[0.07]' : 'bg-black/20'}`}
                onClick={() => setOpen(a)}
                title={badgeName(t, a)}
                data-testid={`ach-${a.id}`}
                data-unlocked={has ? '1' : '0'}
              >
                <span className={`flex size-11 items-center justify-center rounded-full text-2xl ring-2 ${has ? TIER_STYLE[tierOf(a)] : LOCKED}`}>{a.icon}</span>
                <Stars a={a} dim={!has} />
                <span className="line-clamp-2 text-[11px] font-bold leading-tight">{badgeTitle(t, a)}</span>
                {has ? (
                  <span className="text-[10px] opacity-60">{when ? date(when, lang, false) : '✓'}</span>
                ) : p ? (
                  <Progress value={p.value} goal={p.goal} />
                ) : (
                  <span className="text-[10px] opacity-50">🔒</span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {open && <BadgeDetail a={open} has={at.has(open.id)} at={at.get(open.id) ?? null} view={view} onClose={() => setOpen(null)} />}
    </>
  );
}

/** One badge: what it takes, its tier, and when it was unlocked (or how far it is). */
function BadgeDetail({ a, has, at, view, onClose }: { a: Achievement; has: boolean; at: string | null; view: AchievementsView; onClose: () => void }) {
  const { t } = useTranslation();
  const lang = useApp((s) => s.settings.lang);
  const tier = tierOf(a);
  const p = progressOf(a.id, view.progress);
  return (
    <Modal title={badgeName(t, a)} onClose={onClose} testId="ach-detail">
      <div className="flex flex-col items-center gap-3 text-center">
        <span className={`flex size-24 items-center justify-center rounded-full text-5xl ring-4 ${has ? TIER_STYLE[tier] : LOCKED}`}>{a.icon}</span>
        <span className={`flex items-center gap-1.5 text-sm font-black ${TIER_TEXT[tier]}`}>
          <Stars a={a} dim={false} />
          {t(`achievements.tier.${tier}`)}
        </span>
        <p className="text-lg font-bold">{badgeGoal(t, a)}</p>
        {has ? (
          <p className="font-bold text-green-300" data-testid="ach-detail-status" data-unlocked="1">
            ✓ {at ? t('achievements.unlockedOn', { date: date(at, lang, true) }) : t('achievements.unlocked')}
          </p>
        ) : (
          <>
            <p className="opacity-75" data-testid="ach-detail-status" data-unlocked="0">
              🔒 {t('achievements.locked')}
            </p>
            {p && (
              <div className="w-full max-w-xs">
                <Progress value={p.value} goal={p.goal} big />
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
