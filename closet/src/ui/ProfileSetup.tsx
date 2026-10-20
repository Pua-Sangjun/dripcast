import { useState } from "react";
import { Animated, Image, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  CONCERNS, FITS, SILHOUETTES, saveProfile, silhouetteImage,
  type BodySet, type Fit, type Profile, type Silhouette,
} from "../lib/profile";
import { messageOf } from "../lib/errors";
import { haptic } from "../lib/haptics";
import { BottomCTA, Button } from "./components";
import { color, font, radius, space } from "./theme";

type Props = {
  initial?: Profile | null;
  onDone: () => void;
  onClose?: () => void; // 변경 모드에서만 (처음 시작 화면은 닫기 없음)
};

/** 처음 시작 화면 / 실루엣 변경: ① 실루엣 세트 → ② 나랑 비슷한 모습 → ③ 핏·신경 쓰이는 부분 */
export function ProfileSetup({ initial, onDone, onClose }: Props) {
  const { top } = useSafeAreaInsets();
  const { width: screenW } = useWindowDimensions();
  // 카드 폭을 직접 계산 (비율 지정만으로는 그림이 원본 크기로 그려짐)
  const cardW = (n: number) => (screenW - space.xl * 2 - space.md * (n - 1)) / n;
  const [step, setStep] = useState(0);
  const [bodySet, setBodySet] = useState<BodySet | null>(initial?.body_set ?? null);
  const [silhouette, setSilhouette] = useState<Silhouette | null | undefined>(initial ? initial.silhouette : undefined);
  const [fit, setFit] = useState<Fit>(initial?.fit ?? "regular");
  const [concerns, setConcerns] = useState<string[]>(initial?.concerns ?? []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const finish = async () => {
    if (!bodySet) return;
    setSaving(true);
    setError(null);
    try {
      await saveProfile({ body_set: bodySet, silhouette: silhouette ?? null, fit, concerns });
      onDone();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setSaving(false);
    }
  };

  const toggleConcern = (c: string) =>
    setConcerns((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));

  const TITLES = [
    ["어떤 모습으로 보여드릴까요?", "오늘의 코디를 입혀볼 실루엣이에요"],
    ["나랑 가장 비슷한 모습을 골라주세요", "정확하지 않아도 괜찮아요. 입을수록 맞춰갈게요"],
    ["평소 어떤 핏을 좋아하세요?", "추천할 때 참고할게요"],
  ];

  return (
    <View style={[s.screen, { paddingTop: top + space.md }]}>
      <View style={s.header}>
        {step > 0 ? (
          <Pressable onPress={() => setStep(step - 1)} hitSlop={12} accessibilityRole="button"><Text style={font.label}>이전</Text></Pressable>
        ) : <View />}
        <View style={s.dots}>
          {[0, 1, 2].map((n) => <View key={n} style={[s.dot, n === step && s.dotOn]} />)}
        </View>
        {onClose ? (
          <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button"><Text style={[font.label, { color: color.grey500 }]}>닫기</Text></Pressable>
        ) : <View />}
      </View>

      <ScrollView contentContainerStyle={s.content}>
        <View style={{ gap: space.xs }}>
          <Text style={font.heading}>{TITLES[step][0]}</Text>
          <Text style={font.caption}>{TITLES[step][1]}</Text>
        </View>

        {step === 0 && (
          <View style={s.row}>
            {(["female", "male"] as const).map((b) => (
              <Choice key={b} width={cardW(2)} selected={bodySet === b} onPress={() => setBodySet(b)}
                image={silhouetteImage(b, "wave")} label={b === "female" ? "여성 실루엣" : "남성 실루엣"} />
            ))}
          </View>
        )}

        {step === 1 && bodySet && (
          <>
            <View style={s.row}>
              {SILHOUETTES.map((sil) => (
                <Choice key={sil.key} width={cardW(3)} selected={silhouette === sil.key} onPress={() => setSilhouette(sil.key)}
                  image={silhouetteImage(bodySet, sil.key)} label={sil.name} desc={sil.desc} small />
              ))}
            </View>
            <Pressable onPress={() => setSilhouette(null)} style={[s.unsure, silhouette === null && s.unsureOn]}>
              <Text style={[font.label, { color: silhouette === null ? color.text : color.grey500 }]}>잘 모르겠어요</Text>
            </Pressable>
          </>
        )}

        {step === 2 && (
          <>
            <View style={s.chipRow}>
              {FITS.map((f) => (
                <Pill key={f.key} label={f.label} selected={fit === f.key} onPress={() => setFit(f.key)} grow />
              ))}
            </View>
            <View style={{ gap: space.md }}>
              <Text style={font.label}>신경 쓰이는 부분이 있나요? <Text style={font.caption}>(선택)</Text></Text>
              <View style={[s.chipRow, { flexWrap: "wrap" }]}>
                {CONCERNS.map((c) => (
                  <Pill key={c} label={c} selected={concerns.includes(c)} onPress={() => toggleConcern(c)} />
                ))}
              </View>
            </View>
          </>
        )}
      </ScrollView>

      {!!error && <Text style={s.error}>{error}</Text>}
      <BottomCTA>
        {step < 2 ? (
          <Button
            label="다음"
            onPress={() => setStep(step + 1)}
            disabled={step === 0 ? !bodySet : silhouette === undefined}
          />
        ) : (
          <Button label={initial ? "저장하기" : "시작하기"} onPress={finish} loading={saving} />
        )}
      </BottomCTA>
    </View>
  );
}

/** 실루엣 카드: 고르면 살짝 떠오름 */
function Choice(p: { width: number; image: number | object; label: string; desc?: string; selected: boolean; onPress: () => void; small?: boolean }) {
  const [lift] = useState(() => new Animated.Value(0));
  const press = () => {
    lift.setValue(1);
    Animated.spring(lift, { toValue: 0, useNativeDriver: true, stiffness: 200, damping: 10 }).start();
    haptic("selection");
    p.onPress();
  };
  const scale = lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.05] });
  return (
    <Pressable
      onPress={press}
      style={{ width: p.width }}
      accessibilityRole="radio"
      accessibilityLabel={p.desc ? `${p.label}, ${p.desc}` : p.label}
      accessibilityState={{ selected: p.selected }}
    >
      <Animated.View style={[s.card, p.selected && s.cardOn, { transform: [{ scale }] }]}>
        <Image
          source={p.image as never}
          style={{ width: p.width - 4, height: ((p.width - 4) * 640) / 300 }} // 테두리(2px×2)만 빼고 카드를 꽉 채움
          resizeMode="contain"
        />
      </Animated.View>
      <Text style={[font.label, s.cardLabel, { fontSize: p.small ? 13 : 15, color: p.selected ? color.text : color.grey600 }]}>
        {p.label}
      </Text>
      {!!p.desc && <Text style={[font.caption, { textAlign: "center", fontSize: 11 }]}>{p.desc}</Text>}
    </Pressable>
  );
}

function Pill(p: { label: string; selected: boolean; onPress: () => void; grow?: boolean }) {
  return (
    <Pressable
      onPress={() => {
        haptic("selection");
        p.onPress();
      }}
      style={[s.pill, p.selected && s.pillOn, p.grow && { flex: 1 }]}
      accessibilityRole="button"
      accessibilityState={{ selected: p.selected }}
    >
      <Text style={[font.label, { fontSize: 14, textAlign: "center", color: p.selected ? color.onPrimary : color.grey800 }]}>
        {p.label}
      </Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: space.xl, height: 32 },
  dots: { flexDirection: "row", gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: color.grey200 },
  dotOn: { width: 18, backgroundColor: color.text },
  content: { padding: space.xl, gap: space.xl },
  row: { flexDirection: "row", gap: space.md },
  card: { borderRadius: radius.md, backgroundColor: color.silhouetteBg, borderWidth: 2, borderColor: "transparent", overflow: "hidden" },
  cardOn: { borderColor: color.primary },
  cardLabel: { textAlign: "center", marginTop: space.sm },
  unsure: { alignSelf: "center", paddingVertical: space.sm, paddingHorizontal: space.lg, borderRadius: radius.pill },
  unsureOn: { backgroundColor: color.grey100 },
  chipRow: { flexDirection: "row", gap: space.sm },
  pill: { paddingVertical: 12, paddingHorizontal: space.lg, borderRadius: radius.pill, backgroundColor: color.grey100 },
  pillOn: { backgroundColor: color.primary },
  error: { ...font.caption, color: color.danger, textAlign: "center", paddingHorizontal: space.xl },
});
