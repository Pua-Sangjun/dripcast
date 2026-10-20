import { useEffect, useState } from "react";
import { Animated, Easing, StyleSheet } from "react-native";
import * as SplashScreen from "expo-splash-screen";
import { color } from "./theme";

// app.json의 expo-splash-screen과 같은 이미지·크기·배경 → 네이티브 스플래시에서 이음새 없이 이어짐
export const SPLASH_SIZE = 160;
const MARK = require("../../assets/images/splash-icon.png");

/**
 * 네이티브 스플래시가 사라지는 순간 같은 자리에서 이어받아
 * 구름 옷걸이가 살랑 흔들린 뒤 부드럽게 사라짐
 */
export function SplashOverlay({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const [swing] = useState(() => new Animated.Value(0));
  const [fade] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (!ready) return;
    SplashScreen.hide(); // 아래 오버레이가 같은 모습이라 바뀌는 게 보이지 않음
    swing.setValue(1);
    Animated.sequence([
      Animated.spring(swing, { toValue: 0, useNativeDriver: true, stiffness: 140, damping: 5 }),
      Animated.timing(fade, { toValue: 0, duration: 260, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]).start(() => onDone());
  }, [ready, swing, fade, onDone]);

  const rotate = swing.interpolate({ inputRange: [-1, 1], outputRange: ["-10deg", "10deg"] });
  const scale = fade.interpolate({ inputRange: [0, 1], outputRange: [1.08, 1] });

  return (
    <Animated.View style={[StyleSheet.absoluteFill, s.screen, { opacity: fade }]} pointerEvents="none">
      <Animated.Image
        source={MARK}
        // 옷걸이 고리(위쪽 가운데)를 축으로 흔들림
        style={{ width: SPLASH_SIZE, height: SPLASH_SIZE, transformOrigin: "50% 15%", transform: [{ rotate }, { scale }] }}
        resizeMode="contain"
      />
    </Animated.View>
  );
}

const s = StyleSheet.create({
  screen: { backgroundColor: color.bg, alignItems: "center", justifyContent: "center" },
});
