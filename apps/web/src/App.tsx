import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { NotePopups } from './hud/social';
import { SettingsModal } from './hud/settings';
import { ConnectionBanner, Toasts } from './hud/ui';
import { isGuest, useApp } from '@l400/client/net';
import { AuthCallback, ChooseUsername, ResetPassword } from './screens/Account';
import { Dashboard } from './screens/Dashboard';
import { Friends } from './screens/Friends';
import { JoinRoute } from './screens/JoinRoute';
import { Profile } from './screens/Profile';
import { Rankings } from './screens/Rankings';
import { RoomRoute } from './screens/RoomRoute';
import { Welcome } from './screens/Welcome';
import { onPushOpen } from './push/webPush';

export function App() {
  const session = useApp((s) => s.session);
  const navigate = useNavigate();
  // D53: a push notification clicked while the game is open in this tab
  useEffect(() => onPushOpen((path) => void navigate(path)), [navigate]);
  return (
    <>
      <Routes>
        <Route path="/" element={!session ? <Welcome /> : session.needsUsername ? <ChooseUsername /> : <Dashboard />} />
        <Route path="/account" element={session && !isGuest(session) ? <Navigate to="/" replace /> : <Welcome upgrade={!!session} />} />
        <Route path="/auth/callback" element={<AuthCallback />} />
        <Route path="/auth/reset" element={<ResetPassword />} />
        <Route path="/u/:username" element={<Profile />} />
        <Route path="/me" element={session ? <Profile own /> : <Navigate to="/" replace />} />
        <Route path="/friends" element={session && !session.needsUsername ? <Friends /> : <Navigate to="/" replace />} />
        <Route path="/rankings" element={session && !session.needsUsername ? <Rankings /> : <Navigate to="/" replace />} />
        <Route path="/join/:code" element={<JoinRoute />} />
        <Route path="/watch/:code" element={<JoinRoute watch />} />
        <Route path="/room/:code" element={session ? <RoomRoute /> : <Navigate to="/" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toasts />
      {session && <NotePopups />}
      <ConnectionBanner />
    </>
  );
}

/** Gear button that opens Settings (used on every screen). */
export function SettingsButton({ className = '' }: { className?: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={`btn btn-ghost ${className || '!px-3 !py-2'}`} onClick={() => setOpen(true)} aria-label={t('common.settings')} data-testid="open-settings">
        ⚙️
      </button>
      {open && <SettingsModal onClose={() => setOpen(false)} />}
    </>
  );
}
