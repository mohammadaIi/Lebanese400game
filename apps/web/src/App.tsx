import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, Route, Routes } from 'react-router-dom';
import { ConnectionBanner, SettingsModal, Toasts } from './hud/ui';
import { useApp } from './net/store';
import { Home } from './screens/Home';
import { JoinRoute } from './screens/JoinRoute';
import { RoomRoute } from './screens/RoomRoute';
import { Welcome } from './screens/Welcome';

export function App() {
  const session = useApp((s) => s.session);
  return (
    <>
      <Routes>
        <Route path="/" element={session ? <Home /> : <Welcome />} />
        <Route path="/join/:code" element={<JoinRoute />} />
        <Route path="/watch/:code" element={<JoinRoute watch />} />
        <Route path="/room/:code" element={session ? <RoomRoute /> : <Navigate to="/" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toasts />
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
