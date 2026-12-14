/**
 * D26 — video stickers in the app: the tray (players only) and the bubbles
 * beside the sender's seat, playing the clip (expo-video, muted) with its
 * sound through the game audio. Positions are the web's, on the table's
 * left and right in every language.
 */
import { useApp } from '@l400/client/net';
import { type Seat, screenPosition } from '@l400/engine';
import { getSticker, STICKER_COOLDOWN_MS, STICKERS, type StickerId } from '@l400/shared';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Animated, Image, Platform, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { media } from '../assets';
import { sound } from '../sound';
import { Btn } from '../ui/kit';
import { useWide } from '../ui/layout';
import { Pop } from '../ui/motion';
import { colors } from '../ui/theme';

/** Largest bubble, [width, height]. On phones the top seat's fits between the side badges. */
const BOX = { phone: [120, 130], phoneTop: [85, 130], wide: [200, 160] } as const;

/** Stickers whose sound already started. */
const played = new Set<number>();

function bubblePos(pos: string, wide: boolean, top: number): ViewStyle {
  switch (pos) {
    case 'bottom':
      return wide ? { left: 240, bottom: '30%' } : { right: 12, bottom: '31%' };
    case 'left':
      return { left: 12, bottom: '71%' };
    case 'right':
      return { right: 12, bottom: '71%' };
    default:
      return wide ? { left: '50%', marginLeft: 88, top: top + 112 } : { left: 0, right: 0, top: top + 120, alignItems: 'center' };
  }
}

function Bubble({ id, seat, stickerId, perspective }: { id: number; seat: Seat; stickerId: StickerId; perspective: Seat }) {
  const st = getSticker(stickerId)!;
  const wide = useWide();
  const insets = useSafeAreaInsets();
  const fade = useRef(new Animated.Value(1)).current;
  const player = useVideoPlayer(media(st.video) ?? null, (p) => {
    p.muted = true; // the sound plays through the game audio
    p.loop = false;
    p.play();
  });
  useEffect(() => {
    if (!played.has(id)) {
      played.add(id);
      sound.playSticker(stickerId);
    }
    const timer = setTimeout(() => Animated.timing(fade, { toValue: 0, duration: 500, useNativeDriver: Platform.OS !== 'web' }).start(), st.durationMs);
    return () => clearTimeout(timer);
  }, [id, stickerId, st.durationMs, fade]);
  const pos = screenPosition(perspective, seat);
  const [bw, bh] = wide ? BOX.wide : pos === 'top' ? BOX.phoneTop : BOX.phone;
  const scale = Math.min(bh / st.height, bw / st.width);
  const size = { width: Math.round(st.width * scale), height: Math.round(st.height * scale) };
  return (
    // under the bidding panel and overlays, above the seat badges
    <View pointerEvents="none" style={[{ position: 'absolute', zIndex: 15 }, bubblePos(pos, wide, insets.top)]}>
      <Pop>
        <Animated.View style={[styles.bubble, size, { opacity: fade }]} testID={`sticker-${seat}`} dataSet={{ sticker: stickerId }}>
          <Image source={media(st.poster)} style={StyleSheet.absoluteFill} resizeMode="cover" />
          <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />
        </Animated.View>
      </Pop>
    </View>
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
  const wide = useWide();
  const [open, setOpen] = useState(false);
  const [coolUntil, setCoolUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (coolUntil <= Date.now()) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [coolUntil]);
  const cooling = coolUntil > now;
  const tile = wide ? 64 : 56;
  return (
    <>
      <View style={{ position: 'absolute', left: 184, bottom: wide ? '36%' : '31%', zIndex: 30 }}>
        <Btn onPress={() => setOpen((o) => !o)} disabled={cooling} accessibilityLabel={t('game.stickers')} style={{ width: 48, height: 48, paddingHorizontal: 0, paddingVertical: 0 }} testID="sticker-button">
          <Animated.Text style={{ fontSize: 24 }}>😊</Animated.Text>
        </Btn>
      </View>
      {open && (
        // phones: centred above the button row so it never runs off the edge; wider screens: above the button
        <View style={[{ position: 'absolute', bottom: wide ? '36%' : '31%', marginBottom: 56, zIndex: 31 }, wide ? { left: 184 } : { left: 0, right: 0, alignItems: 'center' }]} pointerEvents="box-none">
          <Pop style={styles.tray} testID="sticker-tray">
            {STICKERS.map((st) => (
              <Pressable
                key={st.id}
                style={({ pressed }) => [styles.tile, { width: tile, height: tile }, pressed && { transform: [{ scale: 0.95 }] }]}
                onPress={() => {
                  setOpen(false);
                  setCoolUntil(Date.now() + STICKER_COOLDOWN_MS);
                  setNow(Date.now());
                  void onSend(st.id);
                }}
                accessibilityRole="button"
                testID={`send-${st.id}`}
              >
                <Image source={media(st.poster)} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
              </Pressable>
            ))}
          </Pop>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  bubble: { borderRadius: 16, borderWidth: 3, borderColor: '#fff', backgroundColor: '#000', overflow: 'hidden' },
  tray: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, padding: 8, borderRadius: 20, borderWidth: 1, borderColor: colors.panelBorder, backgroundColor: 'rgba(26,18,48,0.95)', maxWidth: 360 },
  tile: { borderRadius: 12, borderWidth: 2, borderColor: 'rgba(255,255,255,0.3)', backgroundColor: '#000', overflow: 'hidden' },
});
