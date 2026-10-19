// 오늘의 옷 추천
// 입력: { lat, lon, events: string[], previousItemIds?: string[] }
//   events          = 오늘 캘린더 일정 제목들 (앱에서 기기 캘린더 읽어서 전달)
//   previousItemIds = "다른 거" 눌렀을 때 직전 추천 (같은 조합 피하기)
// 출력: { outfit, items, weather, tip }

import { createClient } from "npm:@supabase/supabase-js@2";
import { fetchTodayWeather, type TodayWeather } from "../_shared/kma.ts";
import { checkDailyQuota, envLimit } from "../_shared/quota.ts";

const GEMINI_KEY = Deno.env.get("GEMINI_API_KEY")!;
const PICK_MODEL = Deno.env.get("PICK_MODEL") ?? "gemini-3.5-flash-lite";
const DAILY_LIMIT = envLimit("DAILY_RECOMMEND_LIMIT", 30);

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

type Item = {
  id: string;
  category: "top" | "bottom" | "outer" | "shoes" | "accessory";
  type: string;
  color: string;
  warmth: number;
  formality: number;
  display: "product" | "original";
  original_path: string;
  product_path: string | null;
  cutout_path: string | null;
  tags: { name_ko?: string; details?: string[]; pattern?: string; fit?: string };
};

// ---------- 규칙 1: 기온 → 두께 범위 ----------
type Range = [number, number];

function warmthRules(w: TodayWeather) {
  const avg = (w.min + w.max) / 2;
  const gap = w.max - w.min;

  // 상의는 낮 기온 기준 (아우터 벗었을 때도 괜찮게)
  const top: Range = w.max >= 26 ? [1, 1] : w.max >= 21 ? [1, 2] : w.max >= 15 ? [2, 3] : w.max >= 9 ? [3, 4] : [3, 5];
  const bottom: Range = avg >= 23 ? [1, 2] : avg >= 12 ? [2, 3] : [3, 5];

  // 아침 기온이 낮거나 일교차가 크면 아우터 필수
  const needOuter = w.min <= 17 || gap >= 8;
  const outer: Range = w.min >= 15 ? [1, 2] : w.min >= 10 ? [2, 3] : w.min >= 5 ? [3, 4] : [4, 5];

  return { top, bottom, outer, needOuter, gap };
}

// ---------- 규칙 2: 일정 → 포멀함 범위 ----------
const FORMAL_KW = ["면접", "발표", "미팅", "회의", "결혼식", "상견례", "interview", "presentation"];
const CASUAL_KW = ["헬스", "운동", "pt", "러닝", "등산", "gym", "workout"];

function formalityRule(events: string[]): { range: Range; label: string } {
  const text = events.join(" ").toLowerCase();
  if (FORMAL_KW.some((k) => text.includes(k))) return { range: [4, 5], label: "포멀한 일정 있음" };
  if (CASUAL_KW.some((k) => text.includes(k))) return { range: [1, 3], label: "운동 일정 있음" };
  return { range: [1, 4], label: "평범한 하루" };
}

// ---------- 규칙 3: 로테이션 ----------
// 상의는 3일, 하의는 2일 안에 입은 건 제외. 아우터·신발은 반복 허용
const ROTATION_DAYS: Partial<Record<Item["category"], number>> = { top: 3, bottom: 2 };

const inRange = (v: number, [lo, hi]: Range) => v >= lo && v <= hi;

/** 카테고리별 후보. 후보가 비면 조건을 단계적으로 완화 */
function candidatesFor(
  cat: Item["category"],
  items: Item[],
  warmth: Range,
  formality: Range,
  recentlyWorn: Map<string, number>, // itemId → 며칠 전
) {
  const pool = items.filter((i) => i.category === cat);
  const days = ROTATION_DAYS[cat] ?? 0;
  const notRecent = (i: Item) => !(recentlyWorn.has(i.id) && recentlyWorn.get(i.id)! < days);

  const tries: ((i: Item) => boolean)[] = [
    (i) => inRange(i.warmth, warmth) && inRange(i.formality, formality) && notRecent(i),
    (i) => inRange(i.warmth, warmth) && inRange(i.formality, formality),          // 로테이션 완화
    (i) => inRange(i.warmth, [warmth[0] - 1, warmth[1] + 1]) && inRange(i.formality, formality),
    (i) => inRange(i.warmth, [warmth[0] - 1, warmth[1] + 1]),                     // 포멀함 완화
    () => true,                                                                   // 최후: 있는 거 아무거나
  ];
  for (const t of tries) {
    const c = pool.filter(t);
    if (c.length) return capCandidates(c, recentlyWorn);
  }
  return [];
}

// 옷이 많아져도 Gemini에 보내는 양(토큰·비용·응답 시간)이 일정하도록 카테고리별 상한
const MAX_CANDIDATES = Number(Deno.env.get("MAX_CANDIDATES")) || 15;

/** 오래 안 입은 옷 우선(안 입어본 옷이 맨 앞), 같은 조건끼리는 섞어서 매번 같은 옷만 나오지 않게 */
function capCandidates(c: Item[], recentlyWorn: Map<string, number>) {
  if (c.length <= MAX_CANDIDATES) return c;
  const daysAgo = (i: Item) => recentlyWorn.get(i.id) ?? Infinity;
  return c
    .map((i) => ({ i, r: Math.random() }))
    .sort((a, b) => daysAgo(b.i) - daysAgo(a.i) || a.r - b.r)
    .slice(0, MAX_CANDIDATES)
    .map(({ i }) => i);
}

// ---------- LLM: 후보 중 조합 선택 ----------
const PICK_SCHEMA = {
  type: "OBJECT",
  properties: {
    top: { type: "STRING" },
    bottom: { type: "STRING" },
    outer: { type: "STRING", nullable: true },
    shoes: { type: "STRING", nullable: true },
    reason: { type: "STRING", description: "왜 이 조합인지 한국어 한 문장, 40자 이내, 해요체(~해요)로. 옷 이름 나열 금지" },
    tip: { type: "STRING", description: "우산·겉옷 벗기 등 꼭 필요한 실용 팁만 한국어 한 문장 30자 이내 해요체, 특별히 없으면 빈 문자열" },
  },
  required: ["top", "bottom", "reason", "tip"],
};

const brief = (i: Item) => ({
  id: i.id,
  name: i.tags.name_ko ?? `${i.color} ${i.type}`,
  color: i.color,
  type: i.type,
  fit: i.tags.fit,
  pattern: i.tags.pattern,
  warmth: i.warmth,
  formality: i.formality,
});

async function pickWithLLM(input: {
  weather: TodayWeather;
  formalityLabel: string;
  events: string[];
  needOuter: boolean;
  cands: Record<string, Item[]>;
  avoidCombo: string[];
}) {
  const prompt = [
    "너는 남성 데일리룩 스타일리스트야. 아래 후보 옷들 중에서 오늘 입을 조합 하나를 골라.",
    `날씨: 최저 ${input.weather.min}도, 최고 ${input.weather.max}도, 강수확률 ${input.weather.pop}%${input.weather.rain ? ", 비 예보 있음" : ""}`,
    `일정: ${input.events.length ? input.events.join(", ") : "특별한 일정 없음"} (${input.formalityLabel})`,
    input.needOuter
      ? "아침저녁이 쌀쌀하거나 일교차가 커서 아우터는 반드시 골라. 낮에 벗어도 상의만으로 괜찮아야 해."
      : "아우터는 필요할 때만 골라.",
    "색 조합이 자연스럽고, 상의·하의 핏 밸런스가 맞는 걸 우선해.",
    input.avoidCombo.length ? `직전에 추천한 조합(${input.avoidCombo.join(", ")})과는 최소 2개 이상 다르게 골라.` : "",
    "반드시 아래 후보의 id 중에서만 골라.",
    "",
    "후보:",
    JSON.stringify(Object.fromEntries(Object.entries(input.cands).map(([k, v]) => [k, v.map(brief)])), null, 1),
  ].filter(Boolean).join("\n");

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${PICK_MODEL}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_KEY },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", responseSchema: PICK_SCHEMA, temperature: 0.7 },
      }),
    },
  );
  if (!res.ok) throw new Error(`pick ${res.status}: ${await res.text()}`);
  const json = await res.json();
  const text = json.candidates?.[0]?.content?.parts?.find((p: any) => p.text)?.text;
  return JSON.parse(text) as { top: string; bottom: string; outer?: string | null; shoes?: string | null; reason: string; tip: string };
}

// LLM이 이상한 id를 주면 규칙 기반으로 대체
const randomOf = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];
function validOrRandom(id: string | null | undefined, cands: Item[]) {
  return cands.find((c) => c.id === id) ?? (cands.length ? randomOf(cands) : null);
}

// ---------- 핸들러 ----------
Deno.serve(async (req) => {
  try {
    const jwt = req.headers.get("Authorization")?.replace("Bearer ", "");
    const { data: { user } } = await admin.auth.getUser(jwt);
    if (!user) return json({ error: "unauthorized" }, 401);

    const { lat, lon, events = [], previousItemIds = [] } = await req.json();
    if (typeof lat !== "number" || typeof lon !== "number") return json({ error: "lat/lon required" }, 400);

    // 날씨·Gemini 호출 전에 일일 쿼터 확인
    const limited = await checkDailyQuota(admin, "outfits", user.id, DAILY_LIMIT,
      `추천은 하루 ${DAILY_LIMIT}번까지 받을 수 있어요. 내일 다시 시도해주세요.`);
    if (limited) return limited;

    // 날씨 + 옷장 + 최근 착용 기록 병렬 조회
    const since = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10);
    const [weather, itemsRes, logsRes] = await Promise.all([
      fetchTodayWeather(lat, lon),
      admin.from("items").select("*").eq("user_id", user.id),
      admin.from("wear_logs").select("item_id, worn_on").eq("user_id", user.id).gte("worn_on", since),
    ]);
    if (itemsRes.error) throw itemsRes.error;
    const items = (itemsRes.data ?? []) as Item[];

    const today = Date.parse(new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10));
    const recentlyWorn = new Map<string, number>();
    for (const l of logsRes.data ?? []) {
      const ago = Math.round((today - Date.parse(l.worn_on)) / 86400_000);
      recentlyWorn.set(l.item_id, Math.min(ago, recentlyWorn.get(l.item_id) ?? Infinity));
    }

    // 규칙으로 후보 추리기
    const w = warmthRules(weather);
    const f = formalityRule(events);
    const cands: Record<string, Item[]> = {
      top: candidatesFor("top", items, w.top, f.range, recentlyWorn),
      bottom: candidatesFor("bottom", items, w.bottom, f.range, recentlyWorn),
      outer: candidatesFor("outer", items, w.outer, f.range, recentlyWorn),
      shoes: candidatesFor("shoes", items, [1, 5], f.range, recentlyWorn),
    };
    if (!cands.top.length || !cands.bottom.length) {
      return json({ error: "need_more_items", message: "추천하려면 상의와 하의를 최소 1벌씩 등록해주세요" }, 422);
    }

    // LLM 선택 (실패 시 규칙 기반 랜덤)
    let pick: Awaited<ReturnType<typeof pickWithLLM>> | null = null;
    try {
      pick = await pickWithLLM({
        weather, formalityLabel: f.label, events, needOuter: w.needOuter && cands.outer.length > 0,
        cands, avoidCombo: previousItemIds,
      });
    } catch (e) {
      console.error("LLM pick failed:", e);
    }

    // 아우터: LLM이 골랐으면 그걸, 안 골랐어도 필요한 날이면 규칙으로 하나 넣기
    const outer = pick?.outer || w.needOuter ? validOrRandom(pick?.outer, cands.outer) : null;
    // 신발: 등록된 게 있으면 항상 포함
    const shoes = validOrRandom(pick?.shoes, cands.shoes);

    const chosen = [
      validOrRandom(pick?.top, cands.top),
      validOrRandom(pick?.bottom, cands.bottom),
      outer,
      shoes,
    ].filter(Boolean) as Item[];

    const fallbackTip = [
      w.gap >= 8 ? `일교차가 ${w.gap}도라 낮엔 아우터를 벗을 수 있게 입으세요.` : "",
      weather.pop >= 60 ? "우산 챙기세요." : "",
    ].filter(Boolean).join(" ");

    // 추천 기록 저장
    const { data: outfit, error: insErr } = await admin.from("outfits").insert({
      user_id: user.id,
      item_ids: chosen.map((i) => i.id),
      reason: pick?.reason ?? "오늘 기온과 일정에 맞는 옷으로 골랐어요.",
      weather,
    }).select().single();
    if (insErr) throw insErr;

    // 이미지 서명 URL
    const withUrls = await Promise.all(chosen.map(async (i) => {
      // "정리된 사진" = 배경 지운 컷 우선, 없으면 AI 상품컷
      const path = i.display === "product" ? i.cutout_path ?? i.product_path ?? i.original_path : i.original_path;
      const { data } = await admin.storage.from("garments").createSignedUrl(path, 60 * 60);
      return { ...i, imageUrl: data?.signedUrl ?? null };
    }));

    return json({ outfit, items: withUrls, weather, tip: pick?.tip || fallbackTip });
  } catch (e) {
    console.error(e);
    // PostgrestError 등 Error가 아닌 객체도 메시지가 보이게
    const message = e instanceof Error ? e.message : (e as { message?: string })?.message ?? JSON.stringify(e);
    return json({ error: "internal", message }, 500);
  }
});

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
