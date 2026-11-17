// 개발용: 옷장 맨 아래 계절 바닥을 브라우저에서 미리 보기 (앱과 같은 배치 계산 src/ui/seasonScenes.ts 사용)
// 실행: node --experimental-strip-types scripts/season-preview.mts > /tmp/seasons.html  (폭 390pt 기준)
import {
  BEACH, DUNES, FALLING, HILLS, HUMPS, MEADOW, PILE_GROUND, PILE_GROUND_H, PILE_GROUND_LIFT, SCENE_H, SNOW, GRASS_BASE,
  beachLayout, buildPile, drawnHeight, grassAt, meadowLayout, snowAt, type Ellipse, type Kind,
} from "../src/ui/seasonScenes.ts";

const W = 390;
const GINKGO = new URL("../assets/images/ginkgo.png", import.meta.url).href.replace("file://", "");

// 아래 절반이 잘린 타원: 앱과 같은 방식 (지름 2b 원을 scaleX로 늘림)
const ellipse = (m: Ellipse, color: string, inset = 0) => {
  const r = m.b - inset;
  return `<div style="position:absolute;bottom:${m.h - m.b - r}px;left:${m.cx * W - r}px;width:${2 * r}px;height:${2 * r}px;border-radius:50%;background:${color};transform:scaleX(${(m.a * W - inset) / r})"></div>`;
};
const piece = (kind: Kind, size: number, x: number, bottom: number, rotate: number) => {
  let inner: string;
  if ("ginkgo" in kind) inner = `<img src="/ginkgo.png" style="width:${size * 1.1}px;height:${size * 1.1}px;display:block">`;
  else if ("emoji" in kind) inner = `<span style="font-size:${size}px;line-height:${size * 1.2}px">${kind.emoji}</span>`;
  else if (kind.symbol === "leaf.fill") { const s = size * (kind.scale ?? 1); inner = `<div style="width:${s * 0.62}px;height:${s}px;background:${kind.color};border-radius:0 100% 0 100%"></div>`; }
  else inner = `<span style="color:${kind.color};font-size:${size}px;line-height:${size}px">${kind.symbol === "snowflake" ? "❄" : "★"}</span>`;
  return `<div style="position:absolute;left:${x * W - size / 2}px;bottom:${bottom}px;transform:rotate(${rotate}deg)">${inner}</div>`;
};
// 떨어져 내려앉은 조각 (앱: 윗면에서 아래 60%가 묻히게)
const landed = (season: "spring" | "autumn" | "winter", surface: (x: number) => number) =>
  [0.12, 0.27, 0.41, 0.55, 0.7, 0.86].map((x, i) => {
    const f = FALLING[season]; const kind = f.kinds[i % f.kinds.length]; const size = f.size[1] + 2;
    return piece(kind, size, x, surface(x) - drawnHeight(kind, size) * 0.6, i * 47);
  }).join("");
const falling = (season: "spring" | "autumn" | "winter") =>
  [0.22, 0.6, 0.8].map((x, i) => { const f = FALLING[season]; const kind = f.kinds[i % f.kinds.length]; return piece(kind, f.size[1], x, SCENE_H[season] + 20 + i * 26, i * 70); }).join("");

const clip = (inner: string) => `<div style="position:absolute;inset:0;overflow:hidden">${inner}</div>`;

function spring() {
  const { blades, petals } = meadowLayout(W);
  const hills = HILLS.filter((h) => h.layer === 0).map((h) => ellipse(h, MEADOW.back)).join("")
    + HILLS.filter((h) => h.layer === 1).map((h) => ellipse(h, MEADOW.front)).join("")
    + `<div style="position:absolute;left:0;right:0;bottom:0;height:${GRASS_BASE}px;background:${MEADOW.front}"></div>`;
  const b = blades.map((l) => `<div style="position:absolute;left:${l.x * W - 0.8}px;bottom:${l.bottom}px;width:1.6px;height:${l.h}px;border-radius:1px;background:${l.color};transform-origin:bottom;transform:rotate(${l.rotate}deg)"></div>`).join("");
  const p = petals.map((q) => q.blossom ? piece({ emoji: "🌸" }, q.size, q.x, q.bottom, q.rotate) : piece({ symbol: "leaf.fill", color: q.color }, q.size, q.x, q.bottom, q.rotate)).join("");
  return clip(hills + b) + p + landed("spring", (x) => grassAt(x).top + 4) + falling("spring");
}
function summer() {
  const { grains, props } = beachLayout();
  const sea = `<div style="position:absolute;left:0;right:0;bottom:0;height:${BEACH.seaTop}px;background:${BEACH.seaNear}"></div><div style="position:absolute;left:0;right:0;bottom:${BEACH.seaTop - 12}px;height:12px;background:${BEACH.seaFar}"></div>`;
  const foam = DUNES.map((d) => ellipse({ ...d, h: d.h + BEACH.foam }, "#fff")).join("") + `<div style="position:absolute;left:0;right:0;bottom:0;height:${BEACH.base + BEACH.foam}px;background:#fff"></div>`;
  const sand = DUNES.map((d) => ellipse(d, d.color)).join("") + `<div style="position:absolute;left:0;right:0;bottom:0;height:${BEACH.base}px;background:${DUNES[1].color}"></div>`;
  const g = grains.map((q) => `<div style="position:absolute;left:${q.x * W - q.r}px;bottom:${q.y}px;width:${2 * q.r}px;height:${2 * q.r}px;border-radius:50%;background:${BEACH.grain};opacity:${q.o}"></div>`).join("");
  const pr = props.map((q) => q.kind === "shell" ? piece({ emoji: "🐚" }, q.size, q.x, q.bottom, q.rotate) : q.kind === "star" ? piece({ symbol: "star.fill", color: q.color }, q.size, q.x, q.bottom, q.rotate)
    : `<div style="position:absolute;left:${q.x * W - q.size / 2}px;bottom:${q.bottom}px;width:${q.size}px;height:${q.size * 0.65}px;border-radius:${q.size}px;background:${q.color}"></div>`).join("");
  return clip(sea + foam + sand + g) + pr;
}
function autumn() {
  const { back, front, surface } = buildPile();
  const ground = `<div style="position:absolute;inset:0;bottom:${PILE_GROUND_LIFT}px;overflow:hidden">${ellipse({ cx: 0.5, a: 0.5, b: PILE_GROUND_H, h: PILE_GROUND_H - PILE_GROUND_LIFT }, PILE_GROUND)}</div>`;
  const layer = (ps: typeof back) => ps.map((q) => piece(q.kind, q.size, q.x, q.bottom, q.rotate)).join("");
  return ground + layer(back) + landed("autumn", surface) + layer(front) + falling("autumn");
}
function winter() {
  const bank = HUMPS.map((m) => ellipse(m, SNOW.edge)).join("") + HUMPS.map((m) => ellipse(m, SNOW.body, SNOW.rim)).join("")
    + HUMPS.map((m) => ellipse({ ...m, h: m.h * SNOW.shadeRatio, b: m.b * SNOW.shadeRatio }, SNOW.shade)).join("");
  return landed("winter", snowAt) + clip(bank) + falling("winter");
}

const panel = (name: string, h: number, inner: string) =>
  `<div style="font:600 13px -apple-system;color:#888;margin:28px 0 6px 12px">${name}</div><div style="position:relative;width:${W}px;height:${h}px;margin-top:${h}px">${inner}</div>`;
console.log(`<!doctype html><meta charset="utf-8"><body style="margin:0;background:#fff;width:${W}px">
${panel("봄", SCENE_H.spring, spring())}${panel("여름", SCENE_H.summer, summer())}${panel("가을", SCENE_H.autumn, autumn())}${panel("겨울", SCENE_H.winter, winter())}
</body>`);
void GINKGO;
