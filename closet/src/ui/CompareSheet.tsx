// 슈퍼어드민 전용: 추천 방식 비교 (v1 지금 / v2 새 방식). 결과를 보고 어느 쪽이 나은지 고르려고
import { useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { compareRecommendations, type CompareItem, type CompareResult } from "../lib/recommend";
import { messageOf } from "../lib/errors";
import { Button } from "./components";
import { color, font, radius, space } from "./theme";

export function CompareSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { top, bottom } = useSafeAreaInsets();
  const [round, setRound] = useState(0);
  const [result, setResult] = useState<CompareResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    compareRecommendations()
      .then((r) => alive && setResult(r))
      .catch((e) => alive && setError(messageOf(e)));
    return () => {
      alive = false;
      setResult(null);
      setError(null);
    };
  }, [visible, round]);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={[s.screen, { paddingTop: top + space.md, paddingBottom: bottom + space.md }]}>
        <View style={s.head}>
          <Text style={font.heading}>추천 비교{result ? ` · ${result.weather.min}°→${result.weather.max}°` : ""}</Text>
          <Pressable onPress={onClose} hitSlop={10}><Text style={font.label}>닫기</Text></Pressable>
        </View>
        {!result && !error && <View style={s.center}><ActivityIndicator /><Text style={font.caption}>두 방식으로 고르는 중… (20초쯤)</Text></View>}
        {!!error && <View style={s.center}><Text style={font.body}>{error}</Text></View>}
        {result && (
          <ScrollView contentContainerStyle={{ gap: space.xl, paddingBottom: space.xl }}>
            <Look title="A · 지금 방식" reason={result.v1?.reason} items={result.v1?.items} />
            <Look title={`B · 새 방식 (${result.v2?.vibe ?? "-"})`} reason={result.v2?.reason} point={result.v2?.point} items={result.v2?.items} />
            {result.v2?.others.map((o, n) => (
              <Look key={n} title={`B의 후보 ${n + 1} · ${o.vibe}`} point={o.point} items={o.items} small />
            ))}
          </ScrollView>
        )}
        <View style={{ flexDirection: "row" }}>
          <Button label="다시 비교" variant="secondary" onPress={() => setRound((r) => r + 1)} disabled={!result && !error} />
        </View>
      </View>
    </Modal>
  );
}

function Look({ title, reason, point, items, small }: { title: string; reason?: string; point?: string; items?: CompareItem[]; small?: boolean }) {
  const size = small ? 64 : 80;
  return (
    <View style={s.card}>
      <Text style={font.label}>{title}</Text>
      <View style={s.row}>
        {(items ?? []).map((i) => (
          <View key={i.id} style={{ width: size, gap: 4 }}>
            <Image source={{ uri: i.imageUrl ?? undefined }} style={{ width: size, height: size, borderRadius: radius.sm, backgroundColor: "#FFFFFF" }} contentFit="contain" />
            <Text style={[font.caption, { fontSize: 11 }]} numberOfLines={2}>{i.name}</Text>
          </View>
        ))}
      </View>
      {!!point && <Text style={font.caption}>포인트: {point}</Text>}
      {!!reason && <Text style={font.body}>{reason}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg, paddingHorizontal: space.xl, gap: space.lg },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.sm },
  card: { padding: space.lg, borderRadius: radius.lg, backgroundColor: color.grey50, gap: space.sm },
  row: { flexDirection: "row", gap: space.sm, flexWrap: "wrap" },
});
