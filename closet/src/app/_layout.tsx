import { useCallback, useEffect, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { Tabs } from "expo-router/tabs";
import { SymbolView } from "expo-symbols";
import * as SplashScreen from "expo-splash-screen";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { LoginScreen } from "../ui/Login";
import { loadProfile, useProfile } from "../lib/profile";
import { syncAlarmPermission } from "../lib/morningAlarm";
import { ProfileSetup } from "../ui/ProfileSetup";
import { SplashOverlay } from "../ui/SplashOverlay";
import { FeedbackHost } from "../ui/FeedbackHost";
import { color } from "../ui/theme";

// 로그인·프로필 확인이 끝날 때까지 네이티브 스플래시 유지 → 이후 SplashOverlay가 이어받음
SplashScreen.preventAutoHideAsync().catch(() => {});

// 앱을 보고 있을 때 울린 알림도 배너로 보여줌 (기본값은 앱이 앞에 있으면 안 보임)
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  const profile = useProfile(); // undefined = 확인 중/실패, null = 아직 없음 → 모습 고르기
  const [userId, setUserId] = useState<string | null>(null); // 로그인한 사용자 (익명 세션은 로그인 안 한 것으로 봄)
  const [switching, setSwitching] = useState(false); // 계정이 바뀌어 새 프로필을 불러오는 중

  // 로그인 필수: 소셜 계정으로 로그인한 세션만 인정
  const signedInId = (s: Session | null) => (s && !s.user.is_anonymous ? s.user.id : null);

  useEffect(() => {
    supabase.auth.getSession()
      .then(async ({ data: { session } }) => {
        const id = signedInId(session);
        setUserId(id);
        // 프로필을 못 불러와도 앱은 막지 않음 (모습 고르기만 건너뜀)
        if (id) await loadProfile().catch(() => null);
      })
      .finally(() => setReady(true));
  }, []);

  // 로그인·로그아웃·탈퇴 → 프로필을 다시 불러오고 화면을 새로 그림
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const next = signedInId(session);
      setUserId((prev) => {
        if (next && prev !== next) {
          setSwitching(true);
          loadProfile().catch(() => null).finally(() => setSwitching(false));
        }
        return next;
      });
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // 앱이 앞으로 올 때마다(설정 앱에서 돌아올 때 포함) 알림 권한을 서버의 아침 알림과 맞춤
  useEffect(() => {
    if (!userId) return;
    syncAlarmPermission().catch(() => {});
    const sub = AppState.addEventListener("change", (s) => s === "active" && syncAlarmPermission().catch(() => {}));
    return () => sub.remove();
  }, [userId]);

  // 아침 알림을 누르면 오늘의 추천으로 (앱을 새로 켜면 원래 첫 화면이 오늘의 추천이라, 다른 탭에 있던 경우만 해당)
  useEffect(() => {
    if (!userId) return;
    const sub = Notifications.addNotificationResponseReceivedListener(() => router.navigate("/today"));
    return () => sub.remove();
  }, [userId]);

  const [showSplash, setShowSplash] = useState(true);
  const hideSplash = useCallback(() => setShowSplash(false), []);

  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      {renderContent()}
      <FeedbackHost />
      {showSplash && <SplashOverlay ready={ready} onDone={hideSplash} />}
    </View>
  );

  function renderContent() {
    // 로그인 → (처음이면) 모습 고르기 → 앱
    if (!ready || switching) return <View style={s.center} />;
    if (!userId) return <LoginScreen />;
    if (profile === null) return <ProfileSetup onDone={() => {}} />;

    return (
      <Tabs
        key={userId} // 계정이 바뀌면 탭 화면 상태(오늘의 추천·옷장)를 새로 시작
        screenOptions={{
          headerShown: false, // 화면마다 큰 타이틀을 직접 그림
          tabBarActiveTintColor: color.text,
          tabBarInactiveTintColor: color.grey500,
          tabBarStyle: { borderTopColor: color.grey100, backgroundColor: color.bg },
          tabBarLabelStyle: { fontSize: 11, fontWeight: "600" },
        }}
      >
        <Tabs.Screen name="index" options={{ href: null }} />
        <Tabs.Screen name="settings" options={{ href: null }} />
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
          name="history"
          options={{
            title: "기록",
            tabBarIcon: ({ color, size }) => <SymbolView name="calendar" tintColor={color} size={size} />,
          }}
        />
        <Tabs.Screen
          name="my"
          options={{
            title: "마이페이지",
            tabBarIcon: ({ color, size }) => <SymbolView name="person" tintColor={color} size={size} />,
          }}
        />
      </Tabs>
    );
  }
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: color.bg },
});
