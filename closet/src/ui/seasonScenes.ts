// 옷장 맨 아래 계절 바닥의 "배치 계산"만 (어디에 무엇을 어떤 크기·색으로). React Native에 의존하지 않아서
// 앱(SeasonalDrift.tsx가 이 결과를 그림)과 개발용 미리보기(scripts/season-preview)가 같은 결과를 씀
// 봄: 연두 잔디 + 풀잎 + 흩뿌려진 벚꽃잎 / 여름: 바다 + 파도 거품 + 모래 / 가을: 수북한 낙엽 더미 / 겨울: 소복한 눈
import type { Season } from "../lib/season";

// ---------- 공통 ----------
/** 같은 씨앗이면 항상 같은 숫자열 (볼 때마다 모양이 바뀌면 산만해서 계절별로 고정) */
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

/** 아래 절반이 잘린 타원(언덕)의 x(0~1) 위치 높이. cx·a는 폭 비율, b는 세로 반지름, h는 보이는 높이(pt) */
export type Ellipse = { cx: number; a: number; b: number; h: number };
export const ellipseAt = (m: Ellipse, x: number) => {
  const t = (x - m.cx) / m.a;
  return Math.abs(t) < 1 ? m.h - m.b + m.b * Math.sqrt(1 - t * t) : -Infinity;
};

// 조각(떨어지는 것·쌓인 것) 종류: 기본 아이콘(SF Symbol 이름) / 이모지 / 은행잎 그림
export type Kind = { symbol: string; color: string; scale?: number } | { emoji: string } | { ginkgo: true };

/** 조각이 실제로 차지하는 높이 (이모지는 줄 높이, 은행잎 그림은 1.1배) */
export const drawnHeight = (kind: Kind, size: number) =>
  "emoji" in kind ? size * 1.2 : "ginkgo" in kind ? size * 1.1 : size * (kind.scale ?? 1);

// 계절별 떨어지는 조각. 같은 종류를 여러 번 넣어서 비율을 정함
export const FALLING: Record<Season, { kinds: Kind[]; size: [number, number] }> = {
  // 벚꽃: 낱장 꽃잎 2 : 꽃송이 1 (실제로 날리는 건 대부분 꽃잎이고 가끔 송이째)
  spring: {
    kinds: [{ symbol: "leaf.fill", color: "#F4BFCB", scale: 0.65 }, { symbol: "leaf.fill", color: "#EFA3B5", scale: 0.65 }, { emoji: "🌸" }],
    size: [12, 18],
  },
  summer: { kinds: [], size: [0, 0] }, // 여름엔 자연스럽게 떨어지는 게 없음
  // 가을: 은행 2 : 단풍 2 : 낙엽 1 (그림체가 맞게 이모지·그림만)
  autumn: { kinds: [{ ginkgo: true }, { ginkgo: true }, { emoji: "🍁" }, { emoji: "🍁" }, { emoji: "🍂" }], size: [18, 24] },
  winter: { kinds: [{ symbol: "snowflake", color: "#A9BBD3" }, { symbol: "snowflake", color: "#C3D0E2" }], size: [10, 16] },
};

/** 계절별 상자 높이: 바닥 그림 + 그 위로 떨어지는 조각이 보일 자리 */
export const SCENE_H: Record<Season, number> = { spring: 100, summer: 84, autumn: 92, winter: 110 }; // 가을 130은 더미가 화면을 너무 차지함

// ---------- 가을: 수북한 낙엽 더미 ----------
export const PILE_H = SCENE_H.autumn;
const STEP_X = 20 / 390; // 더미 격자 가로 간격 (폭 비율, 화면 약 390pt 기준 20pt)
const STEP_Y = 12; // 세로 간격(pt)
const BINS = 50; // 가로를 나눈 칸 (칸마다 더미 윗면 높이를 기록)
const FRONT_BAND = 26; // 윗면에서 이만큼 안쪽까지의 조각은 앞층: 떨어진 잎보다 나중에 그려서 잎이 그 아래 묻힘
export const PILE_GROUND = "#B4622C"; // 틈으로 보이는 더미 속 그늘 (밝은 바닥색이면 틈이 비어 보임)
export const PILE_GROUND_H = PILE_H * 0.72; // 그늘 타원 높이: 가로 반지름 폭 절반이면 더미 윗선보다 늘 안쪽
export const PILE_GROUND_LIFT = 8; // 그늘을 바닥에서 띄움: 맨 아래 잎 사이로 그늘색 띠가 드러나지 않게

/** x(0~1) 위치에서 더미 높이: 가운데가 높고 양옆으로 갈수록 낮지만 바닥은 끝까지 덮임 */
export const moundAt = (x: number) => PILE_H * (0.18 + 0.82 * Math.pow(1 - Math.pow(2 * x - 1, 2), 0.9));

export type PilePiece = { x: number; bottom: number; size: number; kind: Kind; rotate: number };
const binOf = (x: number) => Math.min(BINS - 1, Math.max(0, Math.floor(x * BINS)));

/**
 * 항상 같은 낙엽 더미. 더미 모양 안을 촘촘한 격자로 채워(칸마다 큰 잎 하나, 위치·크기·각도만 흔듦) 비늘처럼 겹치게.
 * 뒷층(back)·앞층(front)으로 나누고, 가로 위치별 실제 윗면 높이(surface)도 같이 (떨어진 잎이 내려앉는 곳)
 */
export function buildPile() {
  const cfg = FALLING.autumn;
  const rnd = seeded(11);
  const pieces: PilePiece[] = [];
  for (let y = 2; y < PILE_H; y += STEP_Y) { // 맨 아래 잎을 바닥선 위에: 옷장 스크롤 끝(버튼 바로 위)에 붙어도 잎이 잘리지 않게
    for (let col = -1; col * STEP_X <= 1 + STEP_X; col++) {
      const x = (col + 0.5 + (rnd() - 0.5) * 0.8) * STEP_X;
      const size = cfg.size[1] + 8 + rnd() * 10; // 떨어지는 것보다 크게: 겹쳐야 수북해 보임
      const bottom = y + rnd() * STEP_Y * 0.6;
      const kind = pick(cfg.kinds, rnd());
      const rotate = Math.round(rnd() * 360);
      if (bottom > moundAt(clamp01(x)) - size * 0.55) continue; // 더미 윗선 밖은 비움
      pieces.push({ x, bottom, size, kind, rotate });
    }
  }
  pieces.sort((a, b) => b.bottom - a.bottom); // 위에 있는 것부터 그려서 아래(앞쪽) 조각이 덮게 → 쌓인 깊이감

  // 칸마다 가장 높은 조각 윗면 (조각 폭만큼 옆 칸에도 걸침)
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

// ---------- 봄: 연두 잔디 + 풀잎 + 흩뿌려진 벚꽃잎 ----------
export const MEADOW = {
  back: "#D3EAB2", // 뒤 언덕: 멀어서 밝음
  front: "#B5DB8D", // 앞 언덕: 가까워서 진함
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
export const GRASS_BASE = 20; // 언덕 사이도 끊기지 않게 바닥에 깔리는 높이 (앞 언덕 색)

/** x(0~1)에서 잔디 윗면 높이와 그 자리에서 맨 위에 보이는 층(풀잎 색을 정함) */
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

/** 풀잎과 바닥에 내려앉은 꽃잎. w: 상자 폭(pt) */
export function meadowLayout(w: number) {
  const rnd = seeded(3);
  // 풀잎: 윗선을 따라 3pt마다 하나씩 (위치·키·기울기만 흔듦) → 매끈한 덩어리가 아니라 잔디로 보이게
  const blades: Blade[] = [];
  for (let px = -2; px < w + 2; px += 2.5) {
    const x = (px + (rnd() - 0.5) * 2) / w;
    const { top, layer } = grassAt(clamp01(x));
    const color = layer === 0 ? MEADOW.bladeBack : MEADOW.bladeFront;
    blades.push({ x, bottom: top - 3, h: 6 + rnd() * 7, rotate: (rnd() - 0.5) * 32, color });
    // 윗선 바로 아래 짧은 풀잎 한 줄 더: 잔디에 결이 생겨 납작한 색 면으로 안 보이게
    if (rnd() < 0.55) blades.push({ x: x + 0.003, bottom: top - 7 - rnd() * 6, h: 4 + rnd() * 4, rotate: (rnd() - 0.5) * 36, color });
  }
  // 꽃잎: 쌓지 않고 드문드문. 폭을 칸으로 나눠 칸마다 하나씩 (무작위로 흩으면 한쪽에 몰림), 다섯에 하나는 꽃송이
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

// ---------- 여름: 바다 + 파도 거품 + 모래 ----------
export const BEACH = {
  seaNear: "#D3ECF4",
  seaFar: "#B7DCEA",
  seaTop: 72, // 수평선 높이 (상자 바닥 기준)
  foam: 5, // 모래 가장자리 위로 보이는 파도 거품 두께
  grain: "#D9C49C",
  base: 12, // 언덕 사이·양끝도 모래가 끊기지 않게 바닥에 깔리는 띠 (앞 언덕 색)
};
// 모래 언덕: 뒤 언덕(밝음·높음)과 앞 언덕(진함·낮음)을 엇갈려 깊이감
export const DUNES: (Ellipse & { color: string })[] = [
  { cx: 0.3, a: 0.85, b: 140, h: 46, color: "#F6EDDA" },
  { cx: 0.74, a: 0.8, b: 120, h: 30, color: "#EFDFC0" },
];

/** x(0~1)에서 모래 윗면 높이(pt) */
export const sandAt = (x: number) => Math.max(BEACH.base, ...DUNES.map((d) => ellipseAt(d, x)));

// 모래 위 소품: 겹치지 않게 자리를 나눠 두고 조금씩만 흔듦. sink = 크기 중 모래에 묻히는 비율
type PropKind = "shell" | "star" | "pebble";
const PROPS: { x: number; kind: PropKind; size: number }[] = [
  { x: 0.1, kind: "pebble", size: 9 }, { x: 0.2, kind: "shell", size: 20 }, { x: 0.34, kind: "star", size: 17 },
  { x: 0.47, kind: "pebble", size: 11 }, { x: 0.52, kind: "pebble", size: 7 }, { x: 0.64, kind: "shell", size: 16 },
  { x: 0.78, kind: "pebble", size: 10 }, { x: 0.88, kind: "star", size: 14 },
];
const SINK: Record<PropKind, number> = { shell: 0.3, star: 0.25, pebble: 0.35 };

/** 모래 알갱이와 소품. 알갱이는 모래 안쪽에만, 소품은 모래 표면에 반쯤 묻히게 */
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

// ---------- 겨울: 소복한 눈 ----------
// 넓고 낮은 눈 언덕을 크게 겹쳐 하나의 덩어리로 (작고 둥근 언덕을 늘어놓으면 공처럼 보임). b = h: 반원을 옆으로 늘린 모양
export const HUMPS: Ellipse[] = [
  { cx: -0.05, a: 0.26, h: 48, b: 48 }, { cx: 0.12, a: 0.34, h: 63, b: 63 }, { cx: 0.38, a: 0.34, h: 80, b: 80 },
  { cx: 0.63, a: 0.32, h: 69, b: 69 }, { cx: 0.86, a: 0.34, h: 77, b: 77 }, { cx: 1.06, a: 0.26, h: 51, b: 51 },
];
export const SNOW = {
  edge: "#BCCDE0", // 바깥 윤곽만: 흰 화면에서도 눈 모양이 보이게
  body: "#F6F9FD", // 빛을 받은 윗부분은 거의 흰색
  shade: "#DFE8F3", // 아래쪽 그늘: 쌓인 눈은 아래가 살짝 푸르게 보임
  rim: 2,
  shadeRatio: 0.45,
};

/** x(0~1)에서 눈 윗면 높이(pt). 떨어지는 눈꽃이 여기에 내려앉음 */
export const snowAt = (x: number) => Math.max(0, ...HUMPS.map((m) => ellipseAt(m, x)));
