import { useEffect, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { registerGarment, setDisplay, type RegisterResult } from "../lib/registerGarment";
import { messageOf } from "../lib/errors";
import { BottomCTA, Button, Chip, Notice, ScreenTitle, Skeleton } from "../ui/components";
import { color, font, radius, space } from "../ui/theme";

type Phase = "idle" | "working" | "review" | "done";

const WARMTH = ["", "아주 얇아요", "얇아요", "보통 두께", "도톰해요", "아주 두꺼워요"];
const FORMALITY = ["", "아주 캐주얼", "캐주얼", "세미 캐주얼", "단정해요", "포멀해요"];
// 서버가 단계를 알려주지 않아서 시간에 맞춰 문구만 바꿈
const STEPS = ["사진을 올리는 중이에요", "어떤 옷인지 살펴보는 중이에요", "옷장에 넣을 사진을 다듬는 중이에요"];

export default function AddGarmentScreen() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [result, setResult] = useState<RegisterResult | null>(null);
  const [choice, setChoice] = useState<"product" | "original">("product");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const pick = async (fromCamera: boolean) => {
    setError(null);
    const perm = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setError(fromCamera ? "설정에서 카메라 접근을 허용해주세요" : "설정에서 사진 접근을 허용해주세요");
      return;
    }

    const res = fromCamera
      ? await ImagePicker.launchCameraAsync({ quality: 1 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
    if (res.canceled) return;

    setPhase("working");
    try {
      const r = await registerGarment(res.assets[0].uri);
      setResult(r);
      setChoice(r.productUrl ? "product" : "original");
      setPhase("review");
    } catch (e) {
      setError(messageOf(e));
      setPhase("idle");
    }
  };

  const confirm = async () => {
    if (!result) return;
    setSaving(true);
    setError(null);
    try {
      await setDisplay(result.item.id, choice);
      setPhase("done");
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setSaving(false);
    }
  };

  const reset = () => {
    setResult(null);
    setError(null);
    setPhase("idle");
  };

  return (
    <View style={s.screen}>
      <ScreenTitle title={phase === "review" ? "이 옷이 맞나요?" : "옷 추가"} />

      {phase === "idle" && (
        <>
          <Notice title="옷 사진을 찍어주세요" description={"바닥에 펼치거나 옷걸이에 걸어서\n한 벌씩 찍으면 가장 잘 알아봐요"} />
          {!!error && <Text style={s.error}>{error}</Text>}
          <BottomCTA>
            <Button label="앨범에서 선택" variant="secondary" onPress={() => pick(false)} />
            <Button label="촬영하기" onPress={() => pick(true)} />
          </BottomCTA>
        </>
      )}

      {phase === "working" && <Working />}

      {phase === "review" && result && (
        <>
          <ScrollView contentContainerStyle={s.content}>
            <View style={s.titleBlock}>
              <Text style={font.heading}>{result.item.tags.name_ko}</Text>
              <View style={s.chips}>
                <Chip label={result.item.color} />
                <Chip label={WARMTH[result.item.warmth] ?? `두께 ${result.item.warmth}`} />
                <Chip label={FORMALITY[result.item.formality] ?? `포멀 ${result.item.formality}`} />
              </View>
            </View>

            <View style={s.compare}>
              {result.productUrl && (
                <PhotoOption label="정리된 사진" uri={result.productUrl}
                  selected={choice === "product"} onPress={() => setChoice("product")} />
              )}
              {result.originalUrl && (
                <PhotoOption label="원본" uri={result.originalUrl}
                  selected={choice === "original"} onPress={() => setChoice("original")}
                  only={!result.productUrl} />
              )}
            </View>
            {!result.productUrl && <Text style={font.caption}>지금은 원본 사진으로 등록돼요</Text>}
          </ScrollView>

          {!!error && <Text style={s.error}>{error}</Text>}
          <BottomCTA>
            <Button label="다시 찍기" variant="secondary" onPress={reset} disabled={saving} />
            <Button label="옷장에 추가" onPress={confirm} loading={saving} />
          </BottomCTA>
        </>
      )}

      {phase === "done" && (
        <>
          <Notice title="옷장에 추가했어요" description={result?.item.tags.name_ko} />
          <BottomCTA>
            <Button label="한 벌 더 추가하기" onPress={reset} />
          </BottomCTA>
        </>
      )}
    </View>
  );
}

function Working() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setStep((n) => Math.min(n + 1, STEPS.length - 1)), 4000);
    return () => clearInterval(t);
  }, []);
  return (
    <View style={s.content}>
      <Skeleton style={{ width: "100%", aspectRatio: 1 }} />
      <Text style={[font.body, { textAlign: "center", color: color.grey600 }]}>{STEPS[step]}</Text>
    </View>
  );
}

function PhotoOption(p: { label: string; uri: string; selected: boolean; onPress: () => void; only?: boolean }) {
  return (
    <Pressable onPress={p.onPress} style={{ flex: 1, gap: space.sm }} disabled={p.only}>
      <View style={[s.photo, p.selected && !p.only && s.photoSelected]}>
        <Image source={{ uri: p.uri }} style={s.img} resizeMode="contain" />
      </View>
      {!p.only && <Text style={[font.label, { textAlign: "center", color: p.selected ? color.text : color.grey400 }]}>{p.label}</Text>}
    </Pressable>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  content: { paddingHorizontal: space.xl, paddingBottom: space.xl, gap: space.xl },
  titleBlock: { gap: space.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.xs },
  compare: { flexDirection: "row", gap: space.md },
  photo: { width: "100%", aspectRatio: 1, borderRadius: radius.md, backgroundColor: color.surface, overflow: "hidden", borderWidth: 2, borderColor: "transparent" },
  photoSelected: { borderColor: color.primary },
  img: { width: "100%", height: "100%" },
  error: { ...font.caption, color: color.danger, textAlign: "center", paddingHorizontal: space.xl },
});
