import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Tabs } from "expo-router/tabs";
import { SymbolView } from "expo-symbols";
import * as SplashScreen from "expo-splash-screen";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "../lib/supabase";
import { isAnonymous } from "../lib/auth";
import { LoginScreen } from "../ui/Login";
import { loadProfile, useProfile } from "../lib/profile";
import { ProfileSetup } from "../ui/ProfileSetup";
import { SplashOverlay } from "../ui/SplashOverlay";
import { Button, Notice } from "../ui/components";
import { color } from "../ui/theme";

// 로그인·프로필 확인이 끝날 때까지 네이티브 스플래시 유지 → 이후 SplashOverlay가 이어받음
SplashScreen.preventAutoHideAsync().catch(() => {});

const LOGIN_SKIPPED = "loginSkipped";

/** 처음 실행 때 로그인 화면을 보여줄지: 아직 익명이고, "나중에 할게요"를 누른 적 없으면 */
async function shouldAskLogin() {
  if (!(await isAnonymous())) return false;
  return (await AsyncStorage.getItem(LOGIN_SKIPPED).catch(() => null)) !== "1";
}

/** 세션이 없으면 익명 로그인 (세션은 AsyncStorage에 유지됨) */
async function ensureSession() {
  const { data: { session } } = await supabase.auth.getSession();
  if (session) return;
  const { error } = await supabase.auth.signInAnonymously();
  if (error) throw error;
}

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const profile = useProfile(); // undefined = 확인 중/실패, null = 아직 없음 → 처음 시작 화면
  const [askLogin, setAskLogin] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);

  const signIn = () =>
    ensureSession()
      .then(async () => {
        setAskLogin(await shouldAskLogin());
        // 프로필을 못 불러와도 앱은 막지 않음 (처음 시작 화면만 건너뜀)
        await loadProfile().catch(() => null);
      })
      .then(() => setReady(true))
      .catch((e: any) => setError(e.message ?? String(e)));

  useEffect(() => { signIn(); }, []);

  // 계정이 바뀌면(로그인·다른 계정 전환·로그아웃) 프로필을 다시 불러오고 화면을 새로 그림
  useEffect(() => {
    // 로그아웃·회원 탈퇴 → 새 게스트 계정이 준비되면 로그인 화면으로
    // (게스트 계정 전에 띄우면 그 사이 로그인 버튼이 연결할 계정이 없어 실패)
    let signedOut = false;
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      const id = session?.user.id ?? null;
      setUserId((prev) => {
        if (prev && id && prev !== id) loadProfile().catch(() => null);
        return id;
      });
      if (event === "SIGNED_OUT") signedOut = true;
      if (event === "SIGNED_IN" && signedOut && session?.user.is_anonymous) {
        signedOut = false;
        setAskLogin(true);
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const finishLogin = () => {
    AsyncStorage.setItem(LOGIN_SKIPPED, "1").catch(() => {});
    setAskLogin(false);
  };

  const retry = () => {
    setError(null);
    signIn();
  };

  const [showSplash, setShowSplash] = useState(true);
  const hideSplash = useCallback(() => setShowSplash(false), []);

  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      {renderContent()}
      {showSplash && <SplashOverlay ready={ready || !!error} onDone={hideSplash} />}
    </View>
  );

  function renderContent() {
    if (!ready) {
      return (
        <View style={s.center}>
          {error ? (
            <Notice title="연결하지 못했어요" description="인터넷 연결을 확인하고 다시 시도해주세요">
              <View style={s.action}>
                <Button label="다시 시도" variant="secondary" onPress={retry} />
              </View>
            </Notice>
          ) : null}
        </View>
      );
    }

    if (askLogin) return <LoginScreen onDone={finishLogin} />;
    if (profile === null) return <ProfileSetup onDone={() => {}} />;

    return (
      <Tabs
        key={userId ?? "anon"} // 계정이 바뀌면 탭 화면 상태(오늘의 추천·옷장)를 새로 시작
        screenOptions={{
          headerShown: false, // 화면마다 큰 타이틀을 직접 그림
          tabBarActiveTintColor: color.text,
          tabBarInactiveTintColor: color.grey400,
          tabBarStyle: { borderTopColor: color.grey100, backgroundColor: color.bg },
          tabBarLabelStyle: { fontSize: 11, fontWeight: "600" },
        }}
      >
        <Tabs.Screen name="index" options={{ href: null }} />
        <Tabs.Screen
          name="today"
          options={{
            title: "오늘의 추천",
            tabBarIcon: ({ color, size }) => <SymbolView name="tshirt" tintColor={color} size={size} />,
          }}
        />
        <Tabs.Screen
          name="closet"
          options={{
            title: "옷장",
            tabBarIcon: ({ color, size }) => <SymbolView name="cabinet" tintColor={color} size={size} />,
          }}
        />
        <Tabs.Screen
          name="my"
          options={{
            title: "마이",
            tabBarIcon: ({ color, size }) => <SymbolView name="person" tintColor={color} size={size} />,
          }}
        />
      </Tabs>
    );
  }
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: color.bg },
  action: { flexDirection: "row", marginTop: 16, alignSelf: "stretch" },
});
