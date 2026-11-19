// 온보딩 화면 조각
// TourCard  = 첫 로그인 안내 카드 (화면 안에 들어감, 1/5 · 건너뛰기 · 다음)
// Highlight = 안내가 짚는 실제 버튼에 깜빡이는 테두리
// AddDemo   = 옷 추가 시연 (미니 화면 애니메이션 → 확인했어요)
import { useCallback, useEffect, useId, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { ActivityIndicator, Animated, Easing, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView } from "expo-symbols";
import { TOUR_STEPS, setHole, tourNext, tourSkip, useTourHoles, useTourStep } from "../lib/onboarding";
import { dimRects } from "../lib/dim";
import { Button } from "./components";
import { color, font, radius, space } from "./theme";

// ---------- 첫 로그인 안내 ----------
/** 밝게 둘 곳: 화면 위치를 재서 딤에 알려줌 (on일 때만, 화면이 바뀐 뒤 다시 잼) */
function useHole(on: boolean, r: number, pad: number) {
  const id = useId();
  const node = useRef<ComponentRef<typeof View> | null>(null);
  const step = useTourStep();
  const measure = useCallback(() => {
    node.current?.measureInWindow((x, y, w, h) => w && h && setHole(id, { x: x - pad, y: y - pad, w: w + pad * 2, h: h + pad * 2, r }));
  }, [id, r, pad]);
  const setNode = useCallback((n: ComponentRef<typeof View> | null) => {
    node.current = n;
  }, []);
  useEffect(() => {
    if (!on) return;
    // 그려지자마자 재서 바로 밝게 (늦게 재면 딤에 덮였다 밝아져 반짝임), 탭 전환이 끝난 뒤 한 번 더
    const raf = requestAnimationFrame(measure);
    const t = setTimeout(measure, 350);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
      setHole(id, null);
    };
  }, [on, step, measure, id]);
  return [setNode, on ? measure : undefined] as const;
}

/** 루트에 하나: 안내 중 밝게 둘 곳만 빼고 화면 전체(탭 바 포함)를 어둡게. 어두운 곳은 눌리지 않음 */
export function TourDim() {
  const step = useTourStep();
  const holes = useTourHoles();
  const { width, height } = useWindowDimensions();
  const list = Object.values(holes);
  if (!step) return null; // 새 단계의 위치를 재는 동안(구멍 없음)엔 전체를 덮어 둠: 사라졌다 나타나면 반짝여 보임
  const rects = dimRects(list, width, height);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {rects.map((r, i) => (
        <View key={i} style={{ position: "absolute", left: r.x, top: r.y, width: r.w, height: r.h, backgroundColor: DIM }} />
      ))}
      {/* 구멍의 네 모서리를 둥글게: 모서리마다 바깥쪽만 어둡게 칠한 작은 조각 */}
      {list.flatMap((h, i) =>
        (h.r ? CORNERS.filter((c) => !insideOther(cornerBox(h, c), list, i)) : []).map((c) => <Corner key={`${i}${c}`} hole={h} corner={c} />))}
    </View>
  );
}
export const TOUR_TEXT: Record<number, string> = {
  1: "여기는 옷장이에요.\n내 옷을 추가해서 모아둘 수 있어요",
  2: "앨범에서 고르거나, 바로 촬영하거나,\n쇼핑몰 링크로도 추가할 수 있어요",
  3: "옷을 추가하면 여기서\n오늘 입을 코디를 추천받을 수 있어요",
  4: "마음에 들면 '이거 입을래요'를 눌러요",
  5: "고른 코디는 달력의 그날에 기록돼요",
};

const DIM = "rgba(0,0,0,0.5)";
const CORNERS = ["tl", "tr", "bl", "br"] as const;

type Hole = { x: number; y: number; w: number; h: number; r?: number };
/** 모서리 덧칠 칸 위치 */
function cornerBox(h: Hole, c: (typeof CORNERS)[number]) {
  const r = Math.min(h.r ?? 0, h.w / 2, h.h / 2);
  return { x: c === "tr" || c === "br" ? h.x + h.w - r : h.x, y: c === "bl" || c === "br" ? h.y + h.h - r : h.y, w: r, h: r };
}
/** 구멍끼리 겹칠 때(나란한 버튼 둘) 다른 구멍에 걸치는 모서리는 칠하지 않음: 안 그러면 사이에 검은 줄 */
function insideOther(b: { x: number; y: number; w: number; h: number }, list: Hole[], self: number) {
  return list.some((o, j) => j !== self && b.x < o.x + o.w && b.x + b.w > o.x && b.y < o.y + o.h && b.y + b.h > o.y);
}

/** 구멍 모서리 하나: r×r 칸 안에 큰 테두리 원을 걸쳐, 원 바깥(모서리 쪽)만 어둡게 보이게 */
function Corner({ hole: h, corner }: { hole: { x: number; y: number; w: number; h: number; r?: number }; corner: (typeof CORNERS)[number] }) {
  const r = Math.min(h.r ?? 0, h.w / 2, h.h / 2);
  const B = r; // 테두리 두께 (모서리 칸을 다 덮을 만큼)
  const right = corner === "tr" || corner === "br";
  const bottomSide = corner === "bl" || corner === "br";
  return (
    <View
      pointerEvents="none"
      style={{ position: "absolute", left: right ? h.x + h.w - r : h.x, top: bottomSide ? h.y + h.h - r : h.y, width: r, height: r, overflow: "hidden" }}
    >
      <View
        style={{
          position: "absolute",
          left: right ? -r - B : -B,
          top: bottomSide ? -r - B : -B,
          width: 2 * (r + B),
          height: 2 * (r + B),
          borderRadius: r + B,
          borderWidth: B,
          borderColor: DIM,
        }}
      />
    </View>
  );
}

/** 안내 카드. children = 카드 안에 넣을 그림(예: 4단계의 버튼 시연) */
export function TourCard({ step, onNext, children }: { step: number; onNext?: () => void; children?: ReactNode }) {
  // 나타나는 움직임 없이 바로: 투명했다 나타나면 아래 흰 바탕이 비쳐 회색으로 반짝임
  const last = step === TOUR_STEPS;
  const [holeRef, measureHole] = useHole(true, radius.lg, 0); // 카드 모양 그대로
  return (
    <View ref={holeRef} onLayout={measureHole} collapsable={false}>
    <View style={s.card}>
      <View style={s.cardHead}>
        <Text style={s.cardCount}>{`${step}/${TOUR_STEPS}`}</Text>
        {!last && (
          <Pressable onPress={tourSkip} hitSlop={10} accessibilityRole="button">
            <Text style={s.cardSkip}>건너뛰기</Text>
          </Pressable>
        )}
      </View>
      <Text style={s.cardText} accessibilityLiveRegion="polite">{TOUR_TEXT[step]}</Text>
      {children}
      <View style={s.cardActions}>
        <Pressable onPress={onNext ?? tourNext} style={s.cardNext} accessibilityRole="button">
          <Text style={s.cardNextText}>{last ? "시작하기" : "다음"}</Text>
        </Pressable>
      </View>
    </View>
    </View>
  );
}

/** 짚어 주는 실제 버튼: 바깥에 파란 테두리 (on일 때만, 깜빡이면 화면이 반짝여 보여서 고정) */
export function Highlight({ on, children, style, radius: r = radius.md }: { on: boolean; children: ReactNode; style?: ViewStyle; radius?: number }) {
  const [holeRef, measureHole] = useHole(on, r + 6, 6); // 깜빡이는 테두리까지 보이게 조금 넓게
  return (
    <View style={style} ref={holeRef} onLayout={measureHole} collapsable={false}>
      {children}
      {on && <View pointerEvents="none" style={[s.ring, { borderRadius: r + 4 }]} />}
    </View>
  );
}

/** 4단계 카드 안: 손가락이 '이거 입을래요'를 톡 (옷이 없어 실제 버튼이 없어도 보여줄 수 있게) */
export function TapDemo({ label }: { label: string }) {
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(t, { toValue: 1, duration: 500, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(t, { toValue: 0, duration: 250, useNativeDriver: true }),
      Animated.delay(700),
    ]));
    loop.start();
    return () => loop.stop();
  }, [t]);
  return (
    <View style={s.tapDemo}>
      <Animated.View style={[s.fakeBtn, { transform: [{ scale: t.interpolate({ inputRange: [0, 0.8, 1], outputRange: [1, 1, 0.94] }) }] }]}>
        <Text style={[font.label, { color: color.onPrimary }]}>{label}</Text>
      </Animated.View>
      <Animated.View pointerEvents="none" style={[s.finger, { transform: [{ translateX: t.interpolate({ inputRange: [0, 1], outputRange: [44, 0] }) }, { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] }]}>
        <SymbolView name="hand.point.up.left.fill" tintColor="#FFFFFF" size={30} />
      </Animated.View>
    </View>
  );
}

// ---------- 옷 추가 시연 ----------
// 미니 화면(폭 W) 안의 고정 좌표로 손가락·시트·팝업을 움직임
const W = 240;
const H = 420;
const CELL = 64;
const GRID_Y = 56;
const cellX = (i: number) => 12 + i * (CELL + 8);
const ALBUM_BTN = { x: 64, y: H - 32 };
const LINK_CHIP = { x: 196, y: 26 };
const SHEET_TOP = 130;
const TILE = 66;
const tilePos = (i: number) => ({ x: 12 + (i % 3) * (TILE + 6), y: SHEET_TOP + 48 + Math.floor(i / 3) * (TILE + 6) });
const PICK = 4; // 가운데 사진을 고름
const SHEET_ADD = { x: 204, y: SHEET_TOP + 22 };
const POPUP = { x: 16, y: 120, w: W - 32, h: 170 };
const POPUP_ADD = { x: POPUP.x + POPUP.w * 0.75, y: POPUP.y + POPUP.h - 26 };
const LINK = "https://shop.com/products/1234";

type Kind = "album" | "link";

/** 처음 "앨범에서 선택"·"링크로 추가"를 누르면: 몇 초짜리 시연 → [확인했어요] (누르면 실제 앨범·링크 입력) */
export function AddDemo({ kind, onDone }: { kind: Kind | null; onDone: () => void }) {
  const { top, bottom } = useSafeAreaInsets();
  const [round, setRound] = useState(0);
  const [ended, setEnded] = useState(false);
  const end = useCallback(() => setEnded(true), []); // 매번 새 함수면 시연이 처음부터 다시 돎
  return (
    <Modal visible={!!kind} animationType="slide" presentationStyle="fullScreen" onRequestClose={onDone}>
      <View style={[s.demoScreen, { paddingTop: top + space.lg, paddingBottom: bottom + space.lg }]}>
        <View style={{ gap: space.xs }}>
          <Text style={font.title}>{kind === "link" ? "링크로 옷 추가하기" : "앨범에서 옷 추가하기"}</Text>
          <Text style={[font.body, { color: color.grey600 }]}>
            {kind === "link" ? "쇼핑몰 상품 링크를 붙여넣으면 사진과 이름을 가져와요" : "옷 사진을 고르면 배경을 지우고 옷장에 걸어둬요"}
          </Text>
        </View>
        <View style={s.phoneWrap}>
          {kind && <Phone key={`${kind}-${round}`} kind={kind} onEnd={end} />}
        </View>
        <View style={{ gap: space.md, opacity: ended ? 1 : 0.4 }}>
          <View style={{ flexDirection: "row" }}>
            <Button label="확인했어요" onPress={onDone} disabled={!ended} />
          </View>
          <Pressable
            onPress={() => {
              setEnded(false);
              setRound((r) => r + 1);
            }}
            hitSlop={8}
            style={{ alignSelf: "center" }}
            accessibilityRole="button"
          >
            <Text style={[font.caption, { textDecorationLine: "underline" }]}>다시 보기</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function Phone({ kind, onEnd }: { kind: Kind; onEnd: () => void }) {
  // phase: 0 옷장 · 1 시트/팝업 열림 · 2 사진 고름(앨범)/링크 다 적힘 · 3 사진 가져오는 중(링크) · 4 옷장에 스켈레톤 · 5 옷걸이에 걸림
  const [phase, setPhase] = useState(0);
  const [typed, setTyped] = useState("");
  const [finger] = useState(() => new Animated.ValueXY({ x: W / 2, y: H + 40 }));
  const [press] = useState(() => new Animated.Value(1));

  useEffect(() => {
    const go = (p: { x: number; y: number }, ms = 550) =>
      Animated.timing(finger, { toValue: { x: p.x - 8, y: p.y - 4 }, duration: ms, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
    const tap = Animated.sequence([
      Animated.timing(press, { toValue: 0.8, duration: 120, useNativeDriver: true }),
      Animated.timing(press, { toValue: 1, duration: 140, useNativeDriver: true }),
    ]);
    const timers: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, f: () => void) => timers.push(setTimeout(f, ms));
    const away = { x: W + 40, y: H - 60 };

    if (kind === "album") {
      Animated.sequence([Animated.delay(500), go(ALBUM_BTN), tap]).start();
      at(1500, () => setPhase(1));
      at(2000, () => Animated.sequence([go({ x: tilePos(PICK).x + TILE / 2, y: tilePos(PICK).y + TILE / 2 }), tap]).start());
      at(2900, () => setPhase(2));
      at(3200, () => Animated.sequence([go(SHEET_ADD, 450), tap, go(away, 400)]).start());
      at(4000, () => setPhase(4));
      at(5500, () => setPhase(5));
      at(6400, onEnd);
    } else {
      Animated.sequence([Animated.delay(500), go(LINK_CHIP), tap, go(away, 450)]).start();
      at(1400, () => setPhase(1));
      // 링크가 한 글자씩
      for (let i = 1; i <= LINK.length; i++) at(1700 + i * 38, () => setTyped(LINK.slice(0, i)));
      const typedAt = 1700 + LINK.length * 38;
      at(typedAt + 150, () => Animated.sequence([go(POPUP_ADD, 450), tap, go(away, 400)]).start());
      at(typedAt + 800, () => setPhase(3));
      at(typedAt + 1900, () => setPhase(2)); // 가져온 사진 보여줌
      at(typedAt + 2600, () => setPhase(4));
      at(typedAt + 3900, () => setPhase(5));
      at(typedAt + 4700, onEnd);
    }
    return () => timers.forEach(clearTimeout);
  }, [kind, finger, press, onEnd]);

  return (
    <View style={s.phone}>
      {/* 미니 옷장 */}
      <Text style={s.miniTitle}>옷장</Text>
      <View style={[s.miniChip, { left: LINK_CHIP.x - 34, top: LINK_CHIP.y - 11 }]}><Text style={s.miniChipText}>링크로 추가</Text></View>
      <View style={[s.rod, { top: GRID_Y + 6 }]} />
      <MiniCell i={0} tint="#3F4A63" />
      <MiniCell i={1} tint="#C9B79C" />
      {phase >= 4 && <NewCell hung={phase >= 5} />}
      <View style={s.miniButtons}>
        <View style={[s.miniBtn, s.miniBtnSecondary]}><Text style={s.miniBtnText}>앨범에서 선택</Text></View>
        <View style={[s.miniBtn, { backgroundColor: color.primary }]}><Text style={[s.miniBtnText, { color: "#FFFFFF" }]}>촬영하기</Text></View>
      </View>

      {/* 앨범 시트 */}
      {kind === "album" && phase >= 1 && phase < 4 && <AlbumSheet picked={phase >= 2} />}
      {/* 링크 팝업 */}
      {kind === "link" && phase >= 1 && phase < 4 && <LinkPopup typed={typed} loading={phase === 3} fetched={phase === 2} />}

      {/* 손가락 */}
      <Animated.View pointerEvents="none" style={[s.demoFinger, { transform: [...finger.getTranslateTransform(), { scale: press }] }]}>
        <SymbolView name="hand.point.up.left.fill" tintColor={color.text} size={30} />
      </Animated.View>
    </View>
  );
}

function MiniCell({ i, tint }: { i: number; tint: string }) {
  return (
    <View style={[s.cell, { left: cellX(i), top: GRID_Y }]}>
      <SymbolView name="hanger" tintColor={color.grey400} size={18} />
      <SymbolView name="tshirt.fill" tintColor={tint} size={34} />
    </View>
  );
}

/** 새 옷 칸: 스켈레톤(깜빡임) → 옷이 톡 나타나 걸리며 흔들 */
function NewCell({ hung }: { hung: boolean }) {
  const [blink] = useState(() => new Animated.Value(0.4));
  const [pop] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (hung) {
      Animated.spring(pop, { toValue: 1, useNativeDriver: true, speed: 14, bounciness: 12 }).start();
      return;
    }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(blink, { toValue: 1, duration: 500, useNativeDriver: true }),
      Animated.timing(blink, { toValue: 0.4, duration: 500, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [hung, blink, pop]);
  return (
    <View style={[s.cell, { left: cellX(2), top: GRID_Y }]}>
      {hung ? (
        <Animated.View style={{ alignItems: "center", transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }, { rotate: pop.interpolate({ inputRange: [0, 0.5, 1], outputRange: ["-8deg", "6deg", "0deg"] }) }] }}>
          <SymbolView name="hanger" tintColor={color.grey400} size={18} />
          <View style={s.shadowed}><SymbolView name="tshirt.fill" tintColor="#FFFFFF" size={34} /></View>
        </Animated.View>
      ) : (
        <Animated.View style={[s.skeleton, { opacity: blink }]} />
      )}
    </View>
  );
}

function AlbumSheet({ picked }: { picked: boolean }) {
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(t, { toValue: 1, duration: 380, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [t]);
  const TILES = ["#D8C9B6", "#B9C4CC", "#E3D5C8", "#C5CBBE", "#D9CBB8", "#CDBFD1", "#BFC9C2", "#E0CDB9", "#C9D2DB"];
  return (
    <Animated.View style={[s.sheet, { transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [H - SHEET_TOP, 0] }) }] }]}>
      <View style={s.sheetHead}>
        <Text style={s.sheetTitle}>최근 항목</Text>
        <Text style={[s.sheetAdd, picked && { color: "#0A84FF" }]}>추가</Text>
      </View>
      {TILES.map((c, i) => {
        const p = tilePos(i);
        return (
          <View key={i} style={[s.tile, { left: p.x, top: p.y - SHEET_TOP, backgroundColor: c }]}>
            {i === PICK && <SymbolView name="tshirt.fill" tintColor="#FFFFFF" size={34} />}
            {i === PICK && picked && (
              <View style={s.check}><SymbolView name="checkmark" tintColor="#FFFFFF" size={10} weight="bold" /></View>
            )}
          </View>
        );
      })}
    </Animated.View>
  );
}

function LinkPopup({ typed, loading, fetched }: { typed: string; loading: boolean; fetched: boolean }) {
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.spring(t, { toValue: 1, useNativeDriver: true, speed: 16, bounciness: 6 }).start();
  }, [t]);
  return (
    <View style={s.dim}>
      <Animated.View style={[s.popup, { opacity: t, transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }] }]}>
        <Text style={s.popupTitle}>링크로 추가</Text>
        {loading ? (
          <View style={s.popupBody}><ActivityIndicator color={color.grey500} /><Text style={s.miniCaption}>사진 가져오는 중…</Text></View>
        ) : fetched ? (
          <View style={s.popupBody}><View style={[s.fetched, s.shadowed]}><SymbolView name="tshirt.fill" tintColor="#FFFFFF" size={40} /></View></View>
        ) : (
          <View style={s.input}><Text style={s.inputText} numberOfLines={1}>{typed || " "}<Text style={{ color: "#0A84FF" }}>|</Text></Text></View>
        )}
        <View style={s.popupButtons}>
          <Text style={s.popupBtn}>취소</Text>
          <Text style={[s.popupBtn, { fontWeight: "700" }]}>추가</Text>
        </View>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  // 안내 카드
  card: { padding: space.lg, borderRadius: radius.lg, backgroundColor: color.primary, gap: space.md },
  cardHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  cardCount: { fontSize: 13, fontWeight: "700", color: "rgba(255,255,255,0.6)" },
  cardSkip: { fontSize: 13, fontWeight: "600", color: "rgba(255,255,255,0.7)" },
  cardText: { fontSize: 17, fontWeight: "700", lineHeight: 24, letterSpacing: -0.3, color: "#FFFFFF" },
  cardActions: { flexDirection: "row", justifyContent: "flex-end" },
  cardNext: { paddingHorizontal: space.lg, paddingVertical: 10, borderRadius: radius.pill, backgroundColor: "#FFFFFF" },
  cardNextText: { fontSize: 15, fontWeight: "700", color: color.text },
  ring: { position: "absolute", top: -4, left: -4, right: -4, bottom: -4, borderWidth: 2.5, borderColor: "#0A84FF" },
  tapDemo: { alignItems: "center", paddingTop: space.sm, paddingBottom: space.xl }, // 손가락이 아래 [다음]과 안 겹치게
  fakeBtn: { paddingHorizontal: space.xl, paddingVertical: 12, borderRadius: radius.md, backgroundColor: "#FFFFFF22", borderWidth: 1, borderColor: "#FFFFFF55" },
  // 손가락은 버튼 오른쪽 아래 모서리에서 옆으로 다가와 톡 (아래로는 거의 안 내려가서 [다음]과 안 겹침)
  finger: { position: "absolute", right: "26%", bottom: space.xl - 14 },

  // 시연
  demoScreen: { flex: 1, backgroundColor: color.bg, paddingHorizontal: space.xl, gap: space.xl },
  phoneWrap: { flex: 1, alignItems: "center", justifyContent: "center" },
  phone: { width: W, height: H, borderRadius: 28, borderWidth: 6, borderColor: color.grey800, backgroundColor: color.bg, overflow: "hidden" },
  miniTitle: { position: "absolute", left: 12, top: 14, fontSize: 18, fontWeight: "700", color: color.text },
  miniChip: { position: "absolute", width: 68, height: 22, borderRadius: 11, backgroundColor: color.grey100, alignItems: "center", justifyContent: "center" },
  miniChipText: { fontSize: 10, fontWeight: "600", color: color.grey800 },
  rod: { position: "absolute", left: 6, right: 6, height: 3, borderRadius: 2, backgroundColor: color.grey200 },
  cell: { position: "absolute", width: CELL, height: CELL + 16, alignItems: "center" },
  skeleton: { marginTop: 14, width: CELL - 8, height: CELL - 8, borderRadius: radius.sm, backgroundColor: color.grey200 },
  shadowed: { shadowColor: "#000", shadowOpacity: 0.15, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
  miniButtons: { position: "absolute", left: 12, right: 12, bottom: 12, flexDirection: "row", gap: 8 },
  miniBtn: { flex: 1, height: 40, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  miniBtnSecondary: { backgroundColor: color.grey100 },
  miniBtnText: { fontSize: 12, fontWeight: "700", color: color.text },
  miniCaption: { fontSize: 11, color: color.grey500 },
  demoFinger: { position: "absolute", left: 0, top: 0 },
  sheet: { position: "absolute", left: 0, right: 0, top: SHEET_TOP, bottom: 0, borderTopLeftRadius: 16, borderTopRightRadius: 16, backgroundColor: "#FFFFFF", shadowColor: "#000", shadowOpacity: 0.15, shadowRadius: 10 },
  sheetHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 14, height: 44 },
  sheetTitle: { fontSize: 13, fontWeight: "700", color: color.text },
  sheetAdd: { fontSize: 13, fontWeight: "700", color: color.grey400 },
  tile: { position: "absolute", width: TILE, height: TILE, borderRadius: 4, alignItems: "center", justifyContent: "center" },
  check: { position: "absolute", right: 4, bottom: 4, width: 16, height: 16, borderRadius: 8, backgroundColor: "#0A84FF", borderWidth: 1.5, borderColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  dim: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.25)" },
  popup: { position: "absolute", left: POPUP.x, top: POPUP.y, width: POPUP.w, height: POPUP.h, borderRadius: 14, backgroundColor: "#F2F2F2", padding: 12, gap: 10 },
  popupTitle: { fontSize: 14, fontWeight: "700", color: color.text, textAlign: "center" },
  popupBody: { flex: 1, alignItems: "center", justifyContent: "center", gap: 6 },
  fetched: { width: 70, height: 70, borderRadius: 8, backgroundColor: "#D9CBB8", alignItems: "center", justifyContent: "center" },
  input: { height: 30, borderRadius: 6, backgroundColor: "#FFFFFF", justifyContent: "center", paddingHorizontal: 8, marginTop: 8 },
  inputText: { fontSize: 11, color: color.text },
  popupButtons: { position: "absolute", left: 12, right: 12, bottom: 10, flexDirection: "row", justifyContent: "space-around" },
  popupBtn: { fontSize: 14, color: "#0A84FF" },
});
