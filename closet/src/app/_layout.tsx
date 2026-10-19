import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Tabs } from "expo-router/tabs";
import { SymbolView } from "expo-symbols";
import { supabase } from "../lib/supabase";
import { Button, Notice } from "../ui/components";
import { color } from "../ui/theme";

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

  const signIn = () =>
    ensureSession()
      .then(() => setReady(true))
      .catch((e: any) => setError(e.message ?? String(e)));

  useEffect(() => { signIn(); }, []);

  const retry = () => {
    setError(null);
    signIn();
  };

  if (!ready) {
    return (
      <View style={s.center}>
        {error ? (
          <Notice title="연결하지 못했어요" description="인터넷 연결을 확인하고 다시 시도해주세요">
            <View style={s.action}>
              <Button label="다시 시도" variant="secondary" onPress={retry} />
            </View>
          </Notice>
        ) : (
          <ActivityIndicator color={color.grey400} />
        )}
      </View>
    );
  }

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
        name="add-garment"
        options={{
          title: "옷 추가",
          tabBarIcon: ({ color, size }) => <SymbolView name="plus.circle" tintColor={color} size={size} />,
        }}
      />
    </Tabs>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: color.bg },
  action: { flexDirection: "row", marginTop: 16, alignSelf: "stretch" },
});
