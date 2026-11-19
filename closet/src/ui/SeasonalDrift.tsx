import { memo, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { AccessibilityInfo, Animated, Easing, Image, StyleSheet, Text, View } from "react-native";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import type { Season } from "../lib/season";
import { space } from "./theme";
import {
  BEACH, DUNES, FALLING, GRASS_BASE, HILLS, HUMPS, MEADOW, PILE_GROUND, PILE_GROUND_H, PILE_GROUND_LIFT, SCENE_H, SNOW,
  beachLayout, buildPile, drawnHeight, grassAt, meadowLayout, pick, snowAt, type Ellipse, type Kind, type PilePiece,
} from "./seasonScenes";

const GINKGO = require("../../assets/images/ginkgo.png");

function PieceView({ kind, size }: { kind: Kind; size: number }) {
  if ("ginkgo" in kind) return <Image source={GINKGO} style={{ width: size * 1.1, height: size * 1.1 }} />;
  if ("emoji" in kind) return <Text style={{ fontSize: size, lineHeight: size * 1.2 }}>{kind.emoji}</Text>;
  return <SymbolView name={kind.symbol as SymbolViewProps["name"]} tintColor={kind.color} size={size * (kind.scale ?? 1)} />;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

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

const PileLayer = memo(function PileLayer({ pieces }: { pieces: PilePiece[] }) {
  return pieces.map((p, n) => (
    <View key={n} style={{ position: "absolute", left: `${p.x * 100}%`, bottom: p.bottom, marginLeft: -p.size / 2, transform: [{ rotate: `${p.rotate}deg` }] }}>
      <PieceView kind={p.kind} size={p.size} />
    </View>
  ));
});

const PileShadow = memo(function PileShadow({ w }: { w: number }) {
  const h = PILE_GROUND_H - PILE_GROUND_LIFT;
  return (
    <View style={[StyleSheet.absoluteFill, { bottom: PILE_GROUND_LIFT, overflow: "hidden" }]}>
      <EllipseView m={{ cx: 0.5, a: 0.5, b: PILE_GROUND_H, h }} w={w} color={PILE_GROUND} />
    </View>
  );
});

export type Viewport = { y: number; h: number };

const FALL_SPEED = 150;
const KEEP = 30;
// 끝없이 떨어지게 하면 옷장을 보는 내내 계산이 돌아서, 열 때 몇 장만
const BURST: Record<Season, number> = { spring: 22, summer: 0, autumn: 4, winter: 4 };
const RAIN: Partial<Record<Season, boolean>> = { spring: true };
const SWAY_IN = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];
const swayOut = (a: number) => [0, a, 0, -a, 0, a, 0, -a, 0];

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
      const start = v ? v.y - pileY.current : -300;
      const screenBottom = v && v.h ? start + v.h : Infinity;
      const x = rand(0.08, 0.92);
      const size = rand(...cfg.size) + 4;
      const kind = pick(cfg.kinds, Math.random());
      const h = drawnHeight(kind, size);
      const rest = SCENE_H[season] - surface(x) - h * 0.4;
      const lands = !RAIN[season] && rest <= screenBottom;
      if (still && !lands) return;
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
      const fall = Math.min(7000, Math.max(3000, ((leaf.end - leaf.start) / FALL_SPEED) * 1000));
      Animated.timing(leaf.t, still
        ? { toValue: 1.15, duration: 1500, easing: Easing.linear, useNativeDriver: true }
        : { toValue: 1, duration: fall, easing: Easing.linear, useNativeDriver: true })
        .start(() => !lands && remove());
    };

    AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then((still) => {
      if (!alive) return;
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

const LeafView = memo(function LeafView({ leaf: l }: { leaf: Leaf }) {
  const h = drawnHeight(l.kind, l.size);
  const fade = l.lands ? [1, 1] : [1, 0];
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

export function SeasonalPile({ season, active = true, burstKey = 0, viewport }: {
  season: Season; active?: boolean; burstKey?: number; viewport?: RefObject<Viewport>;
}) {
  const pile = useMemo(() => (season === "autumn" ? buildPile() : null), [season]);
  const pileY = useRef(0);
  const [w, setW] = useState(0);
  const fall = (surface: (x: number) => number) => (
    <FallingLeaves season={season} active={active} burstKey={burstKey} surface={surface} viewport={viewport} pileY={pileY} />
  );

  return (
    <View
      pointerEvents="none"
      onLayout={(e) => {
        pileY.current = e.nativeEvent.layout.y;
        setW(e.nativeEvent.layout.width);
      }}
      style={{ height: SCENE_H[season], marginHorizontal: -space.xl, marginBottom: -space.xl }}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      {!!w && (season === "spring" ? (
        <>
          <Meadow w={w} />
          {fall((x) => grassAt(x).top + 4)}
        </>
      ) : season === "summer" ? (
        <Beach w={w} active={active} />
      ) : season === "winter" ? (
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

const Meadow = memo(function Meadow({ w }: { w: number }) {
  const { blades, petals } = useMemo(() => meadowLayout(w), [w]);
  return (
    <>
      <View style={[StyleSheet.absoluteFill, { overflow: "hidden" }]}>
        {HILLS.filter((m) => m.layer === 0).map((m, n) => <EllipseView key={`b${n}`} m={m} w={w} color={MEADOW.back} />)}
        {HILLS.filter((m) => m.layer === 1).map((m, n) => <EllipseView key={`f${n}`} m={m} w={w} color={MEADOW.front} />)}
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: GRASS_BASE, backgroundColor: MEADOW.front }} />
      </View>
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

const Beach = memo(function Beach({ w, active }: { w: number; active: boolean }) {
  const { grains, props } = useMemo(() => beachLayout(), []);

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
  const foamY = wave.interpolate({ inputRange: [0, 1], outputRange: [0, -3] });

  return (
    <>
      <View style={[StyleSheet.absoluteFill, { overflow: "hidden" }]}>
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: BEACH.seaTop, backgroundColor: BEACH.seaNear }} />
        <View style={{ position: "absolute", left: 0, right: 0, bottom: BEACH.seaTop - 12, height: 12, backgroundColor: BEACH.seaFar }} />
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

const SnowBank = memo(function SnowBank({ w }: { w: number }) {
  return (
    <View style={[StyleSheet.absoluteFill, { overflow: "hidden" }]}>
      {HUMPS.map((m, n) => <EllipseView key={`e${n}`} m={m} w={w} color={SNOW.edge} />)}
      {HUMPS.map((m, n) => <EllipseView key={`b${n}`} m={m} w={w} color={SNOW.body} inset={SNOW.rim} />)}
      {HUMPS.map((m, n) => (
        <EllipseView key={`s${n}`} m={{ ...m, h: m.h * SNOW.shadeRatio, b: m.b * SNOW.shadeRatio }} w={w} color={SNOW.shade} />
      ))}
    </View>
  );
});
