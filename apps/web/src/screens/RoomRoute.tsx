import { useRoomVisit } from '@l400/client/game';
import { client, useApp } from '@l400/client/net';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { sound } from '../audio/SoundEngine';
import { FAST } from '../flags';
import { GameScreen } from './GameScreen';
import { Lobby } from './Lobby';

export function RoomRoute() {
  const { t } = useTranslation();
  const { code = '' } = useParams();
  const nav = useNavigate();
  const { room, driver } = useRoomVisit(code, {
    playSound: (cue) => sound.play(cue),
    boost: () => (document.hidden ? 20 : FAST ? 8 : useApp.getState().settings.reducedMotion ? 3 : 1),
    exit: () => nav('/', { replace: true }),
  });

  useEffect(() => {
    sound.startMusic();
    return () => sound.stopMusic();
  }, []);

  if (!room) return <main className="flex min-h-full items-center justify-center opacity-80">{t('common.loading')}</main>;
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
