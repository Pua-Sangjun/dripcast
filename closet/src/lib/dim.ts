// 딤 처리: 화면 전체에서 밝게 둘 곳(구멍)들을 뺀 나머지를 직사각형 조각들로 (구멍이 여러 개여도)
// 세로로 구멍 경계마다 띠를 나누고, 띠마다 구멍이 걸친 가로 구간을 뺀 나머지를 어둡게
export type Rect = { x: number; y: number; w: number; h: number; r?: number }; // r = 구멍 모서리 둥글기

export function dimRects(holes: Rect[], W: number, H: number): Rect[] {
  const ys = [...new Set([0, H, ...holes.flatMap((r) => [r.y, r.y + r.h])].map((y) => Math.min(H, Math.max(0, y))))].sort((a, b) => a - b);
  const out: Rect[] = [];
  for (let i = 0; i < ys.length - 1; i++) {
    const top = ys[i], bottom = ys[i + 1];
    if (bottom <= top) continue;
    // 이 띠에 걸친 구멍들의 가로 구간을 합침
    const spans = holes
      .filter((r) => r.y < bottom && r.y + r.h > top)
      .map((r) => [Math.max(0, r.x), Math.min(W, r.x + r.w)] as const)
      .sort((a, b) => a[0] - b[0]);
    let x = 0;
    for (const [l, r] of spans) {
      if (l > x) out.push({ x, y: top, w: l - x, h: bottom - top });
      x = Math.max(x, r);
    }
    if (x < W) out.push({ x, y: top, w: W - x, h: bottom - top });
  }
  return out;
}
