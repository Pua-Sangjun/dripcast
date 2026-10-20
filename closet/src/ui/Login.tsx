import { useEffect, useState } from "react";
import { AccessibilityInfo, Alert, Animated, Easing, Image, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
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

/** 처음 실행·로그아웃 후 로그인 화면 (건너뛸 수 있음) */
export function LoginScreen({ onDone }: { onDone: () => void }) {
  const { top, bottom } = useSafeAreaInsets();
  return (
    <View style={[s.screen, { paddingTop: top + space.md, paddingBottom: bottom + space.md }]}>
      {/* 로고는 봉 가운데 옷걸이로 보여주니 위쪽은 이름만 */}
      <Text style={s.brandName}>dripcast</Text>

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

// 봉에 걸린 빈 옷걸이 3개 — 가운데는 구름 옷걸이 로고
// hook = 고리 곡선의 한가운데(위에서부터 비율): 봉이 이 높이를 지나가야 고리가 봉을 감싼 것처럼 보임
const HANGERS = [
  { kind: "plain", size: 64, hook: 0.27 },
  { kind: "logo", size: 104, hook: 0.24 },
  { kind: "plain", size: 64, hook: 0.27 },
] as const;
const ROD_Y = 34; // 봉의 가운데 높이 (봉 묶음 기준)

/** 빈 옷걸이 봉: 옷걸이들이 서로 다른 박자로 살랑살랑 (동작 줄이기 설정이면 정지) */
function Rack() {
  const [still, setStill] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setStill).catch(() => {});
  }, []);
  return (
    <View style={s.rack}>
      <View style={s.rackInner}>
        <View style={s.rod} />
        <View style={s.hangers}>
          {HANGERS.map((h, n) => <SwayingHanger key={n} {...h} index={n} still={still} />)}
        </View>
      </View>
    </View>
  );
}

function SwayingHanger({ kind, size, hook, index, still }: { kind: "plain" | "logo"; size: number; hook: number; index: number; still: boolean }) {
  const [sway] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (still) return;
    const half = 1600 + index * 250; // 박자를 조금씩 다르게
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(sway, { toValue: 1, duration: half, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(sway, { toValue: -1, duration: half * 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(sway, { toValue: 0, duration: half, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    const t = setTimeout(() => loop.start(), index * 300);
    return () => {
      clearTimeout(t);
      loop.stop();
    };
  }, [sway, index, still]);

  const amp = kind === "logo" ? 4 : 6;
  const rotate = sway.interpolate({ inputRange: [-1, 1], outputRange: [`-${amp}deg`, `${amp}deg`] });
  const grip = size * hook; // 봉이 지나가는 지점
  return (
    <Animated.View
      style={{
        width: size,
        height: size,
        marginTop: ROD_Y - grip, // 봉(가운데 ROD_Y)이 고리 안쪽을 지나가게
        transformOrigin: `50% ${hook * 100}%`, // 봉에 걸린 지점을 축으로 흔들림
        transform: [{ rotate }],
      }}
    >
      {kind === "logo"
        ? <Image source={MARK} style={{ width: size, height: size }} />
        : <SymbolView name="hanger" tintColor={color.grey400} size={size} style={{ width: size, height: size }} />}
    </Animated.View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg, paddingHorizontal: space.xl },
  brandName: { fontSize: 18, fontWeight: "700", letterSpacing: -0.5, color: color.text },

  rack: { flex: 1, justifyContent: "center", marginHorizontal: -space.xl },
  rackInner: { height: 160 },
  rod: { position: "absolute", left: 0, right: 0, top: ROD_Y - 2, height: 4, borderRadius: 2, backgroundColor: color.grey200 },
  hangers: { flexDirection: "row", justifyContent: "center", alignItems: "flex-start", gap: space.xxl },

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
