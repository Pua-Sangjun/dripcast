import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Image, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView } from "expo-symbols";
import { APPLE_LOGIN_ENABLED, signInWith, type Provider } from "../lib/auth";
import { messageOf } from "../lib/errors";
import { openPrivacy, openTerms } from "../lib/policies";
import { haptic } from "../lib/haptics";
import { color, font, radius, space } from "./theme";

const MARK = require("../../assets/images/splash-icon.png");

const NAMES: Record<Provider, string> = { kakao: "카카오", google: "Google", apple: "Apple" };

export function SocialButtons() {
  const [busy, setBusy] = useState<Provider | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (provider: Provider) => {
    setBusy(provider);
    setError(null);
    try {
      await signInWith(provider);
    } catch (e) {
      setError(messageOf(e));
      haptic("error");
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

const LOGO = {
  kakao: require("../../assets/onboarding/kakao.png"),
  google: require("../../assets/onboarding/google.png"),
} as const;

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

export function LoginScreen() {
  const { top, bottom } = useSafeAreaInsets();
  return (
    <View style={[s.screen, { paddingTop: top + space.md, paddingBottom: bottom + space.md }]}>
      <Text style={s.brandName}>dripcast</Text>

      <Rack />

      <View style={s.copy}>
        <Text style={s.title}>오늘 뭐 입지?</Text>
        <Text style={s.subtitle}>{"날씨와 일정을 보고\n내 옷장에서 골라드려요"}</Text>
      </View>

      <View style={s.actions}>
        <SocialButtons />
        <Text style={s.legal}>
          시작하면 <Text style={s.legalLink} onPress={openTerms} accessibilityRole="link">이용약관</Text>과{" "}
          <Text style={s.legalLink} onPress={openPrivacy} accessibilityRole="link">개인정보처리방침</Text>에 동의하게 돼요
        </Text>
      </View>
    </View>
  );
}

// hook = 고리 곡선의 한가운데(위에서부터 비율): 봉이 이 높이를 지나가야 고리가 봉을 감싼 것처럼 보임
const HANGERS = [
  { kind: "plain", size: 64, hook: 0.27 },
  { kind: "logo", size: 104, hook: 0.24 },
  { kind: "plain", size: 64, hook: 0.27 },
] as const;
const ROD_Y = 34;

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
    const half = 1600 + index * 250;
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
  const grip = size * hook;
  return (
    <Animated.View
      style={{
        width: size,
        height: size,
        marginTop: ROD_Y - grip,
        transformOrigin: `50% ${hook * 100}%`,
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
  legal: { ...font.caption, color: color.grey500, textAlign: "center" },
  legalLink: { textDecorationLine: "underline" },
  btn: {
    height: 54, borderRadius: radius.md, borderWidth: 1,
    flexDirection: "row", alignItems: "center", justifyContent: "center",
  },
  icon: { position: "absolute", left: space.lg, width: 24, height: 24, alignItems: "center", justifyContent: "center" },
  logo: { width: 22, height: 22 },
});
