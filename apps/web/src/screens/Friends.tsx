/**
 * Friends page (Phase 5b, D34–D35): my friends with their status, requests
 * waiting (mine and theirs), and a search by username. Accounts only.
 */
import { type PlayerSearchResult, type PublicUser, searchPrefix, SOCIAL_LIMITS } from '@l400/shared';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { SettingsButton } from '../App';
import { Bell, FriendRow, RemoveFriendDialog, useBusy } from '../hud/social';
import { ltr } from '../hud/ui';
import { accountsEnabled } from '../net/auth';
import { client } from '../net/client';
import { relationOf, social, useSocial } from '../net/social';
import { isGuest, toast, useApp } from '../net/store';

const TABS = ['friends', 'requests', 'find'] as const;
type Tab = (typeof TABS)[number];

export function Friends() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const session = useApp((s) => s.session);
  const guest = isGuest(session);
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABS.find((x) => x === params.get('tab')) ?? 'friends';
  const waiting = useSocial((s) => s.friends?.incoming.length ?? 0);

  useEffect(() => {
    client.connect();
    if (!guest) void social.loadFriends();
  }, [guest, session?.token]);

  return (
    <main className="mx-auto flex min-h-full w-full max-w-3xl flex-col gap-4 p-4 sm:p-6" data-testid="friends-page">
      <header className="flex items-center justify-between gap-2">
        <button className="btn btn-ghost !px-3 !py-2" onClick={() => nav('/')} data-testid="friends-back">
          ← {t('auth.back')}
        </button>
        <h1 className="min-w-0 flex-1 truncate text-center text-xl font-black">👥 {t('friends.title')}</h1>
        <div className="flex gap-2">
          <Bell />
          <SettingsButton />
        </div>
      </header>

      {guest ? (
        <section className="panel space-y-3 p-5 text-center" data-testid="friends-guest">
          <h2 className="text-xl font-black">{t('friends.accountsOnly')}</h2>
          <p className="opacity-80">{t('friends.accountsOnlyHint')}</p>
          {accountsEnabled && (
            <Link to="/account" className="btn btn-primary inline-flex" data-testid="friends-sign-up">
              {t('auth.signUp')}
            </Link>
          )}
        </section>
      ) : (
        <>
          <nav className="grid grid-cols-3 gap-1 rounded-2xl bg-black/30 p-1" role="tablist">
            {TABS.map((x) => (
              <button
                key={x}
                role="tab"
                aria-selected={tab === x}
                className={`relative rounded-xl px-2 py-2 text-sm font-bold transition ${tab === x ? 'bg-gold text-black' : 'opacity-80 hover:bg-white/10'}`}
                onClick={() => setParams(x === 'friends' ? {} : { tab: x }, { replace: true })}
                data-testid={`tab-${x}`}
              >
                {t(`friends.tabs.${x}`)}
                {x === 'requests' && waiting > 0 && (
                  <span className="ms-1.5 inline-block min-w-5 rounded-full bg-uno-red px-1 text-xs leading-5 text-white" data-testid="requests-count">
                    {waiting}
                  </span>
                )}
              </button>
            ))}
          </nav>
          {tab === 'friends' && <FriendsTab />}
          {tab === 'requests' && <RequestsTab />}
          {tab === 'find' && <FindTab />}
        </>
      )}
    </main>
  );
}

function FriendsTab() {
  const { t } = useTranslation();
  const friends = useSocial((s) => s.friends);
  const [removing, setRemoving] = useState<PublicUser | null>(null);
  if (!friends) return <p className="opacity-70">{t('common.loading')}</p>;
  const list = friends.friends;
  const online = list.filter((f) => f.status !== 'offline').length;
  return (
    <section className="panel space-y-3 p-4" data-testid="friends-list">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-bold">{t('friends.count', { n: ltr(`${list.length} / ${SOCIAL_LIMITS.friends}`) })}</span>
        {list.length > 0 && <span className="opacity-75">{t('friends.online', { n: online })}</span>}
      </div>
      {list.length === 0 ? (
        <div className="space-y-3 text-center">
          <p className="opacity-75">{t('friends.none')}</p>
          <Link to="/friends?tab=find" replace className="btn btn-primary inline-flex" data-testid="find-friends">
            🔍 {t('friends.find')}
          </Link>
        </div>
      ) : (
        <ul className="space-y-2">
          {list.map((f) => (
            <FriendRow key={f.user.id} f={f}>
              <button className="btn btn-ghost !px-2.5 !py-1 text-sm" onClick={() => setRemoving(f.user)} aria-label={t('friends.remove')} title={t('friends.remove')} data-testid="remove-friend">
                ✕
              </button>
            </FriendRow>
          ))}
        </ul>
      )}
      {removing && <RemoveFriendDialog user={removing} onClose={() => setRemoving(null)} />}
    </section>
  );
}

function RequestsTab() {
  const { t } = useTranslation();
  const friends = useSocial((s) => s.friends);
  const [busy, run] = useBusy();
  if (!friends) return <p className="opacity-70">{t('common.loading')}</p>;
  const { incoming, outgoing } = friends;
  if (incoming.length === 0 && outgoing.length === 0)
    return (
      <section className="panel p-5 text-center opacity-80" data-testid="no-requests">
        {t('friends.noRequests')}
      </section>
    );
  return (
    <>
      {incoming.length > 0 && (
        <section className="panel space-y-3 p-4" data-testid="incoming">
          <h2 className="font-black">{t('friends.incoming')}</h2>
          <ul className="space-y-2">
            {incoming.map((r) => (
              <FriendRow key={r.user.id} f={r}>
                <button className="btn btn-primary !px-3 !py-1 text-sm" disabled={busy} onClick={() => void run(() => social.accept(r.user.id))} data-testid="accept-request">
                  ✔ {t('friends.accept')}
                </button>
                <button className="btn btn-ghost !px-3 !py-1 text-sm" disabled={busy} onClick={() => void run(() => social.reject(r.user.id))} data-testid="reject-request">
                  {t('friends.reject')}
                </button>
              </FriendRow>
            ))}
          </ul>
        </section>
      )}
      {outgoing.length > 0 && (
        <section className="panel space-y-3 p-4" data-testid="outgoing">
          <h2 className="font-black">{t('friends.outgoing')}</h2>
          <ul className="space-y-2">
            {outgoing.map((r) => (
              <FriendRow key={r.user.id} f={r}>
                <button className="btn btn-ghost !px-3 !py-1 text-sm" disabled={busy} onClick={() => void run(() => social.cancel(r.user.id))} data-testid="cancel-request">
                  {t('friends.cancel')}
                </button>
              </FriendRow>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** D34: search accounts by username (look-alikes match, at least 2 letters). */
function FindTab() {
  const { t } = useTranslation();
  const friends = useSocial((s) => s.friends);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<PlayerSearchResult[] | null>(null);
  const [busy, run] = useBusy();
  const seq = useRef(0);
  const prefix = searchPrefix(q);

  useEffect(() => {
    const n = ++seq.current;
    if (!prefix) {
      setResults(null);
      return;
    }
    const timer = setTimeout(() => {
      social
        .search(q)
        .then((r) => {
          if (n === seq.current) setResults(r);
        })
        .catch(() => {
          if (n === seq.current) setResults([]);
        });
    }, 250);
    return () => clearTimeout(timer);
    // the prefix decides whether the answer can change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefix]);

  return (
    <section className="panel space-y-3 p-4" data-testid="find">
      <input
        className="input"
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t('friends.searchPlaceholder')}
        aria-label={t('friends.searchPlaceholder')}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        dir="auto"
        maxLength={30}
        autoFocus
        data-testid="friend-search"
      />
      {!prefix ? (
        <p className="text-sm opacity-70">{t('friends.searchHint')}</p>
      ) : results === null ? (
        <p className="text-sm opacity-70">{t('common.loading')}</p>
      ) : results.length === 0 ? (
        <p className="text-sm opacity-70" data-testid="no-results">
          {t('friends.noResults')}
        </p>
      ) : (
        <ul className="space-y-2" data-testid="search-results">
          {results.map((r) => {
            // my lists are the freshest answer (they change as I act)
            const rel = r.relation === 'self' ? 'self' : (relationOf(friends, r.user.id) ?? r.relation);
            return (
              <FriendRow key={r.user.id} f={{ user: r.user }}>
                {rel === 'self' ? (
                  <span className="text-sm opacity-70">{t('common.you')}</span>
                ) : rel === 'friend' ? (
                  <span className="text-sm font-bold text-green-300" data-relation="friend">
                    ✓ {t('friends.isFriend')}
                  </span>
                ) : rel === 'incoming' ? (
                  <button className="btn btn-primary !px-3 !py-1 text-sm" disabled={busy} onClick={() => void run(() => social.accept(r.user.id))} data-testid="accept-request">
                    ✔ {t('friends.accept')}
                  </button>
                ) : rel === 'outgoing' ? (
                  <button className="btn btn-ghost !px-3 !py-1 text-sm" disabled={busy} onClick={() => void run(() => social.cancel(r.user.id))} data-testid="cancel-request" data-relation="outgoing">
                    ⏳ {t('friends.cancel')}
                  </button>
                ) : (
                  <button
                    className="btn btn-primary !px-3 !py-1 text-sm"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        const res = await social.request(r.user.id);
                        toast(t(res.status === 'friends' ? 'friends.nowFriends' : 'friends.sentToast'));
                      })
                    }
                    data-testid="add-friend"
                  >
                    ＋ {t('friends.add')}
                  </button>
                )}
              </FriendRow>
            );
          })}
        </ul>
      )}
    </section>
  );
}
