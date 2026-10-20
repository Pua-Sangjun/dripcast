import { useEffect, useState } from "react";
import { Alert, Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView } from "expo-symbols";
import { APPLE_LOGIN_ENABLED, isAnonymous, linkedProviders, signInWith, signOut, switchToExisting, type Provider } from "../lib/auth";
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
        {provider === "kakao" && <SymbolView name="message.fill" tintColor={st.fg} size={18} />}
        {provider === "google" && <Text style={s.googleG}>G</Text>}
        {provider === "apple" && <SymbolView name="apple.logo" tintColor={st.fg} size={18} />}
      </View>
      <Text style={[font.label, { color: st.fg }]}>{NAMES[provider]}로 시작하기</Text>
    </Pressable>
  );
}

/** 처음 실행 시 로그인 화면 (건너뛸 수 있음) */
export function LoginScreen({ onDone }: { onDone: () => void }) {
  const { top, bottom } = useSafeAreaInsets();
  const [swing] = useState(() => new Animated.Value(1));
  useEffect(() => {
    Animated.spring(swing, { toValue: 0, useNativeDriver: true, stiffness: 120, damping: 5 }).start();
  }, [swing]);
  const rotate = swing.interpolate({ inputRange: [-1, 1], outputRange: ["-10deg", "10deg"] });

  return (
    <View style={[s.screen, { paddingTop: top, paddingBottom: bottom + space.lg }]}>
      <View style={s.hero}>
        <Animated.Image source={MARK} style={[s.mark, { transform: [{ rotate }] }]} resizeMode="contain" />
        <Text style={[font.title, { textAlign: "center" }]}>dripcast</Text>
        <Text style={[font.body, { color: color.grey600, textAlign: "center" }]}>
          {"내 옷장에서 오늘 입을 옷을\n골라드릴게요"}
        </Text>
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

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg, paddingHorizontal: space.xl },
  hero: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.md },
  mark: { width: 120, height: 120, transformOrigin: "50% 15%", marginBottom: space.sm },
  actions: { gap: space.lg },
  btn: {
    height: 54, borderRadius: radius.md, borderWidth: 1,
    flexDirection: "row", alignItems: "center", justifyContent: "center",
  },
  icon: { position: "absolute", left: space.lg, width: 24, alignItems: "center" },
  googleG: { fontSize: 18, fontWeight: "800", color: "#4285F4" },
  later: { alignSelf: "center", paddingVertical: space.sm },
  panel: { flex: 1, backgroundColor: color.bg, padding: space.xl, gap: space.xl },
  panelHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  logout: { alignSelf: "flex-start", paddingVertical: space.sm },
});

/** 계정 시트 내용: 익명이면 로그인 버튼, 로그인돼 있으면 연결된 계정 + 로그아웃 */
export function AccountPanel({ onClose }: { onClose: () => void }) {
  const [state, setState] = useState<{ anonymous: boolean; providers: Provider[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = () =>
    Promise.all([isAnonymous(), linkedProviders()]).then(([anonymous, providers]) => setState({ anonymous, providers }));
  useEffect(() => {
    refresh();
  }, []);

  const logout = () =>
    Alert.alert("로그아웃할까요?", "다시 로그인하면 옷장이 그대로 돌아와요.", [
      { text: "취소", style: "cancel" },
      {
        text: "로그아웃",
        style: "destructive",
        onPress: () => signOut().then(onClose).catch((e) => setError(messageOf(e))),
      },
    ]);

  return (
    <View style={s.panel}>
      <View style={s.panelHeader}>
        <Text style={font.heading}>계정</Text>
        <Pressable onPress={onClose} hitSlop={12}><Text style={[font.label, { color: color.grey500 }]}>닫기</Text></Pressable>
      </View>

      {state === null ? null : state.anonymous ? (
        <>
          <Text style={[font.body, { color: color.grey600 }]}>
            {"로그인하면 옷장을 안전하게 보관하고\n다른 기기에서도 볼 수 있어요. 지금 옷장은 그대로 이어져요."}
          </Text>
          <SocialButtons onSignedIn={onClose} />
        </>
      ) : (
        <>
          <Text style={font.body}>
            {state.providers.map((p) => NAMES[p]).join(", ") || "소셜"} 계정으로 로그인했어요
          </Text>
          <Pressable onPress={logout} style={s.logout}>
            <Text style={[font.label, { color: color.danger }]}>로그아웃</Text>
          </Pressable>
        </>
      )}
      {!!error && <Text style={[font.caption, { color: color.danger }]}>{error}</Text>}
    </View>
  );
}
