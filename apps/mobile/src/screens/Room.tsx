/** One room: waiting for the owner's approval, the lobby, or the match (like the web's RoomRoute). */
import { useRoomVisit } from '@l400/client/game';
import { client, useApp } from '@l400/client/net';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, View } from 'react-native';
import { flag } from '../flags';
import { goHome } from '../nav';
import { sound } from '../sound';
import { Btn, Screen, Txt } from '../ui/kit';
import { Game } from './Game';
import { Loading } from './Join';
import { Lobby } from './Lobby';

const FAST = flag('fast');

export function Room({ code }: { code: string }) {
  const { t } = useTranslation();
  const { room, driver } = useRoomVisit(code, {
    playSound: (cue) => sound.play(cue),
    // in the background, catch up quickly; tests and "fewer animations" go faster too
    boost: () => (AppState.currentState !== 'active' ? 20 : FAST ? 8 : useApp.getState().settings.reducedMotion ? 3 : 1),
    exit: goHome,
  });

  useEffect(() => {
    sound.startMusic();
    return () => sound.stopMusic();
  }, []);

  if (!room) return <Loading />;
  if (room.you.role === 'pendingSpectator') {
    return (
      <Screen testID="waiting-approval">
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
          <Txt size={48}>👁</Txt>
          <Txt size={18} style={{ textAlign: 'center' }}>
            {t('game.waitingApproval')}
          </Txt>
          <Btn label={t('common.cancel')} onPress={() => void client.request('spectate:leave').finally(goHome)} testID="cancel-watch" />
        </View>
      </Screen>
    );
  }
  if (room.status === 'lobby') return <Lobby room={room} />;
  return <Game room={room} driver={driver} />;
}
