import type { Season } from "../lib/season";

export function seeded(seed: number) {
  let t = seed * 2654435761;
  return () => {
    t = (t + 0x6d2b79f5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
export const pick = <T,>(list: T[], r: number) => list[Math.floor(r * list.length)];
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export type Ellipse = { cx: number; a: number; b: number; h: number };
export const ellipseAt = (m: Ellipse, x: number) => {
  const t = (x - m.cx) / m.a;
  return Math.abs(t) < 1 ? m.h - m.b + m.b * Math.sqrt(1 - t * t) : -Infinity;
};

export type Kind = { symbol: string; color: string; scale?: number } | { emoji: string } | { ginkgo: true };

export const drawnHeight = (kind: Kind, size: number) =>
  "emoji" in kind ? size * 1.2 : "ginkgo" in kind ? size * 1.1 : size * (kind.scale ?? 1);

export const FALLING: Record<Season, { kinds: Kind[]; size: [number, number] }> = {
  spring: {
    kinds: [{ symbol: "leaf.fill", color: "#F4BFCB", scale: 0.65 }, { symbol: "leaf.fill", color: "#EFA3B5", scale: 0.65 }, { emoji: "🌸" }],
    size: [12, 18],
  },
  summer: { kinds: [], size: [0, 0] },
  autumn: { kinds: [{ ginkgo: true }, { ginkgo: true }, { emoji: "🍁" }, { emoji: "🍁" }, { emoji: "🍂" }], size: [18, 24] },
  winter: { kinds: [{ symbol: "snowflake", color: "#A9BBD3" }, { symbol: "snowflake", color: "#C3D0E2" }], size: [10, 16] },
};

export const SCENE_H: Record<Season, number> = { spring: 100, summer: 84, autumn: 92, winter: 110 };

export const PILE_H = SCENE_H.autumn;
const STEP_X = 20 / 390;
const STEP_Y = 12;
const BINS = 50;
const FRONT_BAND = 26;
export const PILE_GROUND = "#B4622C";
export const PILE_GROUND_H = PILE_H * 0.72;
export const PILE_GROUND_LIFT = 8;

export const moundAt = (x: number) => PILE_H * (0.18 + 0.82 * Math.pow(1 - Math.pow(2 * x - 1, 2), 0.9));

export type PilePiece = { x: number; bottom: number; size: number; kind: Kind; rotate: number };
const binOf = (x: number) => Math.min(BINS - 1, Math.max(0, Math.floor(x * BINS)));

export function buildPile() {
  const cfg = FALLING.autumn;
  const rnd = seeded(11);
  const pieces: PilePiece[] = [];
  for (let y = 2; y < PILE_H; y += STEP_Y) {
    for (let col = -1; col * STEP_X <= 1 + STEP_X; col++) {
      const x = (col + 0.5 + (rnd() - 0.5) * 0.8) * STEP_X;
      const size = cfg.size[1] + 8 + rnd() * 10;
      const bottom = y + rnd() * STEP_Y * 0.6;
      const kind = pick(cfg.kinds, rnd());
      const rotate = Math.round(rnd() * 360);
      if (bottom > moundAt(clamp01(x)) - size * 0.55) continue;
      pieces.push({ x, bottom, size, kind, rotate });
    }
  }
  pieces.sort((a, b) => b.bottom - a.bottom);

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

export const MEADOW = {
  back: "#D3EAB2",
  front: "#B5DB8D",
  bladeBack: "#A6D082",
  bladeFront: "#86BE5E",
  petal: ["#F6C6D2", "#F0A9BB"],
};
export const HILLS: (Ellipse & { layer: 0 | 1 })[] = [
  { cx: 0.28, a: 0.62, b: 190, h: 56, layer: 0 },
  { cx: 0.9, a: 0.45, b: 150, h: 48, layer: 0 },
  { cx: 0.04, a: 0.4, b: 140, h: 36, layer: 1 },
  { cx: 0.64, a: 0.62, b: 210, h: 40, layer: 1 },
];
export const GRASS_BASE = 20;

export function grassAt(x: number): { top: number; layer: 0 | 1 } {
  let top = GRASS_BASE;
  let layer: 0 | 1 = 1;
  for (const m of HILLS) {
    const y = ellipseAt(m, x);
    if (y > top) {
      top = y;
      layer = m.layer;
    }
  }
  return { top, layer };
}

export type Blade = { x: number; bottom: number; h: number; rotate: number; color: string };
export type Petal = { x: number; bottom: number; size: number; rotate: number; blossom: boolean; color: string };

export function meadowLayout(w: number) {
  const rnd = seeded(3);
  const blades: Blade[] = [];
  for (let px = -2; px < w + 2; px += 2.5) {
    const x = (px + (rnd() - 0.5) * 2) / w;
    const { top, layer } = grassAt(clamp01(x));
    const color = layer === 0 ? MEADOW.bladeBack : MEADOW.bladeFront;
    blades.push({ x, bottom: top - 3, h: 6 + rnd() * 7, rotate: (rnd() - 0.5) * 32, color });
    if (rnd() < 0.55) blades.push({ x: x + 0.003, bottom: top - 7 - rnd() * 6, h: 4 + rnd() * 4, rotate: (rnd() - 0.5) * 36, color });
  }
  const petals: Petal[] = [];
  const SLOTS = 20;
  for (let i = 0; i < SLOTS; i++) {
    const x = (i + 0.15 + rnd() * 0.7) / SLOTS;
    const { top } = grassAt(x);
    const blossom = rnd() < 0.2;
    const size = blossom ? 13 + rnd() * 4 : 7 + rnd() * 3;
    petals.push({
      x, bottom: 3 + rnd() * Math.max(0, top - size - 4), size, rotate: rnd() * 360, blossom,
      color: MEADOW.petal[rnd() < 0.5 ? 0 : 1],
    });
  }
  return { blades, petals };
}

export const BEACH = {
  seaNear: "#D3ECF4",
  seaFar: "#B7DCEA",
  seaTop: 72,
  foam: 5,
  grain: "#D9C49C",
  base: 12,
};
export const DUNES: (Ellipse & { color: string })[] = [
  { cx: 0.3, a: 0.85, b: 140, h: 46, color: "#F6EDDA" },
  { cx: 0.74, a: 0.8, b: 120, h: 30, color: "#EFDFC0" },
];

export const sandAt = (x: number) => Math.max(BEACH.base, ...DUNES.map((d) => ellipseAt(d, x)));

type PropKind = "shell" | "star" | "pebble";
const PROPS: { x: number; kind: PropKind; size: number }[] = [
  { x: 0.1, kind: "pebble", size: 9 }, { x: 0.2, kind: "shell", size: 20 }, { x: 0.34, kind: "star", size: 17 },
  { x: 0.47, kind: "pebble", size: 11 }, { x: 0.52, kind: "pebble", size: 7 }, { x: 0.64, kind: "shell", size: 16 },
  { x: 0.78, kind: "pebble", size: 10 }, { x: 0.88, kind: "star", size: 14 },
];
const SINK: Record<PropKind, number> = { shell: 0.3, star: 0.25, pebble: 0.35 };

export function beachLayout() {
  const rnd = seeded(17);
  const grains = Array.from({ length: 70 }, () => {
    const x = rnd();
    return { x, y: 2 + rnd() * Math.max(0, sandAt(x) - 5), r: 1 + rnd() * 1.2, o: 0.35 + rnd() * 0.4 };
  });
  const props = PROPS.map((p) => {
    const x = p.x + (rnd() - 0.5) * 0.03;
    const h = p.kind === "pebble" ? p.size * 0.65 : p.size;
    const shade = rnd();
    return {
      ...p, x, bottom: sandAt(x) - h * SINK[p.kind], rotate: Math.round(rnd() * 360),
      color: p.kind === "star" ? (shade > 0.5 ? "#EF9C74" : "#F2B38E") : shade > 0.5 ? "#CFC6B8" : "#DDD5C8",
    };
  });
  return { grains, props };
}

export const HUMPS: Ellipse[] = [
  { cx: -0.05, a: 0.26, h: 48, b: 48 }, { cx: 0.12, a: 0.34, h: 63, b: 63 }, { cx: 0.38, a: 0.34, h: 80, b: 80 },
  { cx: 0.63, a: 0.32, h: 69, b: 69 }, { cx: 0.86, a: 0.34, h: 77, b: 77 }, { cx: 1.06, a: 0.26, h: 51, b: 51 },
];
export const SNOW = {
  edge: "#BCCDE0",
  body: "#F6F9FD",
  shade: "#DFE8F3",
  rim: 2,
  shadeRatio: 0.45,
};

export const snowAt = (x: number) => Math.max(0, ...HUMPS.map((m) => ellipseAt(m, x)));
