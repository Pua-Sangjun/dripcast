import { memo, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { AccessibilityInfo, Animated, Easing, Image, StyleSheet, Text, View } from "react-native";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import type { Season } from "../lib/season";
import { space } from "./theme";
import {
  BEACH, DUNES, FALLING, GRASS_BASE, HILLS, HUMPS, MEADOW, PILE_GROUND, PILE_GROUND_H, PILE_GROUND_LIFT, SCENE_H, SNOW,
  beachLayout, buildPile, drawnHeight, grassAt, meadowLayout, pick, snowAt, type Ellipse, type Kind, type PilePiece,
} from "./seasonScenes";

// 옷장 맨 아래 계절 바닥 그리기. 무엇을 어디에 놓을지는 seasonScenes.ts가 계산 (같은 계산으로 scripts/season-preview.mts에서 미리 봄)
// 봄: 연두 잔디 + 흩뿌려진 벚꽃잎 / 여름: 바다·파도·모래 / 가을: 수북한 낙엽 더미 / 겨울: 소복한 눈. 봄·가을·겨울은 위에서 조각이 떨어져 내려앉음

const GINKGO = require("../../assets/images/ginkgo.png");

function PieceView({ kind, size }: { kind: Kind; size: number }) {
  if ("ginkgo" in kind) return <Image source={GINKGO} style={{ width: size * 1.1, height: size * 1.1 }} />;
  if ("emoji" in kind) return <Text style={{ fontSize: size, lineHeight: size * 1.2 }}>{kind.emoji}</Text>;
  return <SymbolView name={kind.symbol as SymbolViewProps["name"]} tintColor={kind.color} size={size * (kind.scale ?? 1)} />;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** 아래 절반이 잘린 타원(언덕): 지름 2b인 원을 옆으로 늘림. inset만큼 안쪽으로 줄여 그림 (상자 overflow hidden 안에서 씀) */
function EllipseView({ m, w, color, inset = 0 }: { m: Ellipse; w: number; color: string; inset?: number }) {
  const r = m.b - inset;
  return (
    <View
      style={{
        position: "absolute", bottom: m.h - m.b - r, left: m.cx * w - r, width: 2 * r, height: 2 * r, borderRadius: r,
        backgroundColor: color, transform: [{ scaleX: (m.a * w - inset) / r }],
      }}
    />
  );
}

// ---------- 가을: 쌓인 더미 (움직이지 않음) ----------
/** 더미 한 층. memo라서 옷장 화면이 다시 그려져도(새로고침 등) 조각 100여 개를 다시 그리지 않음 */
const PileLayer = memo(function PileLayer({ pieces }: { pieces: PilePiece[] }) {
  return pieces.map((p, n) => (
    <View key={n} style={{ position: "absolute", left: `${p.x * 100}%`, bottom: p.bottom, marginLeft: -p.size / 2, transform: [{ rotate: `${p.rotate}deg` }] }}>
      <PieceView kind={p.kind} size={p.size} />
    </View>
  ));
});

/** 더미 속 그늘: 틈으로 흰 배경 대신 더미 속이 보이게. 바닥에서 조금 띄워 맨 아래에 띠로 드러나지 않게 */
const PileShadow = memo(function PileShadow({ w }: { w: number }) {
  const h = PILE_GROUND_H - PILE_GROUND_LIFT;
  return (
    <View style={[StyleSheet.absoluteFill, { bottom: PILE_GROUND_LIFT, overflow: "hidden" }]}>
      <EllipseView m={{ cx: 0.5, a: 0.5, b: PILE_GROUND_H, h }} w={w} color={PILE_GROUND} />
    </View>
  );
});

// ---------- 떨어지는 잎 ----------
/** 지금 보고 있는 화면: 옷장 스크롤 위치(y)와 화면 높이(h). 옷장 화면이 스크롤할 때마다 갱신 */
export type Viewport = { y: number; h: number };

const FALL_SPEED = 150; // 초당 떨어지는 거리(pt). 멀리서 떨어질수록 오래
const KEEP = 30; // 묻혀서 남는 잎 최대 수 (넘으면 가장 오래된 잎부터 스르르 사라짐)
// 옷장을 열거나 새로고침할 때 한꺼번에 떨어지는 조각 수. 이것만 떨어지고 멈춤
// (끝없이 떨어지게 하면 옷장을 보는 내내 계산이 돌아서, 열 때 잠깐만)
// 봄은 쌓이지 않고 흩날리는 느낌이라 많이, 4초쯤에 걸쳐 (가을·겨울은 몇 장이 내려앉음)
const BURST: Record<Season, number> = { spring: 22, summer: 0, autumn: 4, winter: 4 };
const RAIN: Partial<Record<Season, boolean>> = { spring: true }; // 내려앉지 않고 화면 아래까지 날리다 흐려짐
const SWAY_IN = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];
const swayOut = (a: number) => [0, a, 0, -a, 0, a, 0, -a, 0]; // 떨어지는 동안 좌우 두 번 왕복

// 위치는 모두 더미 상자 맨 위 기준(위쪽이 음수). start = 그때 보던 화면 맨 위, end = 내려앉을 자리(또는 화면 맨 아래)
// lands = 더미에 묻힘(남음) / 아니면 더미가 화면에 없을 때라 화면 아래까지 떨어지다 흐려짐
// still = "동작 줄이기": 떨어지지 않고 내려앉을 자리에서 스르르 나타남. o = 오래된 잎을 치울 때 투명도
type Leaf = { id: number; x: number; size: number; kind: Kind; start: number; end: number; lands: boolean; sway: number; spin: number; still: boolean; t: Animated.Value; o: Animated.Value };

function FallingLeaves({ season, active, burstKey, surface, viewport, pileY }: {
  season: Season; active: boolean; burstKey: number; surface: (x: number) => number;
  viewport?: RefObject<Viewport>; pileY: RefObject<number>;
}) {
  const [leaves, setLeaves] = useState<Leaf[]>([]);

  useEffect(() => {
    if (!active) return;
    let alive = true;
    const timers: ReturnType<typeof setTimeout>[] = [];
    let id = 0;
    const cfg = FALLING[season];
    const kept: Leaf[] = [];

    const drop = (still: boolean) => {
      if (!alive) return;
      const v = viewport?.current;
      const start = v ? v.y - pileY.current : -300; // 지금 화면 맨 위 (더미 기준)
      const screenBottom = v && v.h ? start + v.h : Infinity;
      const x = rand(0.08, 0.92);
      const size = rand(...cfg.size) + 4;
      const kind = pick(cfg.kinds, Math.random());
      const h = drawnHeight(kind, size);
      const rest = SCENE_H[season] - surface(x) - h * 0.4; // 윗면보다 조금 아래: 아래쪽 60%가 앞층 조각에 가려 묻힘
      const lands = !RAIN[season] && rest <= screenBottom; // 더미가 화면에 보일 때만 묻힘
      if (still && !lands) return; // 동작 줄이기: 화면을 가로지르는 움직임은 없음
      const leaf: Leaf = {
        id: id++, x, size, kind,
        start: Math.min(start, rest) - h * 1.5,
        end: lands || screenBottom === Infinity ? rest : screenBottom,
        lands,
        sway: rand(10, 22) * (Math.random() < 0.5 ? -1 : 1),
        spin: rand(120, 300) * (Math.random() < 0.5 ? -1 : 1),
        still,
        t: new Animated.Value(still ? 1 : 0),
        o: new Animated.Value(1),
      };
      setLeaves((cur) => [...cur, leaf]);
      const remove = () => alive && setLeaves((cur) => cur.filter((l) => l.id !== leaf.id));
      if (lands) {
        kept.push(leaf);
        if (kept.length > KEEP) {
          const old = kept.shift()!;
          Animated.timing(old.o, { toValue: 0, duration: 900, useNativeDriver: true })
            .start(() => alive && setLeaves((cur) => cur.filter((l) => l.id !== old.id)));
        }
      }
      // 거리에 비례해 3~7초. 네이티브 드라이버: 움직임 계산을 화면 스레드에서 해서 JS가 매 프레임 일하지 않음
      const fall = Math.min(7000, Math.max(3000, ((leaf.end - leaf.start) / FALL_SPEED) * 1000));
      Animated.timing(leaf.t, still
        ? { toValue: 1.15, duration: 1500, easing: Easing.linear, useNativeDriver: true }
        : { toValue: 1, duration: fall, easing: Easing.linear, useNativeDriver: true })
        .start(() => !lands && remove()); // 묻히지 않은 잎은 끝나면 치움
    };

    AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then((still) => {
      if (!alive) return;
      // 열거나 새로고침할 때 몇 장만 떨어지고 끝
      const n = BURST[season];
      for (let i = 0; i < n; i++) timers.push(setTimeout(() => drop(still), i * (n > 8 ? rand(120, 240) : rand(150, 350))));
    });
    return () => {
      alive = false;
      timers.forEach(clearTimeout);
      setLeaves([]);
    };
  }, [season, active, burstKey, surface, viewport, pileY]);

  return leaves.map((l) => <LeafView key={l.id} leaf={l} />);
}

/** 잎 하나. memo라서 새 잎이 생겨도 이미 있는 잎은 다시 그리지 않음 (애니메이션 설정을 매번 새로 만들지 않게) */
const LeafView = memo(function LeafView({ leaf: l }: { leaf: Leaf }) {
  const h = drawnHeight(l.kind, l.size);
  const fade = l.lands ? [1, 1] : [1, 0]; // 묻히지 않는 잎은 화면 아래에서 흐려짐
  const appear = l.still
    ? l.t.interpolate({ inputRange: [1, 1.15], outputRange: [0, 1], extrapolate: "clamp" })
    : l.t.interpolate({ inputRange: [0, 0.05, 0.85, 1], outputRange: [0, 1, fade[0], fade[1]], extrapolate: "clamp" });
  return (
    <Animated.View
      style={{
        position: "absolute",
        top: l.start,
        left: `${l.x * 100}%`,
        marginLeft: -l.size / 2,
        opacity: Animated.multiply(appear, l.o),
        transform: [
          { translateY: l.t.interpolate({ inputRange: [0, 1], outputRange: [0, l.end - l.start], extrapolate: "clamp" }) },
          { translateX: l.t.interpolate({ inputRange: SWAY_IN, outputRange: swayOut(l.sway), extrapolate: "clamp" }) },
          { rotate: l.t.interpolate({ inputRange: [0, 1], outputRange: ["0deg", `${l.spin}deg`], extrapolate: "clamp" }) },
        ],
      }}
    >
      <View style={{ height: h }}>
        <PieceView kind={l.kind} size={l.size} />
      </View>
    </Animated.View>
  );
});

/**
 * 옷장 맨 아래 계절 바닥 + 지금 보는 화면 맨 위에서 떨어지는 조각(봄·가을·겨울).
 * 바닥이 화면에 보이면 조각이 그 위에 내려앉고(가을·겨울은 앞쪽 그림을 나중에 그려 반쯤 묻힘), 안 보이면 화면 아래까지 떨어지다 흐려짐.
 * active = 옷장 탭을 보고 있을 때만, burstKey가 바뀌면(열기·새로고침) 한꺼번에 몇 장
 */
export function SeasonalPile({ season, active = true, burstKey = 0, viewport }: {
  season: Season; active?: boolean; burstKey?: number; viewport?: RefObject<Viewport>;
}) {
  const pile = useMemo(() => (season === "autumn" ? buildPile() : null), [season]);
  const pileY = useRef(0); // 옷장 안에서 바닥 상자가 시작하는 위치 (스크롤 내용 기준)
  const [w, setW] = useState(0); // 언덕·타원을 pt로 그리려면 실제 폭이 필요
  const fall = (surface: (x: number) => number) => (
    <FallingLeaves season={season} active={active} burstKey={burstKey} surface={surface} viewport={viewport} pileY={pileY} />
  );

  return (
    <View
      pointerEvents="none" // 조각은 상자 위로(화면 맨 위까지) 넘쳐서 그려짐. 터치는 통과
      onLayout={(e) => {
        pileY.current = e.nativeEvent.layout.y;
        setW(e.nativeEvent.layout.width);
      }}
      // 옷장 내용의 좌우·아래 여백(24)을 넘어 화면 끝까지: 바닥이 네모로 떠 보이지 않게 (옷장 봉과 같은 방식)
      style={{ height: SCENE_H[season], marginHorizontal: -space.xl, marginBottom: -space.xl }}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      {!!w && (season === "spring" ? (
        // 벚꽃잎은 수북이 쌓이지 않고 잔디 위에 흩어짐 → 잔디를 먼저, 떨어진 꽃잎은 그 위에 살포시
        <>
          <Meadow w={w} />
          {fall((x) => grassAt(x).top + 4)}
        </>
      ) : season === "summer" ? (
        <Beach w={w} active={active} />
      ) : season === "winter" ? (
        // 눈 더미를 나중에 그려서 내려앉은 눈꽃 아래쪽이 묻힘
        <>
          {fall(snowAt)}
          <SnowBank w={w} />
        </>
      ) : pile && (
        <>
          <PileShadow w={w} />
          <PileLayer pieces={pile.back} />
          {fall(pile.surface)}
          <PileLayer pieces={pile.front} />
        </>
      ))}
    </View>
  );
}

// ---------- 봄: 연두 잔디 + 흩뿌려진 벚꽃잎 ----------
const Meadow = memo(function Meadow({ w }: { w: number }) {
  const { blades, petals } = useMemo(() => meadowLayout(w), [w]);
  return (
    <>
      <View style={[StyleSheet.absoluteFill, { overflow: "hidden" }]}>
        {HILLS.filter((m) => m.layer === 0).map((m, n) => <EllipseView key={`b${n}`} m={m} w={w} color={MEADOW.back} />)}
        {HILLS.filter((m) => m.layer === 1).map((m, n) => <EllipseView key={`f${n}`} m={m} w={w} color={MEADOW.front} />)}
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: GRASS_BASE, backgroundColor: MEADOW.front }} />
      </View>
      {/* 풀잎: 윗선을 따라 세운 가는 잎 (아래쪽 기준으로 기울임) */}
      {blades.map((b, n) => (
        <View
          key={n}
          style={{
            position: "absolute", left: b.x * w - 0.8, bottom: b.bottom, width: 1.6, height: b.h, borderRadius: 1,
            backgroundColor: b.color, transformOrigin: "bottom", transform: [{ rotate: `${b.rotate}deg` }],
          }}
        />
      ))}
      {petals.map((p, n) => (
        <View key={n} style={{ position: "absolute", left: p.x * w - p.size / 2, bottom: p.bottom, transform: [{ rotate: `${p.rotate}deg` }] }}>
          {p.blossom
            ? <Text style={{ fontSize: p.size, lineHeight: p.size * 1.2 }}>🌸</Text>
            : <SymbolView name="leaf.fill" tintColor={p.color} size={p.size} />}
        </View>
      ))}
    </>
  );
});

// ---------- 여름: 바다 + 파도 거품 + 모래 ----------
const Beach = memo(function Beach({ w, active }: { w: number; active: boolean }) {
  const { grains, props } = useMemo(() => beachLayout(), []);

  // 파도: 거품 띠가 3초에 한 번 살짝 밀려왔다 빠짐. 네이티브 드라이버라 JS는 일하지 않고,
  // 옷장을 보고 있을 때만 움직이며 "동작 줄이기"면 멈춰 있음
  const [wave] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!active) return;
    let loop: Animated.CompositeAnimation | null = null;
    AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then((still) => {
      if (still) return;
      const ease = Easing.inOut(Easing.sin);
      loop = Animated.loop(Animated.sequence([
        Animated.timing(wave, { toValue: 1, duration: 1500, easing: ease, useNativeDriver: true }),
        Animated.timing(wave, { toValue: 0, duration: 1500, easing: ease, useNativeDriver: true }),
      ]));
      loop.start();
    });
    return () => loop?.stop();
  }, [active, wave]);
  const foamY = wave.interpolate({ inputRange: [0, 1], outputRange: [0, -3] }); // 위로 3pt = 밀려옴

  return (
    <>
      <View style={[StyleSheet.absoluteFill, { overflow: "hidden" }]}>
        {/* 바다: 수평선 쪽은 진하게, 모래 쪽은 연하게 */}
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: BEACH.seaTop, backgroundColor: BEACH.seaNear }} />
        <View style={{ position: "absolute", left: 0, right: 0, bottom: BEACH.seaTop - 12, height: 12, backgroundColor: BEACH.seaFar }} />
        {/* 파도 거품: 모래 언덕과 같은 모양을 조금 더 높게 흰색으로 깔고 위아래로 움직임 → 모래 가장자리에 흰 띠 */}
        <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateY: foamY }] }]}>
          {DUNES.map((d, n) => <EllipseView key={n} m={{ ...d, h: d.h + BEACH.foam }} w={w} color="#FFFFFF" />)}
          <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: BEACH.base + BEACH.foam, backgroundColor: "#FFFFFF" }} />
        </Animated.View>
        {DUNES.map((d, n) => <EllipseView key={n} m={d} w={w} color={d.color} />)}
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: BEACH.base, backgroundColor: DUNES[1].color }} />
        {grains.map((g, n) => (
          <View key={n} style={{ position: "absolute", left: g.x * w - g.r, bottom: g.y, width: g.r * 2, height: g.r * 2, borderRadius: g.r, backgroundColor: BEACH.grain, opacity: g.o }} />
        ))}
      </View>
      {props.map((p, n) => (
        <View key={n} style={{ position: "absolute", left: p.x * w - p.size / 2, bottom: p.bottom, transform: [{ rotate: `${p.rotate}deg` }] }}>
          {p.kind === "shell" ? (
            <Text style={{ fontSize: p.size, lineHeight: p.size * 1.15 }}>🐚</Text>
          ) : p.kind === "star" ? (
            <SymbolView name="star.fill" tintColor={p.color} size={p.size} />
          ) : (
            <View style={{ width: p.size, height: p.size * 0.65, borderRadius: p.size, backgroundColor: p.color }} />
          )}
        </View>
      ))}
    </>
  );
});

// ---------- 겨울: 소복한 눈 ----------
const SnowBank = memo(function SnowBank({ w }: { w: number }) {
  return (
    <View style={[StyleSheet.absoluteFill, { overflow: "hidden" }]}>
      {/* 1) 모든 언덕을 윤곽색으로 → 2) 모든 언덕을 조금 안쪽으로 몸통색: 겹친 언덕 사이엔 선이 없고 바깥 윤곽만 남음 */}
      {HUMPS.map((m, n) => <EllipseView key={`e${n}`} m={m} w={w} color={SNOW.edge} />)}
      {HUMPS.map((m, n) => <EllipseView key={`b${n}`} m={m} w={w} color={SNOW.body} inset={SNOW.rim} />)}
      {/* 3) 아래쪽 그늘: 낮고 넓은 언덕 모양으로 아래만 푸르게 */}
      {HUMPS.map((m, n) => (
        <EllipseView key={`s${n}`} m={{ ...m, h: m.h * SNOW.shadeRatio, b: m.b * SNOW.shadeRatio }} w={w} color={SNOW.shade} />
      ))}
    </View>
  );
});
