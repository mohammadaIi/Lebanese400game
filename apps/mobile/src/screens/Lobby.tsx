/**
 * The room before the match (brief §13): seats around the table, owner
 * controls (D5, D12), ready and start, and inviting through the phone's share
 * sheet (WhatsApp, Telegram, Messenger…) or by copying the link.
 */
import { screenPosition, type Seat, teamOf } from '@l400/engine';
import { client, toast } from '@l400/client/net';
import { botAvatar, useAct } from '@l400/client/ui';
import type { RoomSnapshot, SeatInfo } from '@l400/shared';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler, Platform, Share, View } from 'react-native';
import { goHome } from '../nav';
import { Avatar, Btn, Modal, Panel, Screen, Txt } from '../ui/kit';
import { useDir } from '../ui/layout';
import { SettingsButton } from '../ui/settings';
import { InviteFriendsButton } from '../ui/social';
import { colors } from '../ui/theme';

/** The system share sheet exists on phones; in browsers only where the Web Share API does. */
const canShare = Platform.OS !== 'web' || (typeof navigator !== 'undefined' && 'share' in navigator);

function ShareInvite({ room }: { room: RoomSnapshot }) {
  const { t } = useTranslation();
  const text = `${t('app.name')} — ${room.code}`;
  const url = room.inviteUrl;
  async function copy() {
    try {
      await Clipboard.setStringAsync(url);
      toast(t('common.copied'));
    } catch {
      toast(url);
    }
  }
  async function share() {
    try {
      // Android shows `message` only; iOS adds `url` as a link preview
      await Share.share(Platform.OS === 'ios' ? { message: text, url } : { message: `${text} ${url}`, title: t('app.name') });
    } catch {
      /* closed */
    }
  }
  return (
    <Panel style={{ gap: 12, width: '100%' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Txt weight="bold">{t('lobby.invite')}</Txt>
        <View style={{ backgroundColor: 'rgba(0,0,0,0.3)', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 2 }}>
          <Txt weight="black" size={18} style={{ letterSpacing: 4, writingDirection: 'ltr' }} testID="room-code">
            {room.code}
          </Txt>
        </View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {canShare && <Btn variant="primary" label={`📤 ${t('lobby.share')}`} onPress={() => void share()} style={{ flexGrow: 1 }} testID="share-link" />}
        <Btn label={`🔗 ${t('lobby.copyLink')}`} onPress={() => void copy()} style={{ flexGrow: 1 }} testID="copy-link" />
      </View>
    </Panel>
  );
}

export function Lobby({ room }: { room: RoomSnapshot }) {
  const { t } = useTranslation();
  const dir = useDir();
  const act = useAct();
  const [swapFrom, setSwapFrom] = useState<Seat | null>(null);
  const [leaving, setLeaving] = useState(false);
  const me = room.you;
  const persp = (me.seat ?? 0) as Seat;
  const isOwner = me.isOwner;
  const humans = room.seats.filter((s) => s.occupant.kind === 'human');
  const allFilled = room.seats.every((s) => s.occupant.kind !== 'empty');
  const allReady = humans.every((s) => s.occupant.kind !== 'human' || s.occupant.userId === room.ownerUserId || s.occupant.ready);
  const myOcc = me.seat !== null ? room.seats[me.seat]?.occupant : undefined;
  const otherHumans = humans.filter((s) => s.occupant.kind === 'human' && s.occupant.userId !== me.userId);

  // Android's back button asks before leaving the room
  useEffect(() => {
    if (Platform.OS !== 'android') return; // the only platform with a back button
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setLeaving(true);
      return true;
    });
    return () => sub.remove();
  }, []);

  async function leave(newOwnerUserId?: string) {
    await act('room:leave', newOwnerUserId ? { newOwnerUserId } : {});
    client.resetRoom();
    setLeaving(false);
    goHome();
  }

  function SeatCard({ info }: { info: SeatInfo }) {
    const o = info.occupant;
    const team = teamOf(info.seat);
    const isMe = o.kind === 'human' && o.userId === me.userId;
    const isOwnerSeat = o.kind === 'human' && o.userId === room.ownerUserId;
    return (
      <Panel style={{ flex: 1, minHeight: 112, alignItems: 'center', justifyContent: 'center', gap: 4, padding: 8, direction: dir }} testID={`seat-${info.seat}`}>
        {o.kind === 'empty' ? (
          <>
            <Txt size={28} color="rgba(255,255,255,0.4)">
              ＋
            </Txt>
            <Txt size={13} color={colors.muted} style={{ textAlign: 'center' }}>
              {t('lobby.empty')}
            </Txt>
            {isOwner && <Btn small label={`🤖 ${t('lobby.addBot')}`} onPress={() => void act('room:addBot', { seat: info.seat })} testID={`add-bot-${info.seat}`} />}
          </>
        ) : (
          <>
            <Avatar name={o.kind === 'bot' ? o.name : o.displayName} team={team} size={48} avatar={o.kind === 'bot' ? botAvatar(o.name) : o.avatar} userId={o.kind === 'human' ? o.userId : null} />
            <Txt weight="bold" size={14} numberOfLines={2} style={{ textAlign: 'center' }}>
              {o.kind === 'bot' ? `🤖 ${o.name}` : o.displayName}
              {isMe && <Txt color={colors.gold}> ({t('common.you')})</Txt>}
            </Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 4 }}>
              {isOwnerSeat && <Tag text={`👑 ${t('common.owner')}`} bg="rgba(255,212,0,0.2)" color={colors.gold} />}
              {o.kind === 'human' && !isOwnerSeat && <Tag text={o.ready ? `✔ ${t('lobby.ready')}` : t('lobby.notReady')} bg={o.ready ? 'rgba(39,162,67,0.3)' : 'rgba(255,255,255,0.1)'} color={o.ready ? colors.green : '#fff'} />}
              {o.kind === 'human' && !o.connected && <Tag text={t('game.status.disconnected')} bg="rgba(224,38,47,0.3)" color="#fff" />}
            </View>
            {isOwner && !isMe && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 4 }}>
                {o.kind === 'bot' ? (
                  <Btn small label={t('lobby.removeBot')} onPress={() => void act('room:removeBot', { seat: info.seat })} textStyle={{ fontSize: 12 }} />
                ) : (
                  <>
                    <Btn small label={t('lobby.kick')} onPress={() => void act('room:kick', { seat: info.seat })} textStyle={{ fontSize: 12 }} />
                    <Btn small label={`👑 ${t('lobby.makeOwner')}`} onPress={() => void act('room:transferOwner', { userId: o.userId })} textStyle={{ fontSize: 12 }} />
                  </>
                )}
              </View>
            )}
          </>
        )}
        {isOwner && (
          <Btn
            small
            variant={swapFrom === info.seat ? 'primary' : 'ghost'}
            label={swapFrom !== null && swapFrom !== info.seat ? t('lobby.moveHere') : '⇄'}
            textStyle={{ fontSize: 12 }}
            onPress={() => {
              if (swapFrom === null) setSwapFrom(info.seat);
              else {
                if (swapFrom !== info.seat) void act('room:swapSeats', { a: swapFrom, b: info.seat });
                setSwapFrom(null);
              }
            }}
            testID={`swap-${info.seat}`}
          />
        )}
      </Panel>
    );
  }

  // the seats as they sit at the table, from my chair (left and right are the table's, also in Arabic)
  const at = (pos: 'top' | 'left' | 'right' | 'bottom') => room.seats.find((s) => screenPosition(persp, s.seat) === pos);
  const seat = (pos: 'top' | 'left' | 'right' | 'bottom') => {
    const info = at(pos);
    return info ? <SeatCard info={info} /> : <View style={{ flex: 1 }} />;
  };

  return (
    <Screen scroll testID="lobby">
      <View style={{ width: '100%', maxWidth: 672, alignSelf: 'center', gap: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Btn small label={`← ${t('common.leave')}`} onPress={() => setLeaving(true)} testID="lobby-leave" />
          <Txt weight="black" size={18} numberOfLines={1} style={{ flexShrink: 1 }}>
            {t('lobby.title')} {room.code} {room.locked ? '🔒' : ''}
          </Txt>
          <SettingsButton />
        </View>

        <ShareInvite room={room} />
        <InviteFriendsButton room={room} />

        <View style={{ gap: 8, direction: 'ltr' }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }} />
            {seat('top')}
            <View style={{ flex: 1 }} />
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {seat('left')}
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 999, backgroundColor: '#6e4529', padding: 8, aspectRatio: 1, alignSelf: 'center' }}>
              <Txt size={11} style={{ textAlign: 'center' }}>
                {t('lobby.partners')}
              </Txt>
            </View>
            {seat('right')}
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }} />
            {seat('bottom')}
            <View style={{ flex: 1 }} />
          </View>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, paddingBottom: 16 }}>
          {!isOwner && myOcc?.kind === 'human' && (
            <Btn variant={myOcc.ready ? 'ghost' : 'primary'} label={myOcc.ready ? t('lobby.notReady') : `✔ ${t('lobby.imReady')}`} onPress={() => void act('room:ready', { ready: !myOcc.ready })} testID="ready" />
          )}
          {isOwner && (
            <>
              {!allFilled && <Btn label={`🤖 ${t('lobby.fillBots')}`} onPress={() => void act('room:fillBots')} testID="fill-bots" />}
              <Btn label={room.locked ? `🔓 ${t('lobby.unlock')}` : `🔒 ${t('lobby.lock')}`} onPress={() => void act('room:lock', { locked: !room.locked })} testID="lock" />
              <Btn variant="primary" label={`▶ ${t('lobby.start')}`} disabled={!allFilled || !allReady} onPress={() => void act('room:start')} testID="start" textStyle={{ fontSize: 18 }} />
            </>
          )}
          {isOwner && (!allFilled || !allReady) && (
            <Txt size={14} color={colors.muted} style={{ width: '100%', textAlign: 'center' }}>
              {t('lobby.needAll')}
            </Txt>
          )}
        </View>
      </View>

      {leaving && (
        <Modal title={t('game.leaveLobby')} onClose={() => setLeaving(false)} testID="leave-lobby-dialog">
          {isOwner && otherHumans.length > 0 ? (
            <View style={{ gap: 8 }}>
              <Txt>{t('game.chooseOwner')}</Txt>
              {otherHumans.map((s) =>
                s.occupant.kind === 'human' ? <Btn key={s.seat} label={`👑 ${s.occupant.displayName}`} onPress={() => void leave(s.occupant.kind === 'human' ? s.occupant.userId : undefined)} /> : null,
              )}
            </View>
          ) : (
            <Btn variant="red" label={t('common.leave')} onPress={() => void leave()} testID="confirm-leave-lobby" />
          )}
        </Modal>
      )}
    </Screen>
  );
}

function Tag({ text, bg, color }: { text: string; bg: string; color: string }) {
  return (
    <View style={{ backgroundColor: bg, borderRadius: 999, paddingHorizontal: 8 }}>
      <Txt size={12} color={color}>
        {text}
      </Txt>
    </View>
  );
}
