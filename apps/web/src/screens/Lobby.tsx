import { screenPosition, type Seat, teamOf } from '@l400/engine';
import type { RoomSnapshot, SeatInfo } from '@l400/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { SettingsButton } from '../App';
import { InviteFriendsButton } from '../hud/social';
import { Avatar, botAvatar, errorText, Modal } from '../hud/ui';
import { client, RequestError } from '../net/client';
import { toast } from '../net/store';

const POS_CLASS: Record<string, string> = {
  bottom: 'col-start-2 row-start-3',
  left: 'col-start-1 row-start-2',
  top: 'col-start-2 row-start-1',
  right: 'col-start-3 row-start-2',
};

export function useAct() {
  const { t } = useTranslation();
  return async (event: string, payload: unknown = {}) => {
    try {
      return await client.request(event, payload);
    } catch (err) {
      toast(errorText(t, err instanceof RequestError ? err.error.code : undefined, err instanceof Error ? err.message : undefined), 'error');
      return undefined;
    }
  };
}

export function ShareInvite({ room }: { room: RoomSnapshot }) {
  const { t } = useTranslation();
  const text = `${t('app.name')} — ${room.code}`;
  const url = room.inviteUrl;
  const enc = encodeURIComponent;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast(t('common.copied'));
    } catch {
      toast(url);
    }
  };
  return (
    <section className="panel w-full space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold">{t('lobby.invite')}</h2>
        <span className="rounded-lg bg-black/30 px-3 py-1 font-black tracking-[0.25em]" dir="ltr" data-testid="room-code">
          {room.code}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-ghost !py-2" onClick={copy} data-testid="copy-link">
          🔗 {t('lobby.copyLink')}
        </button>
        {'share' in navigator && (
          <button className="btn btn-ghost !py-2" onClick={() => void navigator.share({ title: t('app.name'), text, url }).catch(() => {})}>
            📤 {t('lobby.share')}
          </button>
        )}
        <a className="btn !py-2 bg-[#25d366] text-white" href={`https://wa.me/?text=${enc(`${text} ${url}`)}`} target="_blank" rel="noreferrer">
          WhatsApp
        </a>
        <a className="btn !py-2 bg-[#2aabee] text-white" href={`https://t.me/share/url?url=${enc(url)}&text=${enc(text)}`} target="_blank" rel="noreferrer">
          Telegram
        </a>
        <a className="btn !py-2 bg-[#0084ff] text-white" href={`fb-messenger://share/?link=${enc(url)}`}>
          Messenger
        </a>
      </div>
    </section>
  );
}

export function Lobby({ room }: { room: RoomSnapshot }) {
  const { t } = useTranslation();
  const nav = useNavigate();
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

  async function leave(newOwnerUserId?: string) {
    await act('room:leave', newOwnerUserId ? { newOwnerUserId } : {});
    client.resetRoom();
    nav('/');
  }

  function SeatCard({ info }: { info: SeatInfo }) {
    const o = info.occupant;
    const pos = screenPosition(persp, info.seat);
    const team = teamOf(info.seat);
    const isMe = o.kind === 'human' && o.userId === me.userId;
    const isOwnerSeat = o.kind === 'human' && o.userId === room.ownerUserId;
    return (
      <div className={`panel flex min-h-28 flex-col items-center justify-center gap-1 p-3 text-center ${POS_CLASS[pos]}`} data-testid={`seat-${info.seat}`}>
        {o.kind === 'empty' ? (
          <>
            <div className="text-3xl opacity-40">＋</div>
            <div className="text-sm opacity-70">{t('lobby.empty')}</div>
            {isOwner && (
              <button className="btn btn-ghost !px-3 !py-1 text-sm" onClick={() => void act('room:addBot', { seat: info.seat })} data-testid={`add-bot-${info.seat}`}>
                🤖 {t('lobby.addBot')}
              </button>
            )}
          </>
        ) : (
          <>
            <Avatar
              name={o.kind === 'bot' ? o.name : o.displayName}
              team={team}
              size={52}
              avatar={o.kind === 'bot' ? botAvatar(o.name) : o.avatar}
              userId={o.kind === 'human' ? o.userId : null}
            />
            <div className="font-bold leading-tight">
              {o.kind === 'bot' ? `🤖 ${o.name}` : o.displayName}
              {isMe && <span className="ms-1 text-gold">({t('common.you')})</span>}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-1 text-xs">
              {isOwnerSeat && <span className="rounded-full bg-gold/20 px-2 text-gold">👑 {t('common.owner')}</span>}
              {o.kind === 'human' && !isOwnerSeat && (
                <span className={`rounded-full px-2 ${o.ready ? 'bg-uno-green/30 text-green-200' : 'bg-white/10'}`}>{o.ready ? `✔ ${t('lobby.ready')}` : t('lobby.notReady')}</span>
              )}
              {o.kind === 'human' && !o.connected && <span className="rounded-full bg-uno-red/30 px-2">{t('game.status.disconnected')}</span>}
            </div>
            {isOwner && !isMe && (
              <div className="mt-1 flex flex-wrap justify-center gap-1">
                {o.kind === 'bot' ? (
                  <button className="btn btn-ghost !px-2 !py-0.5 text-xs" onClick={() => void act('room:removeBot', { seat: info.seat })}>
                    {t('lobby.removeBot')}
                  </button>
                ) : (
                  <>
                    <button className="btn btn-ghost !px-2 !py-0.5 text-xs" onClick={() => void act('room:kick', { seat: info.seat })}>
                      {t('lobby.kick')}
                    </button>
                    <button className="btn btn-ghost !px-2 !py-0.5 text-xs" onClick={() => void act('room:transferOwner', { userId: o.userId })}>
                      👑 {t('lobby.makeOwner')}
                    </button>
                  </>
                )}
              </div>
            )}
          </>
        )}
        {isOwner && (
          <button
            className={`btn !px-2 !py-0.5 text-xs ${swapFrom === info.seat ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => {
              if (swapFrom === null) setSwapFrom(info.seat);
              else {
                if (swapFrom !== info.seat) void act('room:swapSeats', { a: swapFrom, b: info.seat });
                setSwapFrom(null);
              }
            }}
          >
            {swapFrom !== null && swapFrom !== info.seat ? t('lobby.moveHere') : '⇄'}
          </button>
        )}
      </div>
    );
  }

  return (
    <main className="mx-auto flex min-h-full max-w-2xl flex-col items-center gap-4 p-4" data-testid="lobby">
      <header className="flex w-full items-center justify-between gap-2">
        <button className="btn btn-ghost !py-2" onClick={() => setLeaving(true)} data-testid="lobby-leave">
          ← {t('common.leave')}
        </button>
        <h1 className="text-xl font-black">
          {t('lobby.title')} <span dir="ltr">{room.code}</span> {room.locked && '🔒'}
        </h1>
        <SettingsButton />
      </header>

      <ShareInvite room={room} />
      <InviteFriendsButton room={room} />

      <section className="relative grid w-full grid-cols-3 grid-rows-3 gap-2">
        <div className="col-start-2 row-start-2 flex items-center justify-center rounded-full bg-[radial-gradient(circle,#8a5a35,#5a3920)] p-2 text-center text-xs opacity-90 shadow-inner">
          {t('lobby.partners')}
        </div>
        {room.seats.map((s) => (
          <SeatCard key={s.seat} info={s} />
        ))}
      </section>

      <footer className="flex w-full flex-wrap items-center justify-center gap-2 pb-6">
        {!isOwner && myOcc?.kind === 'human' && (
          <button className={`btn ${myOcc.ready ? 'btn-ghost' : 'btn-primary'}`} onClick={() => void act('room:ready', { ready: !myOcc.ready })} data-testid="ready">
            {myOcc.ready ? t('lobby.notReady') : `✔ ${t('lobby.imReady')}`}
          </button>
        )}
        {isOwner && (
          <>
            {!allFilled && (
              <button className="btn btn-ghost" onClick={() => void act('room:fillBots')} data-testid="fill-bots">
                🤖 {t('lobby.fillBots')}
              </button>
            )}
            <button className="btn btn-ghost" onClick={() => void act('room:lock', { locked: !room.locked })}>
              {room.locked ? `🔓 ${t('lobby.unlock')}` : `🔒 ${t('lobby.lock')}`}
            </button>
            <button className="btn btn-primary text-lg" disabled={!allFilled || !allReady} onClick={() => void act('room:start')} data-testid="start">
              ▶ {t('lobby.start')}
            </button>
          </>
        )}
        {isOwner && (!allFilled || !allReady) && <p className="w-full text-center text-sm opacity-70">{t('lobby.needAll')}</p>}
      </footer>

      {leaving && (
        <Modal title={t('game.leaveLobby')} onClose={() => setLeaving(false)}>
          {isOwner && otherHumans.length > 0 ? (
            <>
              <p className="mb-3">{t('game.chooseOwner')}</p>
              <div className="flex flex-col gap-2">
                {otherHumans.map((s) =>
                  s.occupant.kind === 'human' ? (
                    <button key={s.seat} className="btn btn-ghost" onClick={() => void leave(s.occupant.kind === 'human' ? s.occupant.userId : undefined)}>
                      👑 {s.occupant.displayName}
                    </button>
                  ) : null,
                )}
              </div>
            </>
          ) : (
            <button className="btn btn-red w-full" onClick={() => void leave()} data-testid="confirm-leave-lobby">
              {t('common.leave')}
            </button>
          )}
        </Modal>
      )}
    </main>
  );
}
