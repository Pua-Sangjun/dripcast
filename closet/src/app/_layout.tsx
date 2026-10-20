import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Tabs } from "expo-router/tabs";
import { SymbolView } from "expo-symbols";
import * as SplashScreen from "expo-splash-screen";
import { supabase } from "../lib/supabase";
import { loadProfile, useProfile } from "../lib/profile";
import { ProfileSetup } from "../ui/ProfileSetup";
import { SplashOverlay } from "../ui/SplashOverlay";
import { Button, Notice } from "../ui/components";
import { color } from "../ui/theme";

// 로그인·프로필 확인이 끝날 때까지 네이티브 스플래시 유지 → 이후 SplashOverlay가 이어받음
SplashScreen.preventAutoHideAsync().catch(() => {});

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

  const signIn = () =>
    ensureSession()
      // 프로필을 못 불러와도 앱은 막지 않음 (처음 시작 화면만 건너뜀)
      .then(() => loadProfile().catch(() => null))
      .then(() => setReady(true))
      .catch((e: any) => setError(e.message ?? String(e)));

  useEffect(() => { signIn(); }, []);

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

    if (profile === null) return <ProfileSetup onDone={() => {}} />;

    return (
      <Tabs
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
      </Tabs>
    );
  }
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: color.bg },
  action: { flexDirection: "row", marginTop: 16, alignSelf: "stretch" },
});
