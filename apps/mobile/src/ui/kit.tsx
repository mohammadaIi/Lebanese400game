/**
 * Building blocks for the app's screens, matching the web app's look:
 * text in Cairo, buttons (gold, ghost, red), glass panels, dialogs, toasts.
 */
import { avatarSvg, parseAvatar } from '@l400/shared';
import { photoUrl, useApp } from '@l400/client/net';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Image,
  Modal as RNModal,
  Pressable,
  type PressableProps,
  ScrollView,
  type StyleProp,
  StyleSheet,
  Switch,
  Text,
  type TextProps,
  type TextStyle,
  View,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, RadialGradient, Rect, Stop, SvgXml } from 'react-native-svg';
import { colors, font, type Weight } from './theme';

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

/** Cairo's own line height is very tall (about 1.9×); this is the web's (Tailwind) spacing. */
const lineHeight = (size: number) => Math.round(size * (size >= 24 ? 1.25 : 1.45));

export function Txt({ weight = 'regular', size = 16, color = colors.text, style, ...rest }: TextProps & { weight?: Weight; size?: number; color?: string }) {
  return <Text {...rest} style={[{ fontFamily: font[weight], fontSize: size, lineHeight: lineHeight(size), color }, style]} />;
}

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------

type Variant = 'primary' | 'ghost' | 'red' | 'blue';

const VARIANT: Record<Variant, { box: ViewStyle; text: string }> = {
  primary: { box: { backgroundColor: '#ffc61a', borderBottomWidth: 4, borderBottomColor: '#b77d00' }, text: '#2a1700' },
  red: { box: { backgroundColor: '#e8262f', borderBottomWidth: 4, borderBottomColor: '#8e1016' }, text: '#fff' },
  ghost: { box: { backgroundColor: colors.ghost, borderWidth: 1, borderColor: colors.ghostBorder }, text: '#fff' },
  blue: { box: { backgroundColor: colors['uno-blue'] }, text: '#fff' },
};

export function Btn({
  label,
  variant = 'ghost',
  small = false,
  disabled = false,
  style,
  textStyle,
  children,
  ...rest
}: Omit<PressableProps, 'style' | 'children'> & {
  label?: string;
  variant?: Variant;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  children?: ReactNode;
}) {
  const v = VARIANT[variant];
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      {...rest}
      style={({ pressed }) => [
        styles.btn,
        small && styles.btnSmall,
        v.box,
        disabled && { opacity: 0.45 },
        pressed && !disabled && { transform: [{ scale: 0.96 }] },
        style,
      ]}
    >
      {children ?? (
        <Txt weight="black" size={small ? 14 : 16} color={v.text} style={textStyle} numberOfLines={1}>
          {label}
        </Txt>
      )}
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// Surfaces
// ---------------------------------------------------------------------------

export function Panel({ style, children, ...rest }: React.ComponentProps<typeof View>) {
  return (
    <View {...rest} style={[styles.panel, style]}>
      {children}
    </View>
  );
}

/** The web's evening-purple background, edge to edge, with content inside the safe area. */
export function Screen({ children, scroll = false, testID, padded = true }: { children: ReactNode; scroll?: boolean; testID?: string; padded?: boolean }) {
  const insets = useSafeAreaInsets();
  const pad = { paddingTop: insets.top + (padded ? 12 : 0), paddingBottom: insets.bottom + (padded ? 12 : 0), paddingLeft: insets.left + (padded ? 16 : 0), paddingRight: insets.right + (padded ? 16 : 0) };
  return (
    <View style={styles.fill} testID={testID}>
      <Backdrop />
      {scroll ? (
        <ScrollView contentContainerStyle={[pad, styles.scrollContent]} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.fill, pad]}>{children}</View>
      )}
    </View>
  );
}

export function Backdrop() {
  return (
    <Svg style={StyleSheet.absoluteFill} preserveAspectRatio="none" viewBox="0 0 100 100" pointerEvents="none">
      <Defs>
        <RadialGradient id="bg" cx="50" cy="0" rx="120" ry="80" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor="#3b2363" />
          <Stop offset="0.55" stopColor="#1a1230" />
          <Stop offset="1" stopColor="#120c22" />
        </RadialGradient>
      </Defs>
      <Rect x="0" y="0" width="100" height="100" fill="url(#bg)" />
    </Svg>
  );
}

/** A dialog over the screen (Android's back button closes it). */
export function Modal({ title, children, onClose, testID }: { title: string; children: ReactNode; onClose?: () => void; testID?: string }) {
  return (
    <RNModal transparent animationType="fade" visible onRequestClose={onClose ?? (() => {})} supportedOrientations={['portrait', 'landscape']}>
      <Pressable style={styles.backdrop} onPress={onClose} testID={testID}>
        <Pressable style={styles.dialog} onPress={() => {}}>
          <View style={styles.dialogHead}>
            <Txt weight="black" size={20} style={{ flexShrink: 1 }}>
              {title}
            </Txt>
            {onClose && <Btn small label="✕" onPress={onClose} accessibilityLabel="close" />}
          </View>
          <ScrollView style={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </Pressable>
      </Pressable>
    </RNModal>
  );
}

// ---------------------------------------------------------------------------
// App-wide messages
// ---------------------------------------------------------------------------

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="none" style={[styles.toasts, { top: insets.top + 8 }]}>
      {toasts.map((t) => (
        <View key={t.id} style={[styles.toast, { backgroundColor: t.kind === 'error' ? colors['uno-red'] : colors['night-700'] }]} testID="toast" dataSet={{ kind: t.kind }}>
          <Txt weight="bold" size={14} style={{ textAlign: 'center' }}>
            {t.text}
          </Txt>
        </View>
      ))}
    </View>
  );
}

export function ConnectionBanner() {
  const { t } = useTranslation();
  const connection = useApp((s) => s.connection);
  const insets = useSafeAreaInsets();
  if (connection !== 'offline' && connection !== 'connecting') return null;
  return (
    <View pointerEvents="none" style={[styles.connection, { paddingBottom: insets.bottom + 4 }]}>
      <Txt weight="bold" size={14} style={{ textAlign: 'center' }}>
        {connection === 'offline' ? t('common.offline') : t('common.connecting')}
      </Txt>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------

export function Toggle({ value, onChange, label, testID }: { value: boolean; onChange: (v: boolean) => void; label: string; testID?: string }) {
  return (
    <View style={styles.row} testID={testID} dataSet={{ checked: value }}>
      <Txt style={{ flexShrink: 1 }}>{label}</Txt>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.gold, false: 'rgba(255,255,255,0.25)' }} thumbColor="#fff" />
    </View>
  );
}

/** A row of choices, one picked (language, graphics, volume). */
export function Choice<T extends string | number>({ options, value, onChange, testID }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; testID?: string }) {
  return (
    <View style={styles.choice} testID={testID}>
      {options.map((o) => (
        <Btn key={String(o.value)} small variant={o.value === value ? 'primary' : 'ghost'} label={o.label} onPress={() => onChange(o.value)} style={{ paddingHorizontal: 12 }} dataSet={{ value: String(o.value), on: o.value === value }} />
      ))}
    </View>
  );
}

// ---------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------

/** A player's picture (D27, D33): photo, preset character or initials; with `team`, a ring in the team colour. */
export function Avatar({ name, team, size = 44, avatar, userId }: { name: string; team?: 0 | 1; size?: number; avatar?: string | null; userId?: string | null }) {
  const a = parseAvatar(avatar);
  const ring = team === undefined ? 'transparent' : team === 0 ? '#3aa7f0' : '#f0743a';
  const frame: ViewStyle = { width: size + 6, height: size + 6, borderRadius: (size + 6) / 2, borderWidth: 3, borderColor: ring, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' };
  let inner: ReactNode;
  if (a?.kind === 'preset') inner = <SvgXml xml={avatarSvg(a.preset)} width={size} height={size} />;
  else if (a?.kind === 'photo' && userId) inner = <Image source={{ uri: photoUrl(userId, a.version) }} style={{ width: size, height: size }} />;
  else
    inner = (
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', backgroundColor: team === 1 ? '#c8452a' : '#1e6fb8' }}>
        <Txt weight="black" size={size * 0.38}>
          {name.trim().slice(0, 2).toUpperCase()}
        </Txt>
      </View>
    );
  return (
    <View style={[frame, { backgroundColor: colors['night-900'] }]} dataSet={{ avatar: avatar ?? '' }}>
      {inner}
    </View>
  );
}

/** The card-back logo: a black card with the red oval and a gold «400» (D20). */
export function Logo({ size = 120 }: { size?: number }) {
  return (
    <View style={{ width: size * 0.64, height: size, borderRadius: size * 0.12, borderWidth: 6, borderColor: '#fff', backgroundColor: '#0d0d0d', alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-8deg' }], overflow: 'hidden' }}>
      <View style={{ position: 'absolute', width: size * 0.48, height: size * 0.86, borderRadius: size, backgroundColor: colors['uno-red'], transform: [{ rotate: '32deg' }] }} />
      <Txt weight="black" size={size * 0.3} color={colors.gold} style={{ fontStyle: 'italic', transform: [{ rotate: '-24deg' }], textShadowColor: '#141414', textShadowOffset: { width: 3, height: 3 }, textShadowRadius: 0 }}>
        400
      </Txt>
    </View>
  );
}

export const styles = StyleSheet.create({
  fill: { flex: 1 },
  scrollContent: { flexGrow: 1 },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 999, paddingVertical: 11, paddingHorizontal: 22 },
  btnSmall: { paddingVertical: 6, paddingHorizontal: 12 },
  panel: { backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.panelBorder, borderRadius: 20, padding: 16 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  dialog: { width: '100%', maxWidth: 448, maxHeight: '90%', backgroundColor: colors.dialog, borderRadius: 20, borderWidth: 1, borderColor: colors.panelBorder, padding: 20 },
  dialogHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 16 },
  toasts: { position: 'absolute', left: 16, right: 16, alignItems: 'center', gap: 8, zIndex: 60, elevation: 60 },
  toast: { borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8, maxWidth: 480 },
  connection: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(224,38,47,0.9)', paddingTop: 4, zIndex: 55, elevation: 55 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 8 },
  choice: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  input: {
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.3)',
    borderWidth: 1,
    borderColor: colors.ghostBorder,
    paddingVertical: 12,
    paddingHorizontal: 16,
    fontSize: 17,
    color: '#fff',
    fontFamily: font.regular,
  },
});
