/**
 * Invite links: /join/CODE (take a seat) and /watch/CODE (ask to spectate),
 * also opened from `lebanese400://join/CODE`. Signs the player in first if
 * needed (a guest name or an account, then its username), then carries on to
 * the room (spec §13.3).
 */
import { client, RequestError, toast, useApp } from '@l400/client/net';
import { errorText } from '@l400/client/ui';
import { RoomCodeSchema } from '@l400/shared';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { takeReturn } from '../net/auth';
import { goHome } from '../nav';
import { Btn, Screen, Txt } from '../ui/kit';
import { ChooseUsername } from './Account';
import { Welcome } from './Welcome';

export function Join({ code: rawCode, watch = false }: { code: string; watch?: boolean }) {
  const { t } = useTranslation();
  const session = useApp((s) => s.session);
  const connection = useApp((s) => s.connection);
  const [offerWatch, setOfferWatch] = useState(false);
  const started = useRef(false);
  const parsed = RoomCodeSchema.safeParse(rawCode.toUpperCase());

  useEffect(() => {
    if (session) client.connect();
  }, [session]);

  useEffect(() => {
    if (!session || session.needsUsername || started.current) return;
    if (!parsed.success) {
      toast(t('errors.ROOM_NOT_FOUND'), 'error');
      goHome();
      return;
    }
    if (connection !== 'online') return; // the request needs the socket
    started.current = true;
    takeReturn(); // we are where the invite pointed
    client.resetRoom();
    const c = parsed.data;
    const go = watch ? client.request('spectate:request', { code: c }) : client.request('room:join', { code: c });
    go.then(() => router.replace(`/room/${c}`)).catch((err: unknown) => {
      const codeErr = err instanceof RequestError ? err.error.code : undefined;
      if (!watch && (codeErr === 'MATCH_IN_PROGRESS' || codeErr === 'LEFT_MATCH' || codeErr === 'ROOM_FULL')) {
        setOfferWatch(true);
        return;
      }
      toast(errorText(t, codeErr), 'error');
      goHome();
    });
  }, [session, connection, parsed.success, parsed.data, watch, t]);

  if (!session) return <Welcome />;
  if (session.needsUsername) return <ChooseUsername />;

  if (offerWatch) {
    return (
      <Screen>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
          <Txt size={18} style={{ textAlign: 'center' }}>
            {t('errors.MATCH_IN_PROGRESS')}
          </Txt>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn variant="primary" label={`👁 ${t('home.watch')}`} onPress={() => router.replace(`/watch/${rawCode}`)} testID="ask-watch" />
            <Btn label={t('common.close')} onPress={goHome} />
          </View>
        </View>
      </Screen>
    );
  }
  return <Loading />;
}

export function Loading() {
  const { t } = useTranslation();
  return (
    <Screen>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Txt color="rgba(255,255,255,0.8)">{t('common.loading')}</Txt>
      </View>
    </Screen>
  );
}
