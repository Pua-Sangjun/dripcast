import { useCallback, useEffect, useState } from "react";
import { AppState, LogBox, StyleSheet, View } from "react-native";
import * as SplashScreen from "expo-splash-screen";
import * as Notifications from "expo-notifications";
import { Stack, router } from "expo-router";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { LoginScreen } from "../ui/Login";
import { loadProfile } from "../lib/profile";
import { syncAlarmPermission } from "../lib/morningAlarm";
import { startTourIfNew } from "../lib/onboarding";
import { TourDim } from "../ui/Onboarding";
import { SplashOverlay } from "../ui/SplashOverlay";
import { FeedbackHost } from "../ui/FeedbackHost";
import { color } from "../ui/theme";

SplashScreen.preventAutoHideAsync().catch(() => {});

// 배경 지운 옷의 그림자는 투명 View에 걸어야 옷 모양을 따라가서 이 권고를 피할 수 없음
LogBox.ignoreLogs(["cannot calculate shadow efficiently"]);

// 앱을 보고 있을 때 울린 알림도 배너로 보여줌 (기본값은 앱이 앞에 있으면 안 보임)
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);

  const signedInId = (s: Session | null) => (s && !s.user.is_anonymous ? s.user.id : null);

  useEffect(() => {
    supabase.auth.getSession()
      .then(async ({ data: { session } }) => {
        const id = signedInId(session);
        setUserId(id);
        if (id) await loadProfile().catch(() => null);
      })
      .finally(() => setReady(true));
  }, []);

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

  // 탭 화면이 실제로 그려진 뒤에 시작해야 옷장으로 이동됨 (로그인 직후 프로필을 불러오는 동안엔 화면이 없어 이동이 무시됨)
  const appShown = ready && !!userId && !switching;
  useEffect(() => {
    if (!appShown) return;
    let alive = true;
    startTourIfNew()
      .then((started) => {
        if (started && alive) requestAnimationFrame(() => router.navigate("/closet"));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [appShown, userId]);

  useEffect(() => {
    if (!userId) return;
    syncAlarmPermission().catch(() => {});
    const sub = AppState.addEventListener("change", (s) => s === "active" && syncAlarmPermission().catch(() => {}));
    return () => sub.remove();
  }, [userId]);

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
      <TourDim />
      <FeedbackHost />
      {showSplash && <SplashOverlay ready={ready} onDone={hideSplash} />}
    </View>
  );

  function renderContent() {
    if (!ready || switching) return <View style={s.center} />;
    if (!userId) return <LoginScreen />;

    return (
      // 탭들 위에 설정이 쌓이는 구조 (탭 안의 숨은 화면으로 두면 이동이 첫 화면으로 떨어짐)
      <Stack key={userId} screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="settings" />
      </Stack>
    );
  }
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: color.bg },
});
