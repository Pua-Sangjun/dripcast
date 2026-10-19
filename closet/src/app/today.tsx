import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { fetchRecommendation, markWorn, type Recommendation } from "../lib/recommend";

const BG = "#F4F4F4";
const LABEL: Record<string, string> = { outer: "아우터", top: "상의", bottom: "하의", shoes: "신발" };
const ORDER = ["outer", "top", "bottom", "shoes"];

export default function TodayScreen() {
  const [rec, setRec] = useState<Recommendation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [worn, setWorn] = useState(false);

  const load = useCallback(async (prev: string[] = []) => {
    setLoading(true);
    setError(null);
    try {
      setRec(await fetchRecommendation(prev));
      setWorn(false);
    } catch (e: any) {
      setError(e.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  // 첫 로드: loading 초기값이 true라 콜백에서만 상태 갱신
  useEffect(() => {
    fetchRecommendation()
      .then(setRec)
      .catch((e: any) => setError(e.message ?? String(e)))
      .finally(() => setLoading(false));
  }, []);

  const onWorn = async () => {
    if (!rec) return;
    try {
      await markWorn(rec);
      setWorn(true);
    } catch (e: any) {
      Alert.alert("저장 실패", e.message ?? String(e));
    }
  };

  if (loading) {
    return (
      <View style={s.center}>
        <ActivityIndicator size="large" />
        <Text style={s.muted}>날씨랑 일정 보고 고르는 중…</Text>
      </View>
    );
  }

  if (error || !rec) {
    return (
      <View style={s.center}>
        <Text style={s.muted}>{error ?? "추천을 불러오지 못했어요"}</Text>
        <Btn label="다시 시도" onPress={() => load()} solo />
      </View>
    );
  }

  const items = [...rec.items].sort((a, b) => ORDER.indexOf(a.category) - ORDER.indexOf(b.category));

  return (
    <ScrollView contentContainerStyle={s.container}>
      {/* 날씨 */}
      <View style={s.weather}>
        <Text style={s.temp}>{rec.weather.min}° / {rec.weather.max}°</Text>
        <Text style={[s.muted, { textAlign: "left" }]}>
          강수확률 {rec.weather.pop}%{rec.weather.rain ? " · 비 예보" : ""}
        </Text>
      </View>

      {/* 추천 조합 */}
      <View style={s.grid}>
        {items.map((i) => (
          <View key={i.id} style={s.cell}>
            {i.imageUrl
              ? <Image source={{ uri: i.imageUrl }} style={s.img} resizeMode="contain" />
              : <View style={s.img} />}
            <Text style={s.cat}>{LABEL[i.category] ?? i.category}</Text>
            <Text style={s.name} numberOfLines={1}>{i.tags.name_ko ?? i.color}</Text>
          </View>
        ))}
      </View>

      {/* 이유 + 팁 */}
      <Text style={s.reason}>{rec.outfit.reason}</Text>
      {!!rec.tip && <Text style={s.tip}>💡 {rec.tip}</Text>}

      <View style={s.row}>
        <Btn label="다른 거" onPress={() => load(rec.outfit.item_ids)} />
        <Btn label={worn ? "기록했어요 ✓" : "이거 입었어"} onPress={onWorn} primary disabled={worn} />
      </View>
    </ScrollView>
  );
}

function Btn(p: { label: string; onPress: () => void; primary?: boolean; disabled?: boolean; solo?: boolean }) {
  return (
    <Pressable onPress={p.onPress} disabled={p.disabled}
      style={[s.btn, p.solo && s.btnSolo, p.primary && s.btnPrimary, p.disabled && { opacity: 0.5 }]}>
      <Text style={[s.btnText, p.primary && { color: "#fff" }]}>{p.label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  container: { padding: 20, gap: 16, backgroundColor: "#fff" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 20 },
  muted: { color: "#888", textAlign: "center" },
  weather: { gap: 4 },
  temp: { fontSize: 28, fontWeight: "700" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  cell: { width: "47%", gap: 4 },
  img: { width: "100%", aspectRatio: 1, borderRadius: 12, backgroundColor: BG },
  cat: { fontSize: 12, color: "#888" },
  name: { fontWeight: "600" },
  reason: { fontSize: 15, lineHeight: 22 },
  tip: { color: "#555", lineHeight: 20 },
  row: { flexDirection: "row", gap: 12 },
  btn: { flex: 1, padding: 16, borderRadius: 12, backgroundColor: "#eee", alignItems: "center" },
  btnPrimary: { backgroundColor: "#111" },
  btnSolo: { flex: 0, paddingHorizontal: 32 }, // 세로 컨테이너에서 늘어나지 않게
  btnText: { fontWeight: "600" },
});
