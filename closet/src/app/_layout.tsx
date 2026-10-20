import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Tabs } from "expo-router/tabs";
import { SymbolView } from "expo-symbols";
import * as SplashScreen from "expo-splash-screen";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "../lib/supabase";
import { LoginScreen } from "../ui/Login";
import { loadProfile, useProfile } from "../lib/profile";
import { ProfileSetup } from "../ui/ProfileSetup";
import { SplashOverlay } from "../ui/SplashOverlay";
import { Button, Notice } from "../ui/components";
import { color } from "../ui/theme";

// 로그인·프로필 확인이 끝날 때까지 네이티브 스플래시 유지 → 이후 SplashOverlay가 이어받음
SplashScreen.preventAutoHideAsync().catch(() => {});

// 이 게스트 계정으로 "나중에 할게요"를 눌렀는지 (게스트 계정 id 저장)
const SKIPPED_FOR = "loginSkippedFor";

/** 세션이 없으면 익명 로그인 (세션은 AsyncStorage에 유지됨) */
async function ensureSession() {
  const { data: { session } } = await supabase.auth.getSession();
  if (session) return;
  const { error } = await supabase.auth.signInAnonymously();
  if (error) throw error;
}

type CurrentUser = { id: string; anonymous: boolean };

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const profile = useProfile(); // undefined = 확인 중/실패, null = 아직 없음 → 모습 고르기
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [skippedFor, setSkippedFor] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false); // 계정이 바뀌어 새 프로필을 불러오는 중

  const signIn = () =>
    ensureSession()
      .then(async () => {
        const { data: { session } } = await supabase.auth.getSession();
        if (session) setUser({ id: session.user.id, anonymous: session.user.is_anonymous === true });
        setSkippedFor(await AsyncStorage.getItem(SKIPPED_FOR).catch(() => null));
        // 프로필을 못 불러와도 앱은 막지 않음 (모습 고르기만 건너뜀)
        await loadProfile().catch(() => null);
      })
      .then(() => setReady(true))
      .catch((e: any) => setError(e.message ?? String(e)));

  useEffect(() => { signIn(); }, []);

  // 계정이 바뀌면(로그인·다른 계정 전환·로그아웃·탈퇴) 프로필을 다시 불러오고 화면을 새로 그림
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) return; // 로그아웃 직후 → 곧 새 게스트 계정으로 SIGNED_IN
      const next = { id: session.user.id, anonymous: session.user.is_anonymous === true };
      setUser((prev) => {
        if (prev && prev.id !== next.id) {
          setSwitching(true);
          loadProfile().catch(() => null).finally(() => setSwitching(false));
        }
        return next;
      });
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // 로그인 화면 규칙: 게스트 + 아직 모습을 안 골랐음 + 이 게스트로 "나중에"를 누른 적 없음
  // → 처음 실행·로그아웃·회원 탈퇴 모두 로그인 화면이 먼저, 로그인 후 모습 고르기
  const showLogin = !!user?.anonymous && profile === null && skippedFor !== user.id;

  const finishLogin = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user.is_anonymous) {
      // "나중에 할게요" → 이 게스트로는 다시 묻지 않음
      setSkippedFor(session.user.id);
      AsyncStorage.setItem(SKIPPED_FOR, session.user.id).catch(() => {});
    }
    // 로그인했으면 onAuthStateChange가 user를 바꿔서 자동으로 다음 화면으로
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

    if (switching) return <View style={s.center} />; // 이전 계정 화면이 잠깐 보이지 않게
    if (showLogin) return <LoginScreen onDone={finishLogin} />;
    // 모습 고르기는 로그인한 뒤에만 (게스트로 "나중에 할게요"를 누르면 바로 앱으로)
    if (profile === null && !user?.anonymous) return <ProfileSetup onDone={() => {}} />;

    return (
      <Tabs
        key={user?.id ?? "anon"} // 계정이 바뀌면 탭 화면 상태(오늘의 추천·옷장)를 새로 시작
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
