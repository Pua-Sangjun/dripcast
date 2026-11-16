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

// 오늘 기온에 맞는 두께가 옷장에 아예 없는지. candidatesFor는 비면 기준을 낮춰서라도 고르므로, 원래 기준으로 따로 확인
// thin = 가진 게 다 더 얇음(추운 날), thick = 다 더 두꺼움(더운 날), none = 그 종류가 하나도 없음
type Lack = "thin" | "thick" | "none";
function lackFor(cat: Item["category"], items: Item[], [lo, hi]: Range): Lack | null {
  const pool = items.filter((i) => i.category === cat);
  if (!pool.length) return "none";
  if (pool.some((i) => inRange(i.warmth, [lo, hi]))) return null;
  if (pool.every((i) => i.warmth < lo)) return "thin";
  if (pool.every((i) => i.warmth > hi)) return "thick";
  return null; // 기준 양쪽에 걸쳐 있으면 가까운 걸로 충분
}

/** 옷장에 많은 색 상위 5개 (사면 좋을 옷 색 맞추기용) */
function topColors(items: Item[]) {
  const n = new Map<string, number>();
  for (const i of items) n.set(i.color, (n.get(i.color) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([c]) => c);
}

const CAT_KO: Record<string, string> = { top: "상의", bottom: "하의", outer: "아우터" };
const LACK_KO = { thin: "더 두꺼운", thick: "더 얇은", none: "" } as const;
const gapLabel = (g: { category: string; lack: Lack }) => `${LACK_KO[g.lack]} ${CAT_KO[g.category]}`.trim();

// ---------- 규칙 2: 일정 → 포멀함 범위 ----------
const FORMAL_KW = ["면접", "발표", "미팅", "회의", "결혼식", "상견례", "interview", "presentation"];
const CASUAL_KW = ["헬스", "운동", "pt", "러닝", "등산", "gym", "workout"];

// 캘린더에 안 적는 고정 일정 (profiles.routines, 마이 탭에서 등록)
type Routine = { days: number[]; title: string; mood: "casual" | "usual" | "neat" };

/** 오늘 요일(0=일)의 고정 일정. 앱이 쓴 값이라도 모양은 한 번 더 확인 */
function todayRoutines(raw: unknown, dow: number): Routine[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((r): r is Routine =>
    typeof r?.title === "string" && Array.isArray(r.days) && r.days.includes(dow) && ["casual", "usual", "neat"].includes(r.mood));
}

/** 캘린더의 특별한 일정이 먼저, 없으면 고정 일정 (둘 다 있으면 단정한 쪽) */
function formalityRule(events: string[], routines: Routine[]): { range: Range; label: string } {
  const text = events.join(" ").toLowerCase();
  if (FORMAL_KW.some((k) => text.includes(k))) return { range: [4, 5], label: "포멀한 일정 있음" };
  if (CASUAL_KW.some((k) => text.includes(k))) return { range: [1, 3], label: "운동 일정 있음" };
  if (routines.some((r) => r.mood === "neat")) return { range: [3, 5], label: "단정하게 입는 고정 일정" };
  if (routines.some((r) => r.mood === "casual")) return { range: [1, 3], label: "편하게 입는 고정 일정" };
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
    reason: { type: "STRING", description: "왜 이 조합인지 한국어 한 문장, 40자 이내, 해요체(~해요)로. 일정이 있으면 그 일정 이름을 꼭 넣기. 옷 이름 나열 금지" },
    whys: {
      type: "ARRAY",
      description: "고른 옷마다 하나씩, 그 옷을 고른 이유",
      items: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING" },
          why: { type: "STRING", description: "한국어 한 문장 25자 이내 해요체. 기온 숫자·일정·다른 옷과의 색 조합 중 그 옷에 맞는 근거로. 옷 이름 반복 금지" },
        },
        required: ["id", "why"],
      },
    },
    buy: {
      type: "ARRAY",
      description: "옷장에 부족한 옷이 있을 때만, 부족한 종류마다 1개씩 사면 좋을 옷. 부족한 게 없으면 빈 배열",
      items: {
        type: "OBJECT",
        properties: {
          category: { type: "STRING", enum: ["top", "bottom", "outer"] },
          name: { type: "STRING", description: "검색하기 좋은 한국어 상품 이름, 색 포함 15자 이내 (예: 블랙 숏패딩, 차콜 울 코트)" },
          why: { type: "STRING", description: "왜 이게 좋은지 한 문장 30자 이내 해요체. 오늘 기온과 옷장에 있는 옷과의 조합을 근거로" },
        },
        required: ["category", "name", "why"],
      },
    },
    tip: { type: "STRING", description: "오늘 꼭 필요한 실용 팁 한국어 한 문장 35자 이내 해요체. 시간대와 기온 숫자를 넣어 구체적으로(예: 낮 2시쯤 18°라 재킷은 벗어도 돼요). 특별히 없으면 빈 문자열" },
  },
  required: ["top", "bottom", "reason", "whys", "tip"],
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

// ---------- 사용자 실루엣·선호 ----------
type Profile = {
  body_set: "female" | "male";
  silhouette: "straight" | "wave" | "natural" | null;
  fit: "slim" | "regular" | "over";
  concerns: string[];
  height_cm?: number | null;
  build?: "slim" | "average" | "muscular" | "heavy" | null;
  shoulders?: "narrow" | "average" | "broad" | null;
  legs?: "short" | "average" | "long" | null;
  routines?: unknown; // 모양 확인은 todayRoutines에서
};

const BODY_LABEL: Record<string, string> = {
  slim: "마른 편", average: "보통", muscular: "근육형", heavy: "통통한 편",
  narrow: "좁은 편", broad: "넓은 편", short: "짧은 편", long: "긴 편",
};

/** 키·체격·어깨·다리 중 아는 것만 "키 175cm, 체격 마른 편, 어깨 좁은 편" */
function bodyLine(p: Profile) {
  const parts = [
    p.height_cm ? `키 ${p.height_cm}cm` : "",
    p.build ? `체격 ${BODY_LABEL[p.build]}` : "",
    p.shoulders ? `어깨 ${BODY_LABEL[p.shoulders]}` : "",
    p.legs ? `다리 ${BODY_LABEL[p.legs]}` : "",
  ].filter(Boolean);
  return parts.length ? `실제 체형: ${parts.join(", ")}. 이 체형에 맞는 기장·핏·볼륨으로 골라.` : "";
}

// 같은 실루엣이라도 남녀 체형 특징과 스타일링 방향이 다름 (예: 하이웨이스트는 여성 공식)
const SILHOUETTE_GUIDE: Record<Profile["body_set"], Record<string, string>> = {
  female: {
    straight: "단단한 실루엣(상체에 볼륨이 있고 탄탄함) → 깔끔한 정핏·심플한 디자인이 어울림, 부해 보이는 레이어링은 피하기",
    wave: "부드러운 실루엣(상체가 가늘고 하체에 무게) → 짧은 기장 상의·하이웨이스트·가벼운 소재로 시선을 위로",
    natural: "시원한 실루엣(어깨가 넓고 골격이 도드라짐, 팔다리가 김) → 여유 있는 오버핏·루즈한 실루엣이 어울림",
  },
  male: {
    straight: "단단한 실루엣(상체가 두껍고 근육형) → 정핏 셔츠·니트로 깔끔하게, 상체에 볼륨을 더하는 두꺼운 레이어링은 피하기",
    wave: "부드러운 실루엣(골격이 가늘고 어깨가 좁은 마른 편) → 도톰한 소재·레이어드·어깨선이 살아 있는 아우터로 상체에 볼륨, 너무 큰 오버핏은 피하기",
    natural: "시원한 실루엣(어깨가 넓고 골격이 큼) → 여유 있는 오버핏·루즈핏, 린넨·워싱처럼 자연스러운 소재가 어울림",
  },
};
const FIT_LABEL = { slim: "슬림핏", regular: "레귤러핏", over: "오버핏" } as const;

function profileLines(profile: Profile | null, learnedFit: string | null) {
  if (!profile) return [];
  return [
    profile.silhouette ? `체형: ${SILHOUETTE_GUIDE[profile.body_set]?.[profile.silhouette] ?? ""}` : "",
    bodyLine(profile),
    `평소 선호하는 핏: ${FIT_LABEL[profile.fit]}`,
    profile.concerns.length ? `신경 쓰는 부분: ${profile.concerns.join(", ")}` : "",
    learnedFit ? `최근 실제로 입겠다고 고른 옷은 주로 '${learnedFit}' 핏이야. 이 경향을 존중해.` : "",
  ];
}

/** 최근 30일 "이거 입을래요"한 코디의 옷 핏 중 가장 많은 것 (충분히 쌓였을 때만) */
function learnedFitFrom(acceptedItemIds: string[][], items: Item[]) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const counts = new Map<string, number>();
  let total = 0;
  for (const ids of acceptedItemIds) {
    for (const id of ids) {
      const fit = byId.get(id)?.tags.fit;
      if (!fit) continue;
      counts.set(fit, (counts.get(fit) ?? 0) + 1);
      total++;
    }
  }
  const [top, n] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  return total >= 6 && n / total >= 0.5 ? top : null;
}

async function pickWithLLM(input: {
  weather: TodayWeather;
  formalityLabel: string;
  events: string[];
  needOuter: boolean;
  cands: Record<string, Item[]>;
  avoidCombo: string[];
  profile: Profile | null;
  learnedFit: string | null;
  gaps: { category: string; lack: Lack }[];
  wardrobeColors: string[];
}) {
  const who = input.profile?.body_set === "female" ? "여성" : input.profile?.body_set === "male" ? "남성" : "";
  const prompt = [
    `너는 ${who ? who + " " : ""}데일리룩 스타일리스트야. 아래 후보 옷들 중에서 오늘 입을 조합 하나를 골라.`,
    ...profileLines(input.profile, input.learnedFit),
    `날씨: 최저 ${input.weather.min}도(보통 아침 6~9시), 최고 ${input.weather.max}도(보통 오후 2~3시), 강수확률 ${input.weather.pop}%${input.weather.rain ? ", 비 예보 있음" : ""}`,
    `일정: ${input.events.length ? input.events.join(", ") : "특별한 일정 없음"} (${input.formalityLabel})`,
    input.needOuter
      ? "아침저녁이 쌀쌀하거나 일교차가 커서 아우터는 반드시 골라. 낮에 벗어도 상의만으로 괜찮아야 해."
      : "아우터는 필요할 때만 골라.",
    "색 조합이 자연스럽고, 상의·하의 핏 밸런스가 맞는 걸 우선해. 체형·선호가 있으면 이유에 자연스럽게 녹여서 말해(체형을 평가하는 말투는 금지).",
    input.avoidCombo.length ? `직전에 추천한 조합(${input.avoidCombo.join(", ")})과는 최소 2개 이상 다르게 골라.` : "",
    ...input.gaps.map((g) =>
      g.lack === "none"
        ? `옷장에 ${CAT_KO[g.category]}가 하나도 없어.`
        : `주의: 오늘 기온에 맞는 두께의 ${CAT_KO[g.category]}가 옷장에 없어 (가진 건 전부 ${g.lack === "thin" ? "더 얇아" : "더 두꺼워"}). ` +
          `후보는 그나마 가까운 거야. ${g.lack === "thin" ? "따뜻하다고 말하지 말고, 껴입기 같은 보완 방법을" : "시원하다고 말하지 말고, 소매 걷기 같은 보완 방법을"} 이유나 팁에 솔직하게 써.`),
    input.gaps.length
      ? `buy에는 부족한 종류(${input.gaps.map(gapLabel).join(", ")})마다 하나씩, 옷장에 많은 색(${input.wardrobeColors.join(", ")})과 잘 어울리는 옷을 제안해.`
      : "buy는 빈 배열로.",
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
  return JSON.parse(text) as {
    top: string; bottom: string; outer?: string | null; shoes?: string | null;
    reason: string; whys?: { id: string; why: string }[]; tip: string;
    buy?: { category: string; name: string; why: string }[];
  };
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

    // 날씨는 오래 걸려서 먼저 출발만 시키고, 옷장부터 확인
    const weatherP = fetchTodayWeather(lat, lon);
    weatherP.catch(() => {}); // 옷이 부족해 일찍 끝나도 처리 안 된 거부로 남지 않게

    const since = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10);
    const monthAgo = new Date(Date.now() - 30 * 86400_000).toISOString();
    const [itemsRes, logsRes, profileRes, acceptedRes] = await Promise.all([
      admin.from("items").select("*").eq("user_id", user.id),
      admin.from("wear_logs").select("item_id, worn_on").eq("user_id", user.id).gte("worn_on", since),
      admin.from("profiles").select("body_set, silhouette, fit, concerns, height_cm, build, shoulders, legs, routines").eq("user_id", user.id).maybeSingle(),
      admin.from("outfits").select("item_ids").eq("user_id", user.id).eq("accepted", true).gte("created_at", monthAgo),
    ]);
    if (itemsRes.error) throw itemsRes.error;
    const items = (itemsRes.data ?? []) as Item[];

    // 상의·하의가 없으면 날씨를 기다리지 않고 바로 안내
    if (!items.some((i) => i.category === "top") || !items.some((i) => i.category === "bottom")) {
      return json({ error: "need_more_items", message: "추천하려면 상의와 하의를 최소 1벌씩 등록해주세요" }, 422);
    }

    // Gemini 호출 전에 일일 쿼터 확인
    const limited = await checkDailyQuota(admin, "outfits", user.id, DAILY_LIMIT,
      `추천은 하루 ${DAILY_LIMIT}번까지 받을 수 있어요. 내일 다시 시도해주세요.`);
    if (limited) return limited;

    const weather = await weatherP;

    const today = Date.parse(new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10));
    const recentlyWorn = new Map<string, number>();
    for (const l of logsRes.data ?? []) {
      const ago = Math.round((today - Date.parse(l.worn_on)) / 86400_000);
      recentlyWorn.set(l.item_id, Math.min(ago, recentlyWorn.get(l.item_id) ?? Infinity));
    }

    // 규칙으로 후보 추리기
    const w = warmthRules(weather);
    const routines = todayRoutines((profileRes.data as Profile | null)?.routines, new Date(today).getUTCDay());
    const f = formalityRule(events, routines);
    const schedules = [...routines.map((r) => r.title), ...events]; // 고정 일정 + 캘린더 (화면 요약에도 씀)
    const gaps = (["outer", "top", "bottom"] as const)
      .filter((c) => c !== "outer" || w.needOuter)
      .map((category) => ({ category, lack: lackFor(category, items, w[category]) }))
      .filter((g): g is { category: "outer" | "top" | "bottom"; lack: Lack } => !!g.lack);
    // 아우터가 얇으면 상의로 보완: 껴입기 좋은 두꺼운 쪽으로
    if (gaps.some((g) => g.category === "outer" && g.lack === "thin")) w.top = [Math.min(5, w.top[0] + 1), 5];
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
        weather, formalityLabel: f.label, events: schedules, needOuter: w.needOuter && cands.outer.length > 0,
        cands, avoidCombo: previousItemIds,
        profile: (profileRes.data as Profile | null) ?? null,
        learnedFit: learnedFitFrom((acceptedRes.data ?? []).map((o) => o.item_ids as string[]), items),
        gaps,
        wardrobeColors: topColors(items),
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
      gaps.some((g) => g.category === "outer" && g.lack === "thin") ? "아우터가 오늘 날씨엔 얇아요. 안에 니트를 껴입으세요." : "",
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
      const why = pick?.whys?.find((w) => w.id === i.id)?.why ?? null; // LLM이 못 골라 규칙으로 넣은 옷은 없음
      return { ...i, imageUrl: data?.signedUrl ?? null, why };
    }));

    // 사면 좋을 옷: 부족한 종류만 (LLM 제안이 없으면 규칙으로 기본 문구)
    const buy = gaps.map((g) => {
      const s = pick?.buy?.find((b) => b.category === g.category);
      return { category: g.category, lack: g.lack, name: s?.name ?? gapLabel(g), why: s?.why ?? null };
    });

    return json({ outfit, items: withUrls, weather, schedules, buy, tip: pick?.tip || fallbackTip });
  } catch (e) {
    console.error(e);
    // PostgrestError 등 Error가 아닌 객체도 메시지가 보이게
    const message = e instanceof Error ? e.message : (e as { message?: string })?.message ?? JSON.stringify(e);
    return json({ error: "internal", message }, 500);
  }
});

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
