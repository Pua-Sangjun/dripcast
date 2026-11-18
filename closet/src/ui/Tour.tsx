// 코치마크: 강조할 자리(CoachTarget)만 밝게 뚫고 나머지는 어둡게 + 말풍선. 뚫린 자리는 실제 버튼이라 그대로 눌림
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Animated, Easing, Pressable, StyleSheet, Text, View, useWindowDimensions, type ViewStyle } from "react-native";
import { SymbolView } from "expo-symbols";
import { tour, useTour, type Rect } from "../lib/tour";
import { DEFAULT_ALARM, alarmLabel, setAlarm } from "../lib/morningAlarm";
import { loadTodayRec, type Recommendation } from "../lib/recommend";
import { confirm, toast } from "../lib/feedback";
import { BottomSheet } from "./BottomSheet";
import { Button } from "./components";
import { color, font, radius, space } from "./theme";

/** 강조할 자리: 화면 속 위치를 재서 안내에 알려줌 (안내 중일 때만) */
export function CoachTarget({ id, children, style }: { id: string; children: ReactNode; style?: ViewStyle }) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const { step } = useTour();
  const measure = () =>
    ref.current?.measureInWindow((x, y, w, h) => {
      if (w && h) tour.setRect(id, { x, y, w, h });
    });
  useEffect(() => {
    if (!step) return;
    const t = setTimeout(measure, 120); // 화면 전환 애니메이션이 끝난 뒤 자리
    return () => {
      clearTimeout(t);
      tour.clearRect(id);
    };
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View ref={ref} onLayout={() => step && measure()} collapsable={false} style={style}>
      {children}
    </View>
  );
}

const TARGET: Record<string, string> = { closet: "closet.add", today: "today.cta" };
const TODAY_SAY = "날씨에 맞춰 내 옷장에서 골랐어요.\n마음에 들면 '이거 입을래요', 아니면 '다른 거'";
const PAD = 6; // 뚫린 자리 여유

/** 루트에 하나: 지금 단계의 자리만 밝게 + 말풍선 (알림 단계는 시트) */
export function TourOverlay({ onDone }: { onDone: () => void }) {
  const { step, rects, say } = useTour();
  const { width: W, height: H } = useWindowDimensions();
  const rect = step ? rects[TARGET[step]] : undefined;

  // 건너뛰기는 실수로 누르기 쉬워서 한 번 더 물음
  const skip = async () => {
    const ok = await confirm({
      title: "안내를 건너뛸까요?",
      message: "옷장에서 옷을 올리고, 오늘의 추천에서 코디를 받아보면 돼요",
      confirmLabel: "건너뛰기",
    });
    if (ok) onDone();
  };
  if (!step) return null;
  if (step === "alarm") return <AlarmSheet onDone={onDone} />;
  // 버튼이 아직 안 그려졌으면(추천을 고르는 중 등) 화면 전체를 덮고 기다림: 덮개가 사라지면 안내가 꺼진 것처럼 보임
  const text = step === "today" ? (rect ? TODAY_SAY : "오늘 날씨를 보고 고르는 중이에요…") : say;
  return <Spotlight key={step} rect={rect ?? null} W={W} H={H} say={text} onSkip={skip} />;
}

function Spotlight({ rect, W, H, say, onSkip }: { rect: Rect | null; W: number; H: number; say: string; onSkip: () => void }) {
  const [t] = useState(() => new Animated.Value(0));
  const [bob] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(t, { toValue: 1, duration: 280, useNativeDriver: true }).start();
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(bob, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(bob, { toValue: 0, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [t, bob]);

  // 뚫을 자리가 없으면 화면 아래 바깥(=전부 덮음)으로 두고 말풍선은 가운데쯤
  const x = rect ? rect.x - PAD : 0, y = rect ? rect.y - PAD : H, w = rect ? rect.w + PAD * 2 : W, h = rect ? rect.h + PAD * 2 : 0;
  const above = !rect || y > H / 2; // 아래쪽 버튼이면 말풍선을 위에
  const dim = { position: "absolute" as const, backgroundColor: "rgba(0,0,0,0.55)" };

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity: t }]} pointerEvents="box-none">
      {/* 뚫린 자리 바깥 네 조각은 터치를 막고, 뚫린 자리는 아래 실제 버튼이 받음 */}
      <View style={[dim, { left: 0, top: 0, width: W, height: Math.max(0, y) }]} />
      <View style={[dim, { left: 0, top: y + h, width: W, bottom: 0 }]} />
      <View style={[dim, { left: 0, top: y, width: Math.max(0, x), height: h }]} />
      <View style={[dim, { left: x + w, top: y, right: 0, height: h }]} />
      {rect && <View pointerEvents="none" style={[s.ring, { left: x, top: y, width: w, height: h }]} />}

      <Animated.View
        style={[
          s.bubble,
          !rect ? { top: H * 0.4 } : above ? { bottom: H - y + 14 } : { top: y + h + 14 },
          { transform: [{ translateY: bob.interpolate({ inputRange: [0, 1], outputRange: [0, above ? -5 : 5] }) }] },
        ]}
      >
        <Text style={s.bubbleText} accessibilityLiveRegion="polite">{say}</Text>
        <Pressable onPress={onSkip} hitSlop={10} accessibilityRole="button">
          <Text style={s.skip}>건너뛰기</Text>
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

/** 마지막: 내일 아침 받을 알림을 실제 추천 문구로 미리 보여주고 켜기 */
function AlarmSheet({ onDone }: { onDone: () => void }) {
  const [rec, setRec] = useState<Recommendation | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    loadTodayRec().then((c) => setRec(c?.rec ?? null)).catch(() => {});
  }, []);
  const order = ["outer", "top", "bottom"];
  const names = rec?.items
    .filter((i) => order.includes(i.category))
    .sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category))
    .map((i) => i.tags.name_ko ?? i.color);

  const turnOn = async () => {
    setBusy(true);
    const ok = await setAlarm(DEFAULT_ALARM).catch(() => false);
    toast(ok ? `매일 ${alarmLabel(DEFAULT_ALARM)}에 알려드릴게요` : "설정에서 알림을 켜면 받을 수 있어요", ok ? "success" : "info");
    onDone();
  };

  return (
    <BottomSheet visible onClose={onDone}>
      <View style={s.sheet}>
        <View style={{ gap: space.xs }}>
          <Text style={font.heading}>{`내일부터 아침 ${alarmLabel(DEFAULT_ALARM)}에\n이렇게 알려드릴까요?`}</Text>
          <Text style={[font.body, { color: color.grey600 }]}>알림을 누르면 미리 골라둔 코디가 바로 열려요</Text>
        </View>
        <SlideDown>
          <View style={s.notif}>
            <View style={s.notifIcon}><SymbolView name="hanger" tintColor="#FFFFFF" size={18} /></View>
            <View style={{ flex: 1, gap: 2 }}>
              <View style={s.notifTop}>
                <Text style={s.notifApp}>Dripcast</Text>
                <Text style={s.notifTime}>오전 {alarmLabel(DEFAULT_ALARM)}</Text>
              </View>
              <Text style={s.notifTitle}>{rec ? `오늘 ${rec.weather.min}°→${rec.weather.max}°` : "오늘 입을 옷을 골라뒀어요"}</Text>
              <Text style={s.notifBody} numberOfLines={2}>{names?.length ? `${names.join(" + ")} 어때요?` : "내 옷장에서 날씨에 맞춰 골랐어요"}</Text>
            </View>
          </View>
        </SlideDown>
        <View style={s.actions}>
          <Button label="나중에" variant="secondary" onPress={onDone} disabled={busy} />
          <Button label="알림 받기" onPress={turnOn} loading={busy} />
        </View>
      </View>
    </BottomSheet>
  );
}

/** 위에서 스르륵 내려오는 알림 */
function SlideDown({ children }: { children: ReactNode }) {
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.spring(t, { toValue: 1, delay: 300, useNativeDriver: true, speed: 10, bounciness: 6 }).start();
  }, [t]);
  return (
    <Animated.View style={{ opacity: t, transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [-40, 0] }) }] }}>
      {children}
    </Animated.View>
  );
}

const s = StyleSheet.create({
  ring: { position: "absolute", borderRadius: radius.lg, borderWidth: 2, borderColor: "#FFFFFF" },
  bubble: {
    position: "absolute", left: space.xl, right: space.xl, padding: space.lg, gap: space.sm,
    borderRadius: radius.lg, backgroundColor: "#FFFFFF",
    shadowColor: "#000", shadowOpacity: 0.15, shadowRadius: 16, shadowOffset: { width: 0, height: 6 },
  },
  bubbleText: { fontSize: 17, fontWeight: "700", lineHeight: 24, letterSpacing: -0.3, color: color.text },
  skip: { ...font.caption, alignSelf: "flex-end" },
  sheet: { paddingHorizontal: space.xl, paddingBottom: space.xl, gap: space.lg },
  actions: { flexDirection: "row", gap: space.sm },
  notif: { flexDirection: "row", gap: space.md, padding: space.md, borderRadius: radius.lg, backgroundColor: color.grey50 },
  notifIcon: { width: 38, height: 38, borderRadius: 9, backgroundColor: color.primary, alignItems: "center", justifyContent: "center" },
  notifTop: { flexDirection: "row", justifyContent: "space-between" },
  notifApp: { fontSize: 13, fontWeight: "600", color: color.grey600 },
  notifTime: { fontSize: 12, color: color.grey500 },
  notifTitle: { fontSize: 15, fontWeight: "700", color: color.text },
  notifBody: { fontSize: 15, color: color.grey800, lineHeight: 20 },
});
