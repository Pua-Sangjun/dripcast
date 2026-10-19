import { useState } from "react";
import { ActivityIndicator, Alert, Image, Pressable, StyleSheet, Text, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { registerGarment, setDisplay, type RegisterResult } from "../lib/registerGarment";

const BG = "#F4F4F4";

export default function AddGarmentScreen() {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<RegisterResult | null>(null);
  const [choice, setChoice] = useState<"product" | "original">("product");

  const pick = async (fromCamera: boolean) => {
    const perm = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;

    const res = fromCamera
      ? await ImagePicker.launchCameraAsync({ quality: 1 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
    if (res.canceled) return;

    setLoading(true);
    setResult(null);
    try {
      const r = await registerGarment(res.assets[0].uri);
      setResult(r);
      setChoice(r.productUrl ? "product" : "original");
    } catch (e: any) {
      Alert.alert("등록 실패", e.message ?? String(e));
    } finally {
      setLoading(false);
    }
  };

  const confirm = async () => {
    if (!result) return;
    await setDisplay(result.item.id, choice);
    Alert.alert("옷장에 추가했어요");
    setResult(null);
  };

  return (
    <View style={s.container}>
      {!result && !loading && (
        <View style={s.row}>
          <Btn label="촬영하기" onPress={() => pick(true)} />
          <Btn label="앨범에서 선택" onPress={() => pick(false)} />
        </View>
      )}

      {loading && (
        <View style={s.center}>
          <ActivityIndicator size="large" />
          <Text style={s.muted}>옷을 분석하고 상품컷을 만드는 중…</Text>
        </View>
      )}

      {result && (
        <>
          <Text style={s.title}>{result.item.tags.name_ko}</Text>
          <Text style={s.muted}>
            {result.item.color} · 두께 {result.item.warmth}/5 · 포멀 {result.item.formality}/5
          </Text>

          {/* 원본 vs 상품컷 비교 → 탭해서 선택 */}
          <View style={s.compare}>
            {result.productUrl && (
              <Card
                label="AI 상품컷"
                uri={result.productUrl}
                selected={choice === "product"}
                onPress={() => setChoice("product")}
              />
            )}
            {result.originalUrl && (
              <Card
                label="원본"
                uri={result.originalUrl}
                selected={choice === "original"}
                onPress={() => setChoice("original")}
              />
            )}
          </View>

          {!result.productUrl && (
            <Text style={s.muted}>상품컷 생성에 실패해서 원본으로 등록할게요</Text>
          )}

          <Btn label="이걸로 등록" onPress={confirm} primary />
        </>
      )}
    </View>
  );
}

function Card(p: { label: string; uri: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={p.onPress} style={[s.card, p.selected && s.cardSelected]}>
      <Image source={{ uri: p.uri }} style={s.img} resizeMode="contain" />
      <Text style={s.cardLabel}>{p.label}</Text>
    </Pressable>
  );
}

function Btn(p: { label: string; onPress: () => void; primary?: boolean }) {
  return (
    <Pressable onPress={p.onPress} style={[s.btn, p.primary && s.btnPrimary]}>
      <Text style={[s.btnText, p.primary && { color: "#fff" }]}>{p.label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, padding: 20, gap: 16, backgroundColor: "#fff" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  row: { flexDirection: "row", gap: 12 },
  title: { fontSize: 20, fontWeight: "700" },
  muted: { color: "#888" },
  compare: { flexDirection: "row", gap: 12 },
  card: { flex: 1, borderRadius: 12, borderWidth: 2, borderColor: "transparent", overflow: "hidden" },
  cardSelected: { borderColor: "#111" },
  img: { width: "100%", aspectRatio: 1, backgroundColor: BG },
  cardLabel: { textAlign: "center", paddingVertical: 8, fontWeight: "600" },
  btn: { flex: 1, padding: 16, borderRadius: 12, backgroundColor: "#eee", alignItems: "center" },
  btnPrimary: { backgroundColor: "#111", flex: 0 },
  btnText: { fontWeight: "600" },
});
