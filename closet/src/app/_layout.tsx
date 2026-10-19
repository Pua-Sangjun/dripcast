import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { Tabs } from "expo-router/tabs";
import { SymbolView } from "expo-symbols";
import { supabase } from "../lib/supabase";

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
          <>
            <Text style={s.muted}>로그인 실패: {error}</Text>
            <Pressable onPress={retry} style={s.btn}><Text style={s.btnText}>다시 시도</Text></Pressable>
          </>
        ) : (
          <ActivityIndicator size="large" />
        )}
      </View>
    );
  }

  return (
    <Tabs screenOptions={{ tabBarActiveTintColor: "#111" }}>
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
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 20, backgroundColor: "#fff" },
  muted: { color: "#888", textAlign: "center" },
  btn: { padding: 16, borderRadius: 12, backgroundColor: "#eee" },
  btnText: { fontWeight: "600" },
});
