import { useEffect, useState } from "react";
import { AccessibilityInfo, Alert, Animated, Easing, Image, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image as ExpoImage } from "expo-image";
import { SymbolView } from "expo-symbols";
import { APPLE_LOGIN_ENABLED, signInWith, switchToExisting, type Provider } from "../lib/auth";
import { messageOf } from "../lib/errors";
import { color, font, radius, space } from "./theme";

const MARK = require("../../assets/images/splash-icon.png");

const NAMES: Record<Provider, string> = { kakao: "카카오", google: "Google", apple: "Apple" };

/**
 * 소셜 로그인 버튼 묶음. 성공하면 onSignedIn
 * 이미 다른 계정에 연결된 소셜 계정이면 확인 후 그 계정으로 전환
 */
export function SocialButtons({ onSignedIn }: { onSignedIn: () => void }) {
  const [busy, setBusy] = useState<Provider | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (provider: Provider) => {
    setBusy(provider);
    setError(null);
    try {
      const r = await signInWith(provider);
      if (r.status === "linked" || r.status === "signed_in") return onSignedIn();
      if (r.status === "already_exists" && provider !== "apple") {
        Alert.alert(
          "이미 가입된 계정이에요",
          `그 ${NAMES[provider]} 계정으로 로그인할까요?\n지금 옷장에 있는 옷은 옮겨지지 않아요.`,
          [
            { text: "취소", style: "cancel" },
            {
              text: "로그인",
              onPress: () =>
                switchToExisting(provider)
                  .then((s) => s.status === "signed_in" && onSignedIn())
                  .catch((e) => setError(messageOf(e))),
            },
          ],
        );
      }
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={{ gap: space.sm }}>
      <LoginButton provider="kakao" busy={busy} onPress={run} />
      <LoginButton provider="google" busy={busy} onPress={run} />
      {APPLE_LOGIN_ENABLED && <LoginButton provider="apple" busy={busy} onPress={run} />}
      {!!error && <Text style={[font.caption, { color: color.danger, textAlign: "center" }]}>{error}</Text>}
    </View>
  );
}

// 각 회사 공식 로고 (브랜드 가이드 모양, 버튼 배경색과 같은 바탕)
const LOGO = {
  kakao: require("../../assets/onboarding/kakao.png"),
  google: require("../../assets/onboarding/google.png"),
} as const;

// 각 회사 가이드 색 (카카오 #FEE500, Google 흰색+테두리, Apple 검정)
const STYLE: Record<Provider, { bg: string; fg: string; border?: string }> = {
  kakao: { bg: "#FEE500", fg: "rgba(0,0,0,0.85)" },
  google: { bg: "#FFFFFF", fg: color.text, border: color.grey200 },
  apple: { bg: "#000000", fg: "#FFFFFF" },
};

function LoginButton({ provider, busy, onPress }: { provider: Provider; busy: Provider | null; onPress: (p: Provider) => void }) {
  const st = STYLE[provider];
  const dimmed = busy !== null && busy !== provider;
  return (
    <Pressable
      onPress={() => onPress(provider)}
      disabled={busy !== null}
      style={({ pressed }) => [
        s.btn,
        { backgroundColor: st.bg, borderColor: st.border ?? st.bg, opacity: dimmed ? 0.4 : pressed ? 0.85 : 1 },
      ]}
    >
      <View style={s.icon}>
        {provider === "apple"
          ? <SymbolView name="apple.logo" tintColor={st.fg} size={18} />
          : <Image source={LOGO[provider]} style={s.logo} />}
      </View>
      <Text style={[font.label, { color: st.fg }]}>{NAMES[provider]}로 시작하기</Text>
    </Pressable>
  );
}

// 봉에 걸린 내 옷 (데모: 배경을 지운 실제 옷 사진)
const DEMO = [
  require("../../assets/onboarding/jacket.png"),
  require("../../assets/onboarding/sweatshirt.png"),
  require("../../assets/onboarding/jeans.png"),
];

/** 처음 실행·로그아웃 후 로그인 화면 (건너뛸 수 있음) */
export function LoginScreen({ onDone }: { onDone: () => void }) {
  const { top, bottom } = useSafeAreaInsets();
  return (
    <View style={[s.screen, { paddingTop: top + space.md, paddingBottom: bottom + space.md }]}>
      <View style={s.brand}>
        <Image source={MARK} style={s.brandMark} />
        <Text style={s.brandName}>dripcast</Text>
      </View>

      <Rack />

      <View style={s.copy}>
        <Text style={s.title}>오늘 뭐 입지?</Text>
        <Text style={s.subtitle}>{"날씨와 일정을 보고\n내 옷장에서 골라드려요"}</Text>
      </View>

      <View style={s.actions}>
        <SocialButtons onSignedIn={onDone} />
        <Pressable onPress={onDone} hitSlop={12} style={s.later}>
          <Text style={[font.label, { color: color.grey500 }]}>나중에 할게요</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** 옷걸이 봉: 옷이 하나씩 미끄러져 들어와 걸리고 살랑 흔들림 (처음 한 번, 동작 줄이기 설정이면 정지) */
function Rack() {
  const [still, setStill] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setStill).catch(() => {});
  }, []);
  return (
    <View style={s.rack}>
      <View style={s.rod} />
      <View style={s.hangers}>
        {DEMO.map((src, n) => <HangingDemo key={n} source={src} index={n} still={still} />)}
      </View>
    </View>
  );
}

function HangingDemo({ source, index, still }: { source: number; index: number; still: boolean }) {
  const [slide] = useState(() => new Animated.Value(still ? 0 : 1));
  const [swing] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (still) {
      slide.setValue(0);
      return;
    }
    Animated.sequence([
      Animated.delay(150 + index * 140),
      Animated.timing(slide, { toValue: 0, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
    // 멈추는 순간의 반동으로 흔들림
    Animated.sequence([
      Animated.delay(150 + index * 140 + 380),
      Animated.timing(swing, { toValue: 1, duration: 120, useNativeDriver: true }),
      Animated.spring(swing, { toValue: 0, useNativeDriver: true, stiffness: 120, damping: 4 }),
    ]).start();
  }, [slide, swing, index, still]);

  const translateX = slide.interpolate({ inputRange: [0, 1], outputRange: [0, 420] });
  const rotate = swing.interpolate({ inputRange: [-1, 1], outputRange: ["8deg", "-8deg"] });
  return (
    <Animated.View style={[s.hanging, { transform: [{ translateX }, { rotate }] }]}>
      <SymbolView name="hanger" tintColor={color.grey400} size={34} style={s.hangerIcon} />
      {/* 칸 위쪽에 붙여서 옷걸이에 걸린 것처럼 (가로로 넓은 사진도 위가 비지 않게) */}
      <ExpoImage source={source} style={s.garment} contentFit="contain" contentPosition="top" />
    </Animated.View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg, paddingHorizontal: space.xl },
  brand: { flexDirection: "row", alignItems: "center", gap: space.sm },
  brandMark: { width: 28, height: 28 },
  brandName: { fontSize: 18, fontWeight: "700", letterSpacing: -0.5, color: color.text },

  rack: { flex: 1, justifyContent: "center", marginHorizontal: -space.xl, overflow: "hidden" },
  // 봉 높이 = 걸린 옷 묶음의 위쪽 끝(가운데 기준 -89) + 옷걸이 고리 위치(+5) → 고리가 봉에 걸리게
  rod: { position: "absolute", left: 0, right: 0, top: "50%", marginTop: -86, height: 4, borderRadius: 2, backgroundColor: color.grey200 },
  hangers: { flexDirection: "row", justifyContent: "center", gap: space.sm },
  hanging: { alignItems: "center", transformOrigin: "50% 0%" },
  hangerIcon: { width: 34, height: 34, marginBottom: -10 },
  garment: { width: 112, height: 152 },

  copy: { gap: space.sm, marginBottom: space.xxl },
  title: { fontSize: 30, fontWeight: "800", letterSpacing: -1, color: color.text },
  subtitle: { fontSize: 17, lineHeight: 25, letterSpacing: -0.3, color: color.grey600 },

  actions: { gap: space.md },
  btn: {
    height: 54, borderRadius: radius.md, borderWidth: 1,
    flexDirection: "row", alignItems: "center", justifyContent: "center",
  },
  icon: { position: "absolute", left: space.lg, width: 24, height: 24, alignItems: "center", justifyContent: "center" },
  logo: { width: 22, height: 22 },
  later: { alignSelf: "center", paddingVertical: space.sm },
});
