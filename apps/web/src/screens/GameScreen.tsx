import type { Seat } from '@l400/engine';
import { type GameDriver, useGameController } from '@l400/client/game';
import { useApp } from '@l400/client/net';
import { TableCanvas } from '@l400/client/table';
import type { RoomSnapshot } from '@l400/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { SettingsButton } from '../App';
import { sound } from '../audio/SoundEngine';
import { BiddingPanel, MatchEnd, RoundOverlay, ScoreboardModal, SeatBadge, SpectatorRequests, TieDecision } from '../hud/hud';
import { InviteFriendsButton } from '../hud/social';
import { StickerLayer, StickerTray } from '../hud/stickers';
import { LegendModal, Modal } from '../hud/ui';

export function GameScreen({ room, driver }: { room: RoomSnapshot; driver: GameDriver }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const quality = useApp((s) => s.settings.quality);
  const [modal, setModal] = useState<'scores' | 'legend' | 'leave' | 'restart' | null>(null);
  const g = useGameController(room, driver, { playSound: (cue) => sound.play(cue) });
  const { display, game, left, timerFraction, mySeat, spectator, delaySec, idle, myTurn, canBid, canDeal, playable, selected, turnName, selectedName, otherActive, canRestart, restarting } = g;
  const [teamA, teamB] = g.teamScores;

  async function leave(newOwnerUserId?: string) {
    await g.leave(newOwnerUserId);
    nav('/');
  }

  async function restart() {
    await g.restart();
    setModal(null);
  }

  return (
    <main className="fixed inset-0 overflow-hidden select-none" data-testid="game" data-phase={display.phase} data-seq={display.seq} data-busy={display.busy ? '1' : '0'} data-myturn={myTurn ? '1' : '0'} data-playable={playable ? [...playable].join(',') : ''} data-candeal={canDeal ? '1' : '0'}>
      <div className="absolute inset-0">
        <TableCanvas
          display={display}
          quality={quality}
          selected={selected}
          playable={playable}
          canDeal={canDeal}
          onCardTap={g.onCardTap}
          onCardSwipe={g.onCardSwipe}
          onDeckTap={g.deal}
        />
      </div>

      {/* top bar */}
      <header className="absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-2 bg-gradient-to-b from-black/60 to-transparent p-2">
        <div className="flex shrink-0 gap-1">
          <button className="btn btn-ghost !px-2.5 !py-1.5 sm:!px-3" onClick={() => setModal('leave')} data-testid="leave">
            🚪
          </button>
          {canRestart && (
            <button className="btn btn-ghost !px-2.5 !py-1.5 sm:!px-3" onClick={() => setModal('restart')} aria-label={t('game.restart')} title={t('game.restart')} data-testid="restart">
              🔄
            </button>
          )}
          <InviteFriendsButton room={room} compact />
        </div>
        <div className="flex min-w-0 items-center gap-3 rounded-full bg-black/40 px-3 py-1 text-sm font-bold" dir="ltr">
          <span className="truncate opacity-80">{display.decisive ? `⚡ ${t('game.decisive')}` : t('game.round', { n: display.roundNumber })}</span>
          <span className="text-team-a">{teamA}</span>
          <span className="opacity-50">:</span>
          <span className="text-team-b">{teamB}</span>
        </div>
        <div className="flex shrink-0 gap-1">
          <button className="btn btn-ghost !px-2.5 !py-1.5 sm:!px-3" onClick={() => setModal('scores')} data-testid="open-scores">
            📊
          </button>
          <button className="btn btn-ghost !px-2.5 !py-1.5 sm:!px-3" onClick={() => setModal('legend')} aria-label={t('common.help')}>
            ❓
          </button>
          <SettingsButton className="!px-2.5 !py-1.5 sm:!px-3" />
        </div>
      </header>

      {spectator && (
        <div className="absolute left-2 top-16 z-20 rounded-full bg-uno-blue/80 px-4 py-1 text-sm font-bold" data-testid="spectating">
          👁 {t('game.spectating')} · {t('game.delayed', { s: delaySec })}
        </div>
      )}
      {spectator && !game && (
        <div className="absolute inset-x-0 top-[42%] z-20 flex justify-center px-6 text-center" data-testid="spectator-wait">
          <div className="rounded-2xl bg-black/70 px-5 py-3 font-bold">{t('game.spectatorWait', { s: delaySec })}</div>
        </div>
      )}
      {room.paused && <div className="absolute left-1/2 top-24 z-20 -translate-x-1/2 rounded-full bg-uno-red/80 px-4 py-1 text-sm font-bold">{t('game.paused')}</div>}

      {([0, 1, 2, 3] as Seat[]).map((s) => (
        <SeatBadge key={s} room={room} display={display} seat={s} timerFraction={display.turn === s ? timerFraction : null} />
      ))}

      {/* centre messages */}
      <div className="pointer-events-none absolute inset-x-0 top-[38%] z-20 flex flex-col items-center gap-2 px-4 text-center">
        {display.banner && (
          <div key={display.banner.id} className="pop rounded-2xl bg-black/70 px-5 py-2 text-lg font-black" data-testid="banner">
            {t(display.banner.key, display.banner.params ?? {})}
          </div>
        )}
        {display.trickWinner !== null && <div className="pop rounded-full bg-gold px-4 py-1 font-black text-black">{t('game.trickTo', { name: g.nameOf(display.trickWinner) })}</div>}
        {display.phase === 'dealing' && !display.dealing && (
          <div className="rounded-full bg-black/60 px-4 py-1 font-bold" data-testid="deal-hint">
            {canDeal ? `👆 ${t('game.tapDeck')}` : t('game.dealing', { name: g.nameOf(display.dealer) })}
          </div>
        )}
      </div>

      {/* my turn / waiting line just above my hand */}
      {(display.phase === 'playing' || display.phase === 'bidding') && !spectator && idle && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[24%] z-20 flex justify-center sm:bottom-[33%]">
          <div className={`rounded-full px-4 py-1 text-sm font-bold ${myTurn ? 'turn-pulse bg-gold text-black' : 'bg-black/50'}`} data-testid="turn-line">
            {myTurn
              ? `${t('game.yourTurn')}${left ? ` · ${Math.ceil(left.left)}s` : ''}${display.phase === 'playing' ? ` — ${selectedName ?? t('game.tapToPlay')}` : ''}`
              : t('game.waitingFor', { name: turnName })}
          </div>
        </div>
      )}

      <StickerLayer perspective={display.perspective} />
      {!spectator && mySeat !== null && <StickerTray onSend={g.sendSticker} />}

      {canBid && <BiddingPanel display={display} onBid={g.bid} />}
      {display.roundOverlay && <RoundOverlay room={room} round={display.roundOverlay} />}
      {display.phase === 'awaitingTieDecision' && idle && (
        <TieDecision isOwner={room.you.isOwner} seconds={left?.left ?? null} onDecide={g.decideTie} />
      )}
      {display.phase === 'matchEnd' && idle && (
        <MatchEnd
          room={room}
          display={display}
          onHome={() => {
            g.resetRoom();
            nav('/');
          }}
        />
      )}
      <SpectatorRequests room={room} onDecide={g.decideSpectator} />

      {modal === 'scores' && <ScoreboardModal room={room} display={display} onClose={() => setModal(null)} />}
      {modal === 'legend' && <LegendModal onClose={() => setModal(null)} />}
      {modal === 'restart' && (
        <Modal title={t('game.restart')} onClose={() => setModal(null)} testId="restart-dialog">
          <p className="mb-4 opacity-90">{t('game.restartQuestion')}</p>
          <div className="flex gap-2">
            <button className="btn btn-red flex-1" disabled={restarting} onClick={() => void restart()} data-testid="confirm-restart">
              {t('game.confirm')}
            </button>
            <button className="btn btn-ghost flex-1" onClick={() => setModal(null)} data-testid="cancel-restart">
              {t('common.cancel')}
            </button>
          </div>
        </Modal>
      )}
      {modal === 'leave' && (
        <Modal title={t('game.leaveTitle')} onClose={() => setModal(null)} testId="leave-dialog">
          {!spectator && display.phase !== 'matchEnd' && <p className="mb-3 opacity-90">{t('game.leaveFinal')}</p>}
          {!spectator && room.you.isOwner && otherActive.length > 0 && display.phase !== 'matchEnd' ? (
            <>
              <p className="mb-2 font-bold">{t('game.chooseOwner')}</p>
              <div className="flex flex-col gap-2">
                {otherActive.map((s) =>
                  s.occupant.kind === 'human' ? (
                    <button key={s.seat} className="btn btn-ghost" onClick={() => void leave(s.occupant.kind === 'human' ? s.occupant.userId : undefined)}>
                      👑 {s.occupant.displayName}
                    </button>
                  ) : null,
                )}
              </div>
            </>
          ) : (
            <button className="btn btn-red w-full" onClick={() => void leave()} data-testid="confirm-leave">
              {t('common.leave')}
            </button>
          )}
        </Modal>
      )}
    </main>
  );
}
