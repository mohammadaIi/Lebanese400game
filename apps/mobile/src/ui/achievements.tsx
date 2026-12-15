/**
 * Badges on profiles (D39), like the web's grid: all 20, unlocked ones in
 * their tier colour with the date, locked ones grey with their progress; a tap
 * shows what a badge takes. Public, like the rest of the profile.
 */
import { useApp } from '@l400/client/net';
import { badgeGoal, badgeName, type BadgeTier, badgeTitle, shortDate, starsOf, tierOf } from '@l400/client/ui';
import { type Achievement, ACHIEVEMENTS, type AchievementsView, progressOf } from '@l400/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { Modal, Txt } from './kit';
import { ProgressBar } from './profileParts';
import { colors } from './theme';

/** Ring colour per tier. */
const TIER: Record<BadgeTier, string> = { bronze: '#d08a4a', silver: '#cfd8e3', gold: colors.gold, feat: '#e879f9' };
const TIER_TEXT: Record<BadgeTier, string> = { bronze: '#e3a46b', silver: '#dfe6ee', gold: colors.gold, feat: '#f0abfc' };

function Stars({ a, dim }: { a: Achievement; dim: boolean }) {
  const n = starsOf(a);
  if (!n) return null;
  return (
    <Txt size={10} color={dim ? 'rgba(255,255,255,0.4)' : TIER_TEXT[tierOf(a)]} style={{ lineHeight: 12 }}>
      {'★'.repeat(n)}
    </Txt>
  );
}

function Medal({ a, has, size }: { a: Achievement; has: boolean; size: number }) {
  const ring = has ? TIER[tierOf(a)] : 'rgba(255,255,255,0.15)';
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: size > 60 ? 4 : 2,
        borderColor: ring,
        backgroundColor: has ? `${ring}33` : 'rgba(255,255,255,0.05)',
        alignItems: 'center',
        justifyContent: 'center',
        opacity: has ? 1 : 0.4,
      }}
    >
      <Txt size={size * 0.5} style={{ lineHeight: size * 0.62 }}>
        {a.icon}
      </Txt>
    </View>
  );
}

function Progress({ value, goal, big = false }: { value: number; goal: number; big?: boolean }) {
  return (
    <View style={{ width: '100%', gap: 2 }}>
      <ProgressBar share={value / goal} height={big ? 10 : 6} />
      <Txt weight="bold" size={big ? 14 : 10} color={colors.muted} style={{ textAlign: 'center', writingDirection: 'ltr' }} testID="ach-progress">
        {value}/{goal}
      </Txt>
    </View>
  );
}

export function AchievementGrid({ view }: { view: AchievementsView }) {
  const { t } = useTranslation();
  const lang = useApp((s) => s.settings.lang);
  const [open, setOpen] = useState<Achievement | null>(null);
  const at = new Map<string, string | null>(view.unlocked.map((u) => [u.id, u.at]));
  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} testID="achievements">
        {ACHIEVEMENTS.map((a) => {
          const has = at.has(a.id);
          const when = at.get(a.id);
          const p = has ? null : progressOf(a.id, view.progress);
          return (
            <Pressable
              key={a.id}
              onPress={() => setOpen(a)}
              accessibilityRole="button"
              accessibilityLabel={badgeName(t, a)}
              style={{ flexBasis: '22%', flexGrow: 1, alignItems: 'center', gap: 4, borderRadius: 16, padding: 6, paddingTop: 8, backgroundColor: has ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.2)' }}
              testID={`ach-${a.id}`}
              dataSet={{ unlocked: has ? '1' : '0' }}
            >
              <Medal a={a} has={has} size={44} />
              <Stars a={a} dim={!has} />
              <Txt weight="bold" size={11} numberOfLines={2} style={{ textAlign: 'center', lineHeight: 14 }}>
                {badgeTitle(t, a)}
              </Txt>
              {has ? (
                <Txt size={10} color="rgba(255,255,255,0.6)">
                  {when ? shortDate(when, lang, false) : '✓'}
                </Txt>
              ) : p ? (
                <Progress value={p.value} goal={p.goal} />
              ) : (
                <Txt size={10}>🔒</Txt>
              )}
            </Pressable>
          );
        })}
      </View>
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
    <Modal title={badgeName(t, a)} onClose={onClose} testID="ach-detail">
      <View style={{ alignItems: 'center', gap: 12 }}>
        <Medal a={a} has={has} size={96} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Stars a={a} dim={false} />
          <Txt weight="black" size={14} color={TIER_TEXT[tier]}>
            {t(`achievements.tier.${tier}`)}
          </Txt>
        </View>
        <Txt weight="bold" size={18} style={{ textAlign: 'center' }}>
          {badgeGoal(t, a)}
        </Txt>
        {has ? (
          <Txt weight="bold" color={colors.green} testID="ach-detail-status" dataSet={{ unlocked: '1' }}>
            ✓ {at ? t('achievements.unlockedOn', { date: shortDate(at, lang) }) : t('achievements.unlocked')}
          </Txt>
        ) : (
          <>
            <Txt color={colors.muted} testID="ach-detail-status" dataSet={{ unlocked: '0' }}>
              🔒 {t('achievements.locked')}
            </Txt>
            {p && (
              <View style={{ width: '100%', maxWidth: 320 }}>
                <Progress value={p.value} goal={p.goal} big />
              </View>
            )}
          </>
        )}
      </View>
    </Modal>
  );
}
