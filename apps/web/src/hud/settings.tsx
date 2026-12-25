/**
 * Settings (brief §12.5; Phase 5d, D41–D43) — one window, four tabs:
 * - General: this device's language, sound, music, graphics and animation;
 * - Notifications and Privacy: saved with the player on the server, which enforces them;
 * - Account: who I am, how I sign in, password, sign out, delete account.
 */
import { GUEST_NOTIFY_SWITCHES, NOTIFY_SWITCHES, type NotifySwitch, PRIVACY_SWITCHES, type PrivacySwitch, type SettingsPatch } from '@l400/shared';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { setLang } from '@l400/client/i18n';
import { accountSettings, api, hasFriends, isGuest, type Quality, RequestError, toast, updateSettings, useAccountSettings, useApp } from '@l400/client/net';
import { AuthProblem, accountsEnabled, sendPasswordReset, signInInfo, signOut } from '../net/auth';
import { usePushSwitch } from '@l400/client/ui';
import { Avatar, errorText, isolate, Modal, Toggle } from './ui';

export const SETTINGS_TABS = ['general', 'notify', 'privacy', 'account'] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

export function SettingsModal({ onClose, initialTab = 'general' }: { onClose: () => void; initialTab?: SettingsTab }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  useEffect(() => {
    void accountSettings.load(); // the latest — they may have been changed on another device
  }, []);
  return (
    <Modal title={t('settings.title')} onClose={onClose} testId="settings">
      <div role="tablist" className="mb-4 flex gap-1 rounded-2xl bg-black/30 p-1">
        {SETTINGS_TABS.map((id) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={`min-w-0 flex-1 truncate rounded-xl px-1.5 py-1.5 text-xs font-bold transition sm:text-sm ${tab === id ? 'bg-gold text-night-900' : 'opacity-80 hover:bg-white/10'}`}
            onClick={() => setTab(id)}
            data-testid={`settings-tab-${id}`}
          >
            {t(`settings.tabs.${id}`)}
          </button>
        ))}
      </div>
      <div role="tabpanel" data-testid={`settings-panel-${tab}`}>
        {tab === 'general' && <GeneralTab />}
        {tab === 'notify' && <NotifyTab />}
        {tab === 'privacy' && <PrivacyTab onClose={onClose} />}
        {tab === 'account' && <AccountTab onClose={onClose} />}
      </div>
    </Modal>
  );
}

/** A settings button that opens the window on a given tab (e.g. Privacy from the rankings). */
export function OpenSettingsButton({ tab, className = 'btn btn-ghost !px-3 !py-1 text-sm' }: { tab: SettingsTab; className?: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={className} onClick={() => setOpen(true)} data-testid={`open-settings-${tab}`}>
        ⚙️ {t('settings.open')}
      </button>
      {open && <SettingsModal initialTab={tab} onClose={() => setOpen(false)} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// General — this device only
// ---------------------------------------------------------------------------

function GeneralTab() {
  const { t } = useTranslation();
  const s = useApp((st) => st.settings);
  return (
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
  );
}

// ---------------------------------------------------------------------------
// Notifications and privacy — saved with the player (D41–D43)
// ---------------------------------------------------------------------------

/** Saves one switch: shown at once, put back with a message if the server refuses. */
function useSaveSwitch(): (patch: SettingsPatch) => void {
  const { t } = useTranslation();
  return (patch) =>
    void accountSettings.change(patch).catch((err: unknown) => toast(errorText(t, err instanceof RequestError ? err.error.code : undefined), 'error'));
}

function NotifyTab() {
  const { t } = useTranslation();
  const settings = useAccountSettings((s) => s.settings);
  const session = useApp((s) => s.session);
  const save = useSaveSwitch();
  const withFriends = hasFriends(session);
  // guests only get the notifications that apply to them (D41)
  const kinds = (withFriends ? NOTIFY_SWITCHES : GUEST_NOTIFY_SWITCHES).filter((k) => k !== 'popups');
  const toggle = (k: NotifySwitch) => (
    <Toggle
      key={k}
      label={t(`settings.notify.${k}`)}
      hint={t(`settings.notify.${k}Hint`)}
      checked={settings?.notify[k] ?? true}
      disabled={!settings}
      onChange={(v) => save({ notify: { [k]: v } } as SettingsPatch)}
      testId={`set-notify-${k}`}
    />
  );
  return (
    <div data-testid="settings-notify" data-loaded={settings !== null}>
      <BrowserPush />
      {toggle('popups')}
      <h3 className="mt-3 text-sm font-bold text-gold">{t('settings.notify.kinds')}</h3>
      {kinds.map(toggle)}
      {withFriends && <p className="mt-2 text-xs opacity-70">{t('settings.notify.invitesNote')}</p>}
      <p className="mt-3 text-xs opacity-60">{t('settings.synced')}</p>
    </div>
  );
}

/** D53 — push in this browser: per device, off until switched on here (the browser asks then). */
function BrowserPush() {
  const { t } = useTranslation();
  const p = usePushSwitch();
  if (!p.ready) return null;
  const note = !p.available ? t('settings.notify.pushUnavailableWeb') : p.blocked ? t('settings.notify.pushBlockedWeb') : `${t('settings.notify.pushHint')} ${t('settings.notify.pushDeviceOnly')}`;
  return (
    <div className="mb-2 border-b border-white/10 pb-2">
      <Toggle
        label={t('settings.notify.pushWeb')}
        hint={note}
        checked={p.on}
        disabled={!p.available || p.blocked || p.busy}
        onChange={(v) => void p.set(v)}
        testId="set-push-device"
      />
    </div>
  );
}

function PrivacyTab({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const settings = useAccountSettings((s) => s.settings);
  const session = useApp((s) => s.session);
  const inRoom = useApp((s) => s.room !== null);
  const save = useSaveSwitch();
  if (!hasFriends(session)) {
    // no friends or ranks without an account (D34, D38): nothing to keep private yet
    return (
      <div className="space-y-3" data-testid="settings-privacy-guest">
        <p className="opacity-80">{t('settings.privacy.guest')}</p>
        {isGuest(session) && accountsEnabled && !inRoom && (
          <button
            className="btn btn-primary w-full"
            onClick={() => {
              onClose();
              nav('/account');
            }}
          >
            {t('auth.signUp')}
          </button>
        )}
      </div>
    );
  }
  return (
    <div data-testid="settings-privacy" data-loaded={settings !== null}>
      <p className="mb-1 text-sm opacity-75">{t('settings.privacy.intro')}</p>
      {PRIVACY_SWITCHES.map((k: PrivacySwitch) => (
        <Toggle
          key={k}
          label={t(`settings.privacy.${k}`)}
          hint={t(`settings.privacy.${k}Hint`)}
          checked={settings?.privacy[k] ?? true}
          disabled={!settings}
          onChange={(v) => save({ privacy: { [k]: v } } as SettingsPatch)}
          testId={`set-privacy-${k}`}
        />
      ))}
      <p className="mt-3 text-xs opacity-60">{t('settings.synced')}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Account
// ---------------------------------------------------------------------------

function AccountTab({ onClose }: { onClose: () => void }) {
  return (
    <div className="space-y-3">
      <AccountSection onClose={onClose} />
      <SignInDetails />
    </div>
  );
}

/** D43 — the sign-in email and method (only I see them), and a link to change the password. */
function SignInDetails() {
  const { t } = useTranslation();
  const session = useApp((s) => s.session);
  const guest = isGuest(session);
  const [info, setInfo] = useState<Awaited<ReturnType<typeof signInInfo>>>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!guest) void signInInfo().then(setInfo, () => setInfo(null));
  }, [guest]);
  if (guest || !info) return null;
  const email = info.email;

  async function changePassword() {
    if (!email) return;
    setBusy(true);
    try {
      await sendPasswordReset(email);
      toast(t('settings.account.resetSent'));
    } catch (err) {
      toast(t(err instanceof AuthProblem ? err.key : 'errors.generic'), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-2 rounded-2xl bg-black/25 p-3 text-sm" data-testid="signin-details">
      {email && (
        <div>
          <div className="text-xs opacity-70">{t('settings.account.email')}</div>
          <div className="font-bold">
            <span dir="ltr" data-testid="account-email">
              {email}
            </span>
          </div>
          <div className="text-xs opacity-60">{t('settings.account.emailPrivate')}</div>
        </div>
      )}
      {info.method && (
        <div data-testid="account-method" data-method={info.method}>
          <span className="opacity-70">{t('settings.account.method')}: </span>
          <b>{t(`settings.account.methods.${info.method}`)}</b>
        </div>
      )}
      {info.hasPassword && email && (
        <button className="btn btn-ghost !px-3 !py-1 text-sm" disabled={busy} onClick={() => void changePassword()} data-testid="change-password">
          🔑 {t('settings.account.changePassword')}
        </button>
      )}
      <p className="text-xs opacity-60">{t('settings.account.editHint')}</p>
    </section>
  );
}

/** Account (Phase 5a): who I am, my profile, sign out, delete account — or create one as a guest. */
function AccountSection({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const session = useApp((s) => s.session);
  const inRoom = useApp((s) => s.room !== null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!session) return null;
  const guest = isGuest(session);
  const name = session.user.username ?? session.user.displayName;
  const go = (path: string) => {
    onClose();
    nav(path);
  };

  async function remove() {
    setBusy(true);
    try {
      await api.deleteAccount();
      onClose();
      await signOut();
      toast(t('auth.deleted'));
      nav('/', { replace: true });
    } catch (err) {
      toast(errorText(t, err instanceof RequestError ? err.error.code : undefined), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-2xl bg-black/25 p-3" data-testid="account-section">
      <div className="flex items-center gap-3">
        <Avatar name={name} size={40} avatar={session.user.avatar} userId={session.user.id} />
        <div className="min-w-0 flex-1 truncate text-sm font-bold">{guest ? t('auth.guestNow') : t('auth.signedInAs', { name: isolate(name) })}</div>
      </div>
      {!inRoom && (
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-ghost !px-3 !py-1 text-sm" onClick={() => go(session.user.username ? `/u/${encodeURIComponent(session.user.username)}` : '/me')} data-testid="my-profile">
            {t('profile.myProfile')}
          </button>
          {guest && accountsEnabled && (
            <button className="btn btn-primary !px-3 !py-1 text-sm" onClick={() => go('/account')} data-testid="go-account">
              {t('auth.signUp')}
            </button>
          )}
          {!guest && (
            <button
              className="btn btn-ghost !px-3 !py-1 text-sm"
              onClick={() => {
                onClose();
                void signOut().then(() => nav('/', { replace: true }));
              }}
              data-testid="sign-out"
            >
              {t('auth.signOut')}
            </button>
          )}
          {!guest && (
            <button className="btn btn-ghost !px-3 !py-1 text-sm text-red-300" onClick={() => setConfirm(true)} data-testid="delete-account">
              {t('auth.deleteAccount')}
            </button>
          )}
        </div>
      )}
      {confirm && (
        <div className="rounded-xl bg-uno-red/20 p-3 text-sm">
          <p className="mb-2">{t('auth.deleteConfirm')}</p>
          <div className="flex gap-2">
            <button className="btn btn-red flex-1 !py-1" disabled={busy} onClick={() => void remove()} data-testid="confirm-delete">
              {t('game.confirm')}
            </button>
            <button className="btn btn-ghost flex-1 !py-1" onClick={() => setConfirm(false)}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
