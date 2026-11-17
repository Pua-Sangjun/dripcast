import { useState } from "react";
import { Animated, LayoutAnimation, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import {
  BUILDS, CONCERNS, FITS, LEGS, SHOULDERS, SILHOUETTES, classifyBody, saveProfile, silhouetteImage,
  type BodySet, type Build, type Fit, type Legs, type Profile, type Shoulders, type Silhouette,
} from "../lib/profile";
import { askPickPermission } from "../lib/permissions";
import { analyzeBody } from "../../modules/body-analyzer/src";
import { messageOf } from "../lib/errors";
import { haptic } from "../lib/haptics";
import { BottomCTA, Button } from "./components";
import { color, font, radius, space } from "./theme";

type Props = {
  initial?: Profile | null;
  onDone: () => void;
  onClose?: () => void; // 변경 모드에서만 (처음 시작 화면은 닫기 없음)
  startStep?: number; // 변경 모드에서 누른 항목의 단계로 바로 (0 남녀 · 1 실루엣 · 2 체형 · 3 핏)
};

/** 처음 시작 화면 / 실루엣 변경: ① 실루엣 세트 → ② 나랑 비슷한 모습 → ③ 내 체형 → ④ 핏·신경 쓰이는 부분 */
export function ProfileSetup({ initial, onDone, onClose, startStep = 0 }: Props) {
  const { top } = useSafeAreaInsets();
  const { width: screenW } = useWindowDimensions();
  // 카드 폭을 직접 계산 (비율 지정만으로는 그림이 원본 크기로 그려짐)
  const cardW = (n: number) => (screenW - space.xl * 2 - space.md * (n - 1)) / n;
  const [step, setStepNow] = useState(startStep);
  // 단계마다 내용 높이가 달라서, 시트 높이가 툭 바뀌지 않고 부드럽게 늘고 줄게
  const setStep = (n: number) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setStepNow(n);
  };
  const [bodySet, setBodySet] = useState<BodySet | null>(initial?.body_set ?? null);
  const [silhouette, setSilhouette] = useState<Silhouette | null | undefined>(initial ? initial.silhouette : undefined);
  const [fit, setFit] = useState<Fit>(initial?.fit ?? "regular");
  const [concerns, setConcerns] = useState<string[]>(initial?.concerns ?? []);
  const [height, setHeight] = useState(initial?.height_cm ? String(initial.height_cm) : "");
  const [build, setBuild] = useState<Build | null>(initial?.build ?? null);
  const [shoulders, setShoulders] = useState<Shoulders | null>(initial?.shoulders ?? null);
  const [legs, setLegs] = useState<Legs | null>(initial?.legs ?? null);
  const heightCm = /^\d{3}$/.test(height) && +height >= 120 && +height <= 220 ? +height : null;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const finish = async () => {
    if (!bodySet) return;
    setSaving(true);
    setError(null);
    try {
      // 성별을 바꿨으면 다른 성별용 항목은 빼고 저장
      await saveProfile({
        body_set: bodySet, silhouette: silhouette ?? null, fit, concerns: concerns.filter((c) => CONCERNS[bodySet].includes(c)),
        height_cm: heightCm, build, shoulders, legs,
      });
      onDone();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setSaving(false);
    }
  };

  const toggleConcern = (c: string) =>
    setConcerns((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));

  // 처음 시작은 남녀만 고르고 바로 앱으로 (실루엣·체형·핏은 기본값, 마이페이지에서 바꿈). 처음부터 4단계를 다 시키면 무거움
  const quick = !initial;
  const lastStep = quick ? 0 : 3;

  const TITLES = [
    ["어떤 모습으로 보여드릴까요?", quick ? "체형과 핏은 나중에 마이페이지에서 정할 수 있어요" : "오늘의 코디를 입혀볼 실루엣이에요"],
    ["나랑 가장 비슷한 모습을 골라주세요", "정확하지 않아도 괜찮아요. 입을수록 맞춰갈게요"],
    ["내 체형을 알려주세요", "모르는 건 비워둬도 괜찮아요"],
    ["평소 어떤 핏을 좋아하세요?", "추천할 때 참고할게요"],
  ];

  return (
    // 시트(변경 모드, BottomSheet 안)는 내용 높이만큼만: 화면을 채우지 않고, 위는 시트 손잡이가 있어서 안전 영역 여백도 없음
    <View style={onClose ? s.inSheet : [s.screen, { paddingTop: top + space.md }]}>
      <View style={s.header}>
        {step > 0 ? (
          <Pressable onPress={() => setStep(step - 1)} hitSlop={12} accessibilityRole="button"><Text style={font.label}>이전</Text></Pressable>
        ) : <View />}
        {!quick && (
          <View style={s.dots}>
            {[0, 1, 2, 3].map((n) => <View key={n} style={[s.dot, n === step && s.dotOn]} />)}
          </View>
        )}
        {onClose ? (
          <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button"><Text style={[font.label, { color: color.grey500 }]}>닫기</Text></Pressable>
        ) : <View />}
      </View>

      {/* alwaysBounceVertical=false: 내용이 다 들어가면 튕기지도 스크롤되지도 않고, 잘릴 때만 스크롤 */}
      <ScrollView style={onClose && s.sheetScroll} contentContainerStyle={s.content} alwaysBounceVertical={false}>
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
                  image={silhouetteImage(bodySet, sil.key)} label={sil.name} desc={sil.desc[bodySet]} small />
              ))}
            </View>
            <Pressable onPress={() => setSilhouette(null)} style={[s.unsure, silhouette === null && s.unsureOn]}>
              <Text style={[font.label, { color: silhouette === null ? color.text : color.grey500 }]}>잘 모르겠어요</Text>
            </Pressable>
          </>
        )}

        {step === 2 && bodySet && (
          <BodyStep
            bodySet={bodySet}
            height={height} onHeight={setHeight} heightInvalid={!!height && !heightCm}
            build={build} onBuild={setBuild}
            shoulders={shoulders} onShoulders={setShoulders}
            legs={legs} onLegs={setLegs}
          />
        )}

        {step === 3 && bodySet && (
          <>
            <View style={s.chipRow}>
              {FITS.map((f) => (
                <Pill key={f.key} label={f.label} selected={fit === f.key} onPress={() => setFit(f.key)} grow />
              ))}
            </View>
            <View style={{ gap: space.md }}>
              <Text style={font.label}>신경 쓰이는 부분이 있나요? <Text style={font.caption}>(선택)</Text></Text>
              <View style={[s.chipRow, { flexWrap: "wrap" }]}>
                {CONCERNS[bodySet].map((c) => (
                  <Pill key={c} label={c} selected={concerns.includes(c)} onPress={() => toggleConcern(c)} />
                ))}
              </View>
            </View>
          </>
        )}
      </ScrollView>

      {/* 시트에서는 스크롤 영역이 내용 높이만큼만이라 버튼이 내용 바로 아래에 붙음 */}
      {!!error && <Text style={s.error}>{error}</Text>}
      <BottomCTA>
        {step < lastStep ? (
          <Button
            label="다음"
            onPress={() => setStep(step + 1)}
            disabled={step === 0 ? !bodySet : step === 1 ? silhouette === undefined : !!height && !heightCm}
          />
        ) : (
          <Button label={initial ? "저장하기" : "시작하기"} onPress={finish} loading={saving} disabled={!bodySet} />
        )}
      </BottomCTA>
    </View>
  );
}

const BODY_ERROR = {
  no_person: "사람을 찾지 못했어요. 정면에서 발끝까지 나오게 찍어주세요",
  no_torso: "어깨와 골반이 다 보이게 정면으로 찍어주세요",
  bad_image: "사진을 읽지 못했어요. 다른 사진으로 해볼까요?",
  unsupported: "이 기기에서는 사진 분석을 할 수 없어요. 아래에서 직접 골라주세요",
} as const;

/** ③ 내 체형: 키·체격은 직접, 어깨·다리는 전신 사진을 기기에서 분석해 채우고 고칠 수 있게 */
function BodyStep(p: {
  bodySet: BodySet;
  height: string; onHeight: (v: string) => void; heightInvalid: boolean;
  build: Build | null; onBuild: (v: Build) => void;
  shoulders: Shoulders | null; onShoulders: (v: Shoulders) => void;
  legs: Legs | null; onLegs: (v: Legs) => void;
}) {
  const [analyzing, setAnalyzing] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const fromPhoto = async (camera: boolean) => {
    if (!(await askPickPermission(camera ? "camera" : "photos"))) return;
    const res = camera
      ? await ImagePicker.launchCameraAsync({ quality: 1 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
    if (res.canceled) return;
    setAnalyzing(true);
    const r = await analyzeBody(res.assets[0].uri);
    setAnalyzing(false);
    if ("error" in r) {
      setNote(BODY_ERROR[r.error]);
      haptic("error");
      return;
    }
    const c = classifyBody(p.bodySet, r);
    p.onShoulders(c.shoulders);
    if (c.legs) p.onLegs(c.legs);
    haptic("success");
    const label = (list: { key: string; label: string }[], k: string) => list.find((x) => x.key === k)?.label;
    setNote(
      `어깨는 ${label(SHOULDERS, c.shoulders)}${c.legs ? `, 다리는 ${label(LEGS, c.legs)}` : ""}으로 보여요. 다르면 아래에서 고쳐주세요` +
        (c.legs ? "" : "\n다리가 다 안 보여서 어깨만 알아봤어요"),
    );
  };

  return (
    <View style={{ gap: space.xl }}>
      <View style={{ gap: space.sm }}>
        <Text style={font.label}>키</Text>
        <View style={s.heightRow}>
          <TextInput
            value={p.height}
            onChangeText={(t) => p.onHeight(t.replace(/\D/g, "").slice(0, 3))}
            placeholder="175"
            placeholderTextColor={color.grey500}
            keyboardType="number-pad"
            style={s.heightInput}
            accessibilityLabel="키 (센티미터)"
          />
          <Text style={font.label}>cm</Text>
        </View>
        {p.heightInvalid && <Text style={[font.caption, { color: color.danger }]}>120~220 사이로 적어주세요</Text>}
      </View>

      <View style={{ gap: space.sm }}>
        <Text style={font.label}>체격</Text>
        <View style={[s.chipRow, { flexWrap: "wrap" }]}>
          {BUILDS.map((b) => <Pill key={b.key} label={b.label} selected={p.build === b.key} onPress={() => p.onBuild(b.key)} />)}
        </View>
      </View>

      <View style={s.photoBox}>
        <Text style={font.label}>전신 사진으로 어깨·다리 알아보기</Text>
        <Text style={font.caption}>정면에서 발끝까지 나오게. 사진은 이 폰 안에서만 분석하고 어디에도 저장하지 않아요</Text>
        <View style={s.chipRow}>
          <Button label="사진 찍기" variant="secondary" onPress={() => fromPhoto(true)} disabled={analyzing} />
          <Button label="앨범에서" variant="secondary" onPress={() => fromPhoto(false)} loading={analyzing} />
        </View>
        {!!note && <Text style={[font.body, { fontSize: 14 }]}>{note}</Text>}
      </View>

      <View style={{ gap: space.sm }}>
        <Text style={font.label}>어깨</Text>
        <View style={s.chipRow}>
          {SHOULDERS.map((o) => <Pill key={o.key} label={o.label} selected={p.shoulders === o.key} onPress={() => p.onShoulders(o.key)} grow />)}
        </View>
      </View>
      <View style={{ gap: space.sm }}>
        <Text style={font.label}>다리</Text>
        <View style={s.chipRow}>
          {LEGS.map((o) => <Pill key={o.key} label={o.label} selected={p.legs === o.key} onPress={() => p.onLegs(o.key)} grow />)}
        </View>
      </View>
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
          contentFit="contain"
          cachePolicy="memory" // 한 번 그린 그림을 메모리에 들고 있어서 시트를 다시 열어도 바로 보임 (RN Image는 열 때마다 다시 읽음)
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
  inSheet: { flexShrink: 1 }, // 시트 최대 높이(화면 92%)를 넘으면 스크롤 영역이 줄어들게
  sheetScroll: { flexGrow: 0 }, // 내용 높이만큼만 (기본은 남는 공간을 다 차지)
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
  heightRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  heightInput: { width: 96, height: 52, borderRadius: radius.md, backgroundColor: color.grey50, paddingHorizontal: space.lg, fontSize: 17, color: color.text },
  photoBox: { gap: space.sm, padding: space.lg, borderRadius: radius.lg, backgroundColor: color.grey50 },
});
