/** The web's small animations: `pop` (grow in) and `turn-pulse`. Both stop with "fewer animations". */
import { useApp } from '@l400/client/net';
import { type ComponentProps, useEffect, useRef } from 'react';
import { Animated, Easing, Platform } from 'react-native';

const native = Platform.OS !== 'web';

export function Pop({ style, ...rest }: ComponentProps<typeof Animated.View>) {
  const reduced = useApp((s) => s.settings.reducedMotion);
  const v = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (!reduced) Animated.spring(v, { toValue: 1, useNativeDriver: native, speed: 20, bounciness: 8 }).start();
  }, [v, reduced]);
  const scale = v.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] });
  return <Animated.View {...rest} style={[style, { opacity: v, transform: [{ scale }] }]} />;
}

export function Pulse({ active, style, ...rest }: ComponentProps<typeof Animated.View> & { active: boolean }) {
  const reduced = useApp((s) => s.settings.reducedMotion);
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active || reduced) {
      v.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 600, easing: Easing.inOut(Easing.quad), useNativeDriver: native }),
        Animated.timing(v, { toValue: 0, duration: 600, easing: Easing.inOut(Easing.quad), useNativeDriver: native }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, reduced, v]);
  const scale = v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.07] });
  return <Animated.View {...rest} style={[style, { transform: [{ scale }] }]} />;
}
