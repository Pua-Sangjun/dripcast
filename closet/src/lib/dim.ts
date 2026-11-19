export type Rect = { x: number; y: number; w: number; h: number; r?: number };

export function dimRects(holes: Rect[], W: number, H: number): Rect[] {
  const ys = [...new Set([0, H, ...holes.flatMap((r) => [r.y, r.y + r.h])].map((y) => Math.min(H, Math.max(0, y))))].sort((a, b) => a - b);
  const out: Rect[] = [];
  for (let i = 0; i < ys.length - 1; i++) {
    const top = ys[i], bottom = ys[i + 1];
    if (bottom <= top) continue;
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
