import { memo, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { AccessibilityInfo, Animated, Easing, Image, Text, View } from "react-native";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import type { Season } from "../lib/season";

// 계절 조각: 옷장 맨 아래에 수북이 쌓인 더미 + 지금 보는 화면 맨 위에서 떨어져 더미 속에 묻히는 잎
// 조각 종류: 기본 아이콘(SF Symbol) / 이모지(단풍잎·낙엽) / 은행잎 그림 (기본 아이콘에 은행·단풍 모양이 없음)
type Kind =
  | { symbol: SymbolViewProps["name"]; color: string }
  | { emoji: string }
  | { ginkgo: true };

const GINKGO = require("../../assets/images/ginkgo.png");

// 같은 종류를 여러 번 넣어서 비율을 정함 (가을: 은행 2 : 단풍 2 : 낙엽 1, 그림체가 맞게 이모지·그림만)
const PIECES: Record<Season, { kinds: Kind[]; size: [number, number] }> = {
  spring: { kinds: [{ symbol: "leaf.fill", color: "#F2B8C6" }, { symbol: "leaf.fill", color: "#F7CFD8" }], size: [10, 14] }, // 벚꽃잎
  summer: { kinds: [{ symbol: "sparkle", color: "#F3D27A" }, { symbol: "sparkle", color: "#F7E2A3" }], size: [10, 14] }, // 햇살 반짝임
  autumn: { kinds: [{ ginkgo: true }, { ginkgo: true }, { emoji: "🍁" }, { emoji: "🍁" }, { emoji: "🍂" }], size: [14, 20] },
  winter: { kinds: [{ symbol: "snowflake", color: "#A9BBD3" }, { symbol: "snowflake", color: "#C3D0E2" }], size: [10, 16] }, // 눈송이
};

/** 조각이 실제로 차지하는 높이 (이모지는 줄 높이, 은행잎 그림은 1.1배) */
const drawnHeight = (kind: Kind, size: number) => ("emoji" in kind ? size * 1.2 : "ginkgo" in kind ? size * 1.1 : size);

function PieceView({ kind, size }: { kind: Kind; size: number }) {
  if ("ginkgo" in kind) return <Image source={GINKGO} style={{ width: size * 1.1, height: size * 1.1 }} />;
  if ("emoji" in kind) return <Text style={{ fontSize: size, lineHeight: size * 1.2 }}>{kind.emoji}</Text>;
  return <SymbolView name={kind.symbol} tintColor={kind.color} size={size} />;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(list: T[], r: number) => list[Math.floor(r * list.length)];

// ---------- 쌓인 더미 (움직이지 않음) ----------
const PILE_H = 110;
const PILE_COUNT: Record<Season, number> = { spring: 100, summer: 30, autumn: 130, winter: 110 }; // 많을수록 처음 그릴 때 무거움
const SEASON_SEED: Record<Season, number> = { spring: 3, summer: 7, autumn: 11, winter: 13 };
const BINS = 50; // 가로를 나눈 칸 (칸마다 더미 윗면 높이를 기록)
const FRONT_BAND = 26; // 윗면에서 이만큼 안쪽까지의 조각은 앞층: 떨어진 잎보다 나중에 그려서 잎이 그 아래 묻힘

/** x(0~1) 위치에서 더미 높이: 가운데가 높고 양옆으로 갈수록 낮지만 바닥은 끝까지 덮임 */
const moundAt = (x: number) => PILE_H * (0.18 + 0.82 * Math.pow(1 - Math.pow(2 * x - 1, 2), 0.9));

/** 같은 씨앗이면 항상 같은 숫자열 (볼 때마다 모양이 바뀌면 산만해서 계절별로 고정) */
function seeded(seed: number) {
  let t = seed * 2654435761;
  return () => {
    t = (t + 0x6d2b79f5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

type PilePiece = { x: number; bottom: number; size: number; kind: Kind; rotate: string };
const binOf = (x: number) => Math.min(BINS - 1, Math.max(0, Math.floor(x * BINS)));

/** 계절별로 항상 같은 더미. 뒷층(back)·앞층(front)으로 나누고, 가로 위치별 실제 윗면 높이(surface)도 같이 */
function buildPile(season: Season) {
  const cfg = PIECES[season];
  const rnd = seeded(SEASON_SEED[season]);
  const pieces: PilePiece[] = Array.from({ length: PILE_COUNT[season] }, () => {
    const x = rnd();
    const size = cfg.size[1] + rnd() * 10; // 바닥 조각은 떨어지는 것보다 크게: 겹쳐야 수북해 보임
    return {
      x,
      bottom: Math.sqrt(rnd()) * Math.max(0, moundAt(x) - size * 0.7), // 더미 모양 안을 고르게, 윗선까지 채움
      size,
      kind: pick(cfg.kinds, rnd()),
      rotate: `${Math.round(rnd() * 360)}deg`,
    };
  }).sort((a, b) => b.bottom - a.bottom); // 위에 있는 것부터 그려서 아래(앞쪽) 조각이 덮게 → 쌓인 깊이감

  // 칸마다 가장 높은 조각 윗면 (조각 폭만큼 옆 칸에도 걸침, 화면 폭 약 390pt 기준)
  const top = new Array<number>(BINS).fill(0);
  for (const p of pieces) {
    const h = p.bottom + drawnHeight(p.kind, p.size);
    const half = p.size / 2 / 390;
    for (let b = binOf(p.x - half); b <= binOf(p.x + half); b++) top[b] = Math.max(top[b], h);
  }
  const surface = (x: number) => top[binOf(x)];
  const isFront = (p: PilePiece) => p.bottom + drawnHeight(p.kind, p.size) >= surface(p.x) - FRONT_BAND;
  return { back: pieces.filter((p) => !isFront(p)), front: pieces.filter(isFront), surface };
}

/** 더미 한 층. memo라서 옷장 화면이 다시 그려져도(새로고침 등) 조각 100여 개를 다시 계산하지 않음 */
const PileLayer = memo(function PileLayer({ pieces }: { pieces: PilePiece[] }) {
  return pieces.map((p, n) => (
    <View key={n} style={{ position: "absolute", left: `${p.x * 100}%`, bottom: p.bottom, marginLeft: -p.size / 2, transform: [{ rotate: p.rotate }] }}>
      <PieceView kind={p.kind} size={p.size} />
    </View>
  ));
});

// ---------- 떨어지는 잎 ----------
/** 지금 보고 있는 화면: 옷장 스크롤 위치(y)와 화면 높이(h). 옷장 화면이 스크롤할 때마다 갱신 */
export type Viewport = { y: number; h: number };

const FALL_SPEED = 150; // 초당 떨어지는 거리(pt). 멀리서 떨어질수록 오래
const KEEP = 30; // 묻혀서 남는 잎 최대 수 (넘으면 가장 오래된 잎부터 스르르 사라짐)
// 옷장을 열거나 새로고침할 때 한꺼번에 떨어지는 잎 수. 이것만 떨어지고 멈춤
// (실기기 측정: 6장 + 천천히 8장 = 25초 동안 CPU 평균 51%·최대 110%, 발열 한 단계 상승 → 4장만 짧게)
const BURST = 4;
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
    const cfg = PIECES[season];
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
      const rest = PILE_H - surface(x) - h * 0.4; // 윗면보다 조금 아래: 아래쪽 60%가 앞층 조각에 가려 묻힘
      const lands = rest <= screenBottom; // 더미가 화면에 보일 때만 묻힘
      if (still && !lands) return; // 동작 줄이기: 화면을 가로지르는 움직임은 없음
      const leaf: Leaf = {
        id: id++, x, size, kind,
        start: Math.min(start, rest) - h * 1.5,
        end: lands ? rest : screenBottom,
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
          Animated.timing(old.o, { toValue: 0, duration: 900, useNativeDriver: false })
            .start(() => alive && setLeaves((cur) => cur.filter((l) => l.id !== old.id)));
        }
      }
      // 거리에 비례해 3~7초. JS 드라이버: 네이티브 드라이버는 이 화면에서 반영이 안 됨(시뮬레이터로 확인)
      const fall = Math.min(7000, Math.max(3000, ((leaf.end - leaf.start) / FALL_SPEED) * 1000));
      Animated.timing(leaf.t, still
        ? { toValue: 1.15, duration: 1500, easing: Easing.linear, useNativeDriver: false }
        : { toValue: 1, duration: fall, easing: Easing.linear, useNativeDriver: false })
        .start(() => !lands && remove()); // 묻히지 않은 잎은 끝나면 치움
    };

    AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then((still) => {
      if (!alive) return;
      // 열거나 새로고침할 때 몇 장만 떨어지고 끝
      for (let i = 0; i < BURST; i++) timers.push(setTimeout(() => drop(still), i * rand(150, 350)));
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
 * 옷장 맨 아래: 수북이 쌓인 더미 + 지금 보는 화면 맨 위에서 떨어지는 잎.
 * 더미가 화면에 보이면 잎이 더미 속에 묻히고(뒷층 → 떨어진 잎 → 앞층 순서로 그려서), 안 보이면 화면 아래까지 떨어지다 흐려짐.
 * active = 옷장 탭을 보고 있을 때만, burstKey가 바뀌면(열기·새로고침) 한꺼번에 몇 장
 */
export function SeasonalPile({ season, active = true, burstKey = 0, viewport }: {
  season: Season; active?: boolean; burstKey?: number; viewport?: RefObject<Viewport>;
}) {
  const { back, front, surface } = useMemo(() => buildPile(season), [season]);
  const pileY = useRef(0); // 옷장 안에서 더미가 시작하는 위치 (스크롤 내용 기준)

  return (
    <View
      pointerEvents="none" // 잎은 더미 위로(화면 맨 위까지) 넘쳐서 그려짐. 터치는 통과
      onLayout={(e) => { pileY.current = e.nativeEvent.layout.y; }}
      style={{ height: PILE_H }}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <PileLayer pieces={back} />
      <FallingLeaves season={season} active={active} burstKey={burstKey} surface={surface} viewport={viewport} pileY={pileY} />
      <PileLayer pieces={front} />
    </View>
  );
}
