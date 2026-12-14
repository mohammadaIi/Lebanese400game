/**
 * D26 — video stickers: a tray to send one (players only) and the bubbles that
 * pop up beside the sender's seat, playing the clip with its sound.
 */
import { type Seat, screenPosition } from '@l400/engine';
import { getSticker, STICKER_COOLDOWN_MS, STICKERS, type StickerId } from '@l400/shared';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { sound } from '../audio/SoundEngine';
import { useApp } from '@l400/client/net';

/**
 * Beside each seat badge, never on another player's badge (physical sides, also in Arabic):
 * side players' stickers sit above their badge, the top player's below theirs, mine next to
 * the sticker button (on portrait phones at the right, where there is room).
 */
const BUBBLE_POS: Record<string, string> = {
  bottom: 'right-3 bottom-[31%] sm:right-auto sm:left-[15rem] sm:bottom-[30%]',
  left: 'left-3 bottom-[71%]',
  top: 'left-1/2 -translate-x-1/2 top-[7.5rem] sm:left-[calc(50%+5.5rem)] sm:translate-x-0 sm:top-28',
  right: 'right-3 bottom-[71%]',
};

/** Largest bubble, [width, height] in px. On phones the top seat's fits between the side badges. */
const BOX = { phone: [120, 130], phoneTop: [85, 130], wide: [200, 160] } as const;

/** Stickers whose sound already started (React may mount a component twice in development). */
const played = new Set<number>();

function Bubble({ id, seat, stickerId, perspective }: { id: number; seat: Seat; stickerId: StickerId; perspective: Seat }) {
  const st = getSticker(stickerId)!;
  const video = useRef<HTMLVideoElement>(null);
  const [fading, setFading] = useState(false);
  useEffect(() => {
    // the video plays muted; the sound goes through the unlocked game audio so phones allow it
    void video.current?.play().catch(() => {});
    if (!played.has(id)) {
      played.add(id);
      sound.playSticker(stickerId);
    }
    const t = setTimeout(() => setFading(true), st.durationMs);
    return () => clearTimeout(t);
  }, [id, stickerId, st.durationMs]);
  const pos = screenPosition(perspective, seat);
  const fit = ([w, h]: readonly [number, number]) => `${Math.round(st.width * Math.min(h / st.height, w / st.width))}px`;
  const size = { '--bw': fit(pos === 'top' ? BOX.phoneTop : BOX.phone), '--bw-sm': fit(BOX.wide), aspectRatio: `${st.width} / ${st.height}` } as CSSProperties;
  return (
    // under the bidding panel and overlays (z-20+), above the seat badges (z-10)
    <div
      className={`pointer-events-none absolute z-[15] w-[var(--bw)] overflow-hidden rounded-2xl border-[3px] border-white bg-black shadow-2xl transition-opacity duration-500 sm:w-[var(--bw-sm)] ${fading ? 'opacity-0' : 'pop'} ${BUBBLE_POS[pos]}`}
      style={size}
      data-testid={`sticker-${seat}`}
      data-sticker={stickerId}
    >
      <video ref={video} src={`/${st.video}`} poster={`/${st.poster}`} muted playsInline autoPlay preload="auto" className="h-full w-full object-cover" />
    </div>
  );
}

export function StickerLayer({ perspective }: { perspective: Seat }) {
  const stickers = useApp((s) => s.stickers);
  return (
    <>
      {stickers.map((s) => (
        <Bubble key={s.key} id={s.key} seat={s.seat} stickerId={s.stickerId} perspective={perspective} />
      ))}
    </>
  );
}

export function StickerTray({ onSend }: { onSend: (id: StickerId) => Promise<unknown> }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [coolUntil, setCoolUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (coolUntil <= Date.now()) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [coolUntil]);
  const cooling = coolUntil > now;
  return (
    <div className="absolute left-[11.5rem] bottom-[31%] z-30 sm:bottom-[36%]">
      <button
        className="btn btn-ghost !h-12 !w-12 !p-0 text-2xl"
        onClick={() => setOpen((o) => !o)}
        disabled={cooling}
        aria-label={t('game.stickers')}
        data-testid="sticker-button"
      >
        😊
      </button>
      {open && (
        // phones: centred on screen so it never runs off the edge; wider screens: above the button
        <div
          className="panel pop fixed bottom-[calc(31%+3.5rem)] left-1/2 flex w-max max-w-[94vw] -translate-x-1/2 flex-wrap justify-center gap-2 bg-night-900/95 p-2 sm:absolute sm:bottom-14 sm:left-0 sm:translate-x-0"
          data-testid="sticker-tray"
        >
          {STICKERS.map((st) => (
            <button
              key={st.id}
              className="h-14 w-14 overflow-hidden rounded-xl border-2 border-white/30 bg-black active:scale-95 sm:h-16 sm:w-16"
              onClick={() => {
                setOpen(false);
                setCoolUntil(Date.now() + STICKER_COOLDOWN_MS);
                setNow(Date.now());
                void onSend(st.id);
              }}
              data-testid={`send-${st.id}`}
            >
              <img src={`/${st.poster}`} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
