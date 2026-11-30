import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { sound } from '../audio/SoundEngine';
import { FAST } from '../flags';
import { GameDriver } from '../game/driver';
import { errorText } from '../hud/ui';
import { client, RequestError } from '../net/client';
import { toast, useApp } from '../net/store';
import { GameScreen } from './GameScreen';
import { Lobby } from './Lobby';

export function RoomRoute() {
  const { t } = useTranslation();
  const { code = '' } = useParams();
  const nav = useNavigate();
  const room = useApp((s) => s.room);
  const closed = useApp((s) => s.closed);
  const spectate = useApp((s) => s.spectate);

  // One driver per room visit: it sees every game snapshot from the start.
  const driver = useMemo(
    () =>
      new GameDriver({
        playSound: (cue) => sound.play(cue),
        boost: () => (document.hidden ? 20 : FAST ? 8 : useApp.getState().settings.reducedMotion ? 3 : 1),
      }),
    [],
  );
  useEffect(() => {
    const current = useApp.getState().game;
    if (current) driver.push({ ...current, events: [] });
    return client.onGame((g) => driver.push(g));
  }, [driver]);

  // Page reload / direct link: take our seat back.
  useEffect(() => {
    client.connect();
    const r = useApp.getState().room;
    if (r && r.code === code) return;
    client.request('room:join', { code }).catch((err: unknown) => {
      toast(errorText(t, err instanceof RequestError ? err.error.code : undefined), 'error');
      nav('/', { replace: true });
    });
  }, [code, nav, t]);

  useEffect(() => {
    sound.startMusic();
    return () => sound.stopMusic();
  }, []);

  useEffect(() => {
    if (!closed || closed.code !== code) return;
    if (closed.reason === 'kicked') toast(t('errors.KICKED'), 'error');
    nav('/', { replace: true });
  }, [closed, code, nav, t]);

  useEffect(() => {
    if (spectate?.status === 'denied') {
      toast(t('game.denied'), 'error');
      nav('/', { replace: true });
    }
  }, [spectate, nav, t]);

  if (!room || room.code !== code) return <main className="flex min-h-full items-center justify-center opacity-80">{t('common.loading')}</main>;
  if (room.you.role === 'pendingSpectator') {
    return (
      <main className="flex min-h-full flex-col items-center justify-center gap-4 p-6 text-center" data-testid="waiting-approval">
        <div className="text-5xl">👁</div>
        <p className="text-lg">{t('game.waitingApproval')}</p>
        <button className="btn btn-ghost" onClick={() => void client.request('spectate:leave').finally(() => nav('/'))}>
          {t('common.cancel')}
        </button>
      </main>
    );
  }
  if (room.status === 'lobby') return <Lobby room={room} />;
  return <GameScreen room={room} driver={driver} />;
}
