// 옷 사진 → (1) 태깅 → (2) 상품컷 생성(선택) → (3) 저장 → 응답 뒤 (4) 컷 검증·다시 처리(백그라운드)
// 배포: supabase functions deploy register-garment
// 시크릿: supabase secrets set GEMINI_API_KEY=...

import { createClient } from "npm:@supabase/supabase-js@2";
import { decode as decodePng } from "npm:fast-png@6";
import { checkAiQuota, checkDailyQuota, envLimit } from "../_shared/quota.ts";
import { decodeBase64, encodeBase64 } from "../_shared/base64.ts";
import { logUsage } from "../_shared/usage.ts";


const GEMINI_KEY = Deno.env.get("GEMINI_API_KEY")!;
const TAG_MODEL = Deno.env.get("TAG_MODEL") ?? "gemini-3.5-flash-lite";
const IMAGE_MODEL = Deno.env.get("IMAGE_MODEL") ?? "gemini-nano-banana-2.1";
// AI 상품컷은 기본 꺼짐 (배경 제거는 기기에서 무료로). 켜려면 시크릿 PRODUCT_SHOT=on
const PRODUCT_SHOT = Deno.env.get("PRODUCT_SHOT") === "on";
const BG_HEX = "#F4F4F4";
// 배경 제거는 기기에서, 서버는 태깅만 하므로 처음 옷장 채우기에 넉넉하게
const DAILY_LIMIT = envLimit("DAILY_REGISTER_LIMIT", 50);

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

// ---------- 1. 태깅 ----------
type Tags = {
  category: "top" | "bottom" | "outer" | "shoes" | "accessory";
  type: string;
  color: string;
  pattern: string;
  neckline: string | null;
  fit: string;
  material?: string;
  details: string[];
  warmth: number;
  formality: number;
  name_ko: string;
  brand?: string | null;
};

// 두께(따뜻함) 기준: 종류별로 구체적으로. 예전엔 패딩·맥코트·가디건이 다 4로 매겨져 영하에 맥코트가 나왔음
const WARMTH_GUIDE =
  "How warm it is when worn in Korea. Judge by garment TYPE first, then fabric thickness seen in the photo. " +
  "OUTERWEAR: 5 = deep winter (down/padded puffer, shearling/mustang, heavy thick wool coat like duffle or long double wool coat), " +
  "4 = early winter, calm days (single wool mac/balmacaan coat, quilted or fleece-lined jacket, lined trench), " +
  "3 = autumn/spring (leather jacket, denim jacket, blazer, cardigan, hoodie or zip-up, unlined trench), " +
  "COATS vary a lot, so decide with these clues (more warm clues = higher): fabric looks thick and stiff at hem/collar edge vs thin and drapey; " +
  "name says heavy wool, melton, cashmere, wool 70%+ (warm) vs cotton, polyester, trench (light); quilted/padded/fur lining; " +
  "long length below the knee; high/fur collar, hood, double-breasted. Thin drapey cotton coat = 3, wool-blend single mac = 4, thick long wool or lined coat = 5. " +
  "2 = mild (windbreaker, light shirt-jacket, thin cardigan), 1 = summer cover-up. " +
  "TOPS: 1 = short sleeves, linen; 2 = thin long-sleeve tee, shirt; 3 = sweatshirt, light knit; 4 = thick or chunky knit, turtleneck wool, fleece; 5 = rarely (heavy lined knit). " +
  "BOTTOMS: 1 = shorts, linen; 2 = thin cotton, light denim, slacks; 3 = regular denim, chino twill; 4 = wool trousers, corduroy, thick denim; 5 = fleece-lined or padded pants. " +
  "SHOES/ACCESSORIES: 1~5 by how warm (sandals 1, sneakers 2, boots 4, shearling boots 5; scarf/muffler 4, beanie/gloves 4).";

const TAG_SCHEMA = {
  type: "OBJECT",
  properties: {
    category: { type: "STRING", enum: ["top", "bottom", "outer", "shoes", "accessory"] },
    type: { type: "STRING", description: "snake_case, e.g. short_sleeve_tshirt, denim_jacket, wide_slacks" },
    color: { type: "STRING", description: "precise color name, e.g. charcoal gray, navy, off-white" },
    pattern: { type: "STRING", description: "e.g. solid, stripe, check, washed/pigment-dyed" },
    neckline: { type: "STRING", nullable: true },
    fit: { type: "STRING", description: "slim, regular, oversized, wide ..." },
    material: { type: "STRING", description: "best guess of fabric from texture and the product name, e.g. linen, cotton twill, light denim, heavy denim, wool, knit, leather, nylon" },
    details: { type: "ARRAY", items: { type: "STRING" }, description: "logos, pockets, zippers, tabs and their positions" },
    // 사진만으로는 린넨 바지와 면 바지가 같은 두께로 찍혀서, 소재별 기준을 적어 둠
    warmth: { type: "INTEGER", description: WARMTH_GUIDE },
    formality: { type: "INTEGER", description: "1 = loungewear/gym ... 5 = suit/interview" },
    name_ko: { type: "STRING", description: "짧은 한국어 상품 이름 (브랜드 빼고), 예: 차콜 피그먼트 반팔티" },
    brand: { type: "STRING", nullable: true, description: "브랜드 이름 (상품명·로고로 알 수 있을 때만, 한국어 표기가 있으면 한국어 예: 드로우핏). 모르면 null" },
  },
  required: ["category", "type", "color", "pattern", "fit", "details", "warmth", "formality", "name_ko"],
};

async function tagGarment(imgB64: string, mime: string, userId: string, title?: string): Promise<Tags> {
  const body = {
    contents: [{
      parts: [
        { inline_data: { mime_type: mime, data: imgB64 } },
        {
          text:
            "You are tagging a single clothing item for a wardrobe app. " +
            "Ignore the background, hangers, hands and other objects. " +
            "Describe only the main garment. Be precise about color and visible details." +
            // 상품 링크·상품명으로 등록하면 사진 설명 대신 실제 상품명을 이름으로
            (title
              ? ` The user says this item is: "${title}". Use it: name_ko = the product name only (Korean if given in Korean), ` +
                "WITHOUT the brand, collaboration tags like [A X B], shop name, product codes, sizes or option text. brand = the brand (e.g. 드로우핏)."
              : ""),
        },
      ],
    }],
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: TAG_SCHEMA,
      temperature: 0.2,
    },
  };
  const json = await callGemini(TAG_MODEL, body, userId, "tag");
  const text = json.candidates?.[0]?.content?.parts?.find((p: any) => p.text)?.text;
  if (!text) throw new Error("tagging: empty response");
  return JSON.parse(text);
}

// ---------- 1-1. 두께(따뜻함) 판단 ----------
// 숫자를 한 번에 찍게 하면 애매할 때 3으로 몰리고 린넨·면 같은 핵심을 놓침 →
// 원본 사진을 한 단계 위 모델로 "관찰"(소재·원단 두께·안감·입는 계절)시키고, 점수는 코드가 정함
const WARMTH_MODEL = Deno.env.get("WARMTH_MODEL") ?? "gemini-3.5-flash";
const SEASON_WARMTH = { summer: 1, spring_summer: 2, spring_fall: 3, early_winter: 4, deep_winter: 5 } as const;
// 앱이 색 칩으로 보여주는 이름들 (ItemFacts의 COLORS와 맞춤). 자유롭게 쓰게 하면 "dark teal"처럼 흔치 않은 이름이 나옴
// AI는 색 이름(색상)만 고르고, 진하기는 배경 지운 사진에서 잰 실제 색(hex)으로 앱이 정함
// 값 = 그 색의 표준색 (앱 ItemFacts COLORS와 같은 값). 잰 색이 이와 너무 다르면 엉뚱한 부분을 잰 것으로 봄. multicolor는 재지 않음
const FASHION_COLORS: Record<string, string | null> = {
  black: "#1C1C1E", white: "#FFFFFF", ivory: "#F4EFE3", cream: "#F3E9D2", gray: "#9A9CA1", charcoal: "#3F4247", navy: "#1F2A44",
  indigo: "#2B3A67", denim: "#3B5682", blue: "#4A6FA5", teal: "#2F7F7F", mint: "#A8D8C4", green: "#3E7B50", olive: "#5B5F3A",
  khaki: "#5B5F3A", beige: "#D9C6A5", camel: "#B5874E", brown: "#6B4A32", burgundy: "#6E1F2E", red: "#C8323A", pink: "#EBAFC0",
  orange: "#E8833A", yellow: "#F2D249", purple: "#8C6BB1", multicolor: null,
};
const WARMTH_SCHEMA = {
  type: "OBJECT",
  properties: {
    material: { type: "STRING", enum: ["linen", "seersucker", "thin_cotton", "cotton", "denim", "corduroy", "fleece", "knit", "wool", "cashmere", "leather", "shearling", "nylon", "polyester", "down_padding", "other"], description: "main fabric, judged from the texture in the photo and the name" },
    thickness: { type: "STRING", enum: ["thin", "medium", "thick"], description: "fabric thickness seen at hems, collar, folds and drape" },
    lining: { type: "STRING", enum: ["none", "regular", "quilted", "fleece_or_fur", "padded"] },
    season: {
      type: "STRING",
      enum: ["summer", "spring_summer", "spring_fall", "early_winter", "deep_winter"],
      description: "When Koreans would actually wear this in Seoul weather. summer: 25°C+. spring_summer: 18~25°C. spring_fall: 10~18°C (cardigans, hoodies, leather/denim jackets, light knits, regular jeans). " +
        "early_winter: 3~10°C, calm days (wool mac coat, thick knit, wool trousers, corduroy). deep_winter: below 3°C or windy (puffer, shearling, thick long wool coat, fleece-lined pants). " + WARMTH_GUIDE,
    },
    color: {
      type: "STRING",
      enum: Object.keys(FASHION_COLORS),
      description: "The main color, as the nearest common fashion color a shopper would use. Ignore lighting and shadows.",
    },
  },
  required: ["material", "thickness", "lining", "season", "color"],
};

async function assessWarmth(imgB64: string, mime: string, category: string, name: string, userId: string, fabric?: string): Promise<{ warmth: number; color: string }> {
  const json = await callGemini(WARMTH_MODEL, {
    contents: [{ parts: [
      { inline_data: { mime_type: mime, data: imgB64 } },
      { text: `One ${category} item${name ? ` named "${name}"` : ""}.` +
        (fabric ? ` The shop page says the fabric is: ${fabric}. Trust this over the photo for material.` : "") +
        " Look closely at the fabric texture and thickness, then answer." },
    ] }],
    generationConfig: { responseMimeType: "application/json", responseSchema: WARMTH_SCHEMA, temperature: 0 },
  }, userId, "warmth");
  const text = json.candidates?.[0]?.content?.parts?.find((p: any) => p.text)?.text;
  const o = JSON.parse(text);
  // 상품 페이지에 린넨이 30% 이상이면 린넨 옷 (사진으론 면과 구분이 안 돼서 글을 믿음)
  const linen = Number(fabric?.match(/(?:린넨|리넨|linen)\s*(\d{1,3})%/i)?.[1] ?? 0);
  if (linen >= 30) o.material = "linen";
  return { warmth: warmthFrom(o), color: o.color };
}

/** 관찰 → 점수. 계절 답이 기본, 관찰과 어긋나면 바로잡음 (린넨은 여름옷, 패딩·털 안감은 한겨울) */
export function warmthFrom(o: { material: string; thickness: string; lining: string; season: keyof typeof SEASON_WARMTH }) {
  let w: number = SEASON_WARMTH[o.season] ?? 3;
  if (o.material === "linen" || o.material === "seersucker") w = Math.min(w, 2);
  if (o.material === "down_padding" || o.material === "shearling" || o.lining === "padded" || o.lining === "fleece_or_fur") w = Math.max(w, 5);
  if (o.lining === "quilted") w = Math.max(w, 4);
  if (o.thickness === "thin") w = Math.min(w, 3);
  return w;
}

// ---------- 2. 상품컷 생성 ----------
function productPrompt(t: Tags) {
  return [
    "Recreate the garment in this photo as a clean e-commerce product photo.",
    `Item: ${t.color} ${t.type.replaceAll("_", " ")}, ${t.fit} fit, ${t.pattern}.`,
    t.details.length ? `Keep these details exactly as they are: ${t.details.join("; ")}.` : "",
    "Requirements:",
    "- Front view, laid flat, neatly shaped, no wrinkles, centered with even margins",
    `- Solid ${BG_HEX} background with a very soft, subtle shadow`,
    "- Preserve the EXACT color, fabric texture, logo size and position",
    "- No hanger, no mannequin, no person, no props, no added text or logos",
    "- Square 1:1 composition",
  ].filter(Boolean).join("\n");
}

async function generateProductShot(imgB64: string, mime: string, tags: Tags, userId: string) {
  const body = {
    contents: [{
      parts: [
        { inline_data: { mime_type: mime, data: imgB64 } },
        { text: productPrompt(tags) },
      ],
    }],
    generationConfig: {
      responseModalities: ["IMAGE"],
      imageConfig: { aspectRatio: "1:1" },
    },
  };
  const json = await callGemini(IMAGE_MODEL, body, userId, "product_shot");
  const part = json.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData || p.inline_data);
  const data = part?.inlineData ?? part?.inline_data;
  if (!data?.data) throw new Error("image: no image returned");
  return { bytes: decodeBase64(data.data), mime: data.mimeType ?? data.mime_type ?? "image/png" };
}

// ---------- 4. 컷 검증 (응답 보낸 뒤 서버에서 계속, 앱을 꺼도 진행) ----------
// 기기가 만든 후보 A(그대로) / B(그림자까지 지움)를 원본과 비교해 깨끗한 쪽을 고르고, 둘 다 문제면 그 옷만 AI 상품컷으로
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

const CHECK_SCHEMA = {
  type: "OBJECT",
  properties: {
    best: { type: "STRING", enum: ["A", "B", "none"] },
    problems: {
      type: "ARRAY",
      items: { type: "STRING", enum: ["shadow", "hanger", "background", "person", "cut_off", "other"] },
      description: "problems of cutout A (empty if A is clean)",
    },
  },
  required: ["best", "problems"],
};

const thumbOf = (p: string) => p.replace(/(\.[a-z]+)$/, ".thumb$1");
const removeWithThumbs = (paths: string[]) => admin.storage.from("garments").remove(paths.flatMap((p) => [p, thumbOf(p)]));

async function downloadBytes(path: string) {
  const { data, error } = await admin.storage.from("garments").download(path);
  if (error || !data) throw error ?? new Error(`download failed: ${path}`);
  return new Uint8Array(await data.arrayBuffer());
}
const downloadB64 = async (path: string) => encodeBase64(await downloadBytes(path));

/**
 * 배경 지운 PNG에서 옷 부분(불투명 픽셀)의 실제 색 "#rrggbb". 못 재면 null
 * 주름 그림자 때문에 가운데 값은 실제보다 어두움(흰 티가 밝기 90 정도) → 밝기순으로 줄 세워 65~75% 구간(빛을 제대로 받은 원단) 평균.
 * 맨 위(로고·하이라이트)는 안 씀. 밝기순으로 픽셀째 고르니 색상(R·G·B 비율)은 그대로
 */
export function measureColor(png: Uint8Array): string | null {
  const img = decodePng(png);
  if (img.depth !== 8 || img.channels !== 4) return null;
  const d = img.data, n = d.length / 4, step = Math.max(1, Math.floor(n / 20000)); // 2만 개 정도만 뽑아 봄
  const px: [number, number, number, number][] = []; // [밝기, r, g, b]
  for (let i = 0; i < n; i += step) {
    const [r, g, b, a] = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2], d[i * 4 + 3]];
    if (a > 200) px.push([0.2126 * r + 0.7152 * g + 0.0722 * b, r, g, b]);
  }
  if (px.length < 50) return null;
  px.sort((x, y) => x[0] - y[0]);
  const band = px.slice(Math.floor(px.length * 0.65), Math.ceil(px.length * 0.75));
  const avg = (k: number) => Math.round(band.reduce((t, p) => t + p[k], 0) / band.length);
  return "#" + [avg(1), avg(2), avg(3)].map((v) => v.toString(16).padStart(2, "0")).join("");
}
/** 사람 눈 기준 밝기 L* (0~100) */
function lightness(hex: string) {
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y;
}

// 이름에 밝기가 정해진 색. 블루·데님처럼 연한 것부터 진한 것까지 같은 이름인 색은 밝기가 많이 달라도 정상(연청·생지)
const FIXED_TONE = new Set(["black", "white", "ivory", "cream", "charcoal", "navy"]);

/** 잰 색을 믿을 수 있으면 그 색, 아니면 null. 밝기가 정해진 색인데 35 이상 다르면 다른 부분(검은 신발의 흰 밑창, 흰 티의 큰 프린트)을 잰 것 */
export function trustedHex(color: string, hex: string | null) {
  const ref = FASHION_COLORS[color];
  if (!hex || !ref) return null; // 목록 밖 이름·멀티컬러는 재지 않음
  return FIXED_TONE.has(color) && Math.abs(lightness(hex) - lightness(ref)) >= 35 ? null : hex;
}

// 앱이 올린 320px 썸네일로 잼 (원본 컷의 1/5 크기라 내려받기·풀기가 빠름). 썸네일이 없으면 원본 컷
const measureAt = (path: string | null): Promise<string | null> =>
  path
    ? downloadBytes(thumbOf(path)).catch(() => downloadBytes(path)).then(measureColor).catch(() => null)
    : Promise.resolve(null);

async function checkCutouts(imgB64: string, mime: string, a: string, b: string | null, userId: string) {
  const parts: unknown[] = [
    { text: "Original photo of one clothing item:" },
    { inline_data: { mime_type: mime, data: imgB64 } },
    { text: "Cutout A (background removed; light gray or transparent = removed):" },
    { inline_data: { mime_type: "image/png", data: await downloadB64(a) } },
  ];
  if (b) parts.push({ text: "Cutout B:" }, { inline_data: { mime_type: "image/png", data: await downloadB64(b) } });
  parts.push({
    text:
      "Pick the cutout that shows ONLY the main garment cleanly: no leftover shadow, no hanger or hook, " +
      "no background patches, no person or body part (face, hair, skin, hands, legs), no other clothing or shoes, " +
      "and nothing of the garment missing compared to the original " +
      "(sleeves, cuffs, collar, hems and contrast-colored parts must be intact). " +
      (b ? "If A and B are equally clean, pick A. " : "There is only A, so answer A or none. ") +
      "If none is clean, answer none.",
  });
  const json = await callGemini(TAG_MODEL, {
    contents: [{ parts }],
    generationConfig: { responseMimeType: "application/json", responseSchema: CHECK_SCHEMA, temperature: 0 },
  }, userId, "check");
  const text = json.candidates?.[0]?.content?.parts?.find((p: any) => p.text)?.text;
  if (!text) throw new Error("check: empty response");
  const r = JSON.parse(text) as { best: "A" | "B" | "none"; problems: string[] };
  const best = r.best === "B" && !b ? "A" : r.best;
  const problems = r.problems ?? [];
  // A를 고르면서 A의 문제(사람·옷걸이 등)를 같이 적는 경우가 있음 → 깨끗하지 않으니 AI 상품컷으로
  return { best: best === "A" && problems.length ? "none" as const : best, problems };
}

async function verifyCutout(p: {
  itemId: string; userId: string; imgB64: string; mime: string; tags: Tags; cutout: string; alt: string | null;
  previous?: string | null; // 다시 검증일 때 그전에 보여주던 컷 (새 컷으로 바뀌면 지움)
}) {
  try {
    const check = await checkCutouts(p.imgB64, p.mime, p.cutout, p.alt, p.userId);
    const patch: Record<string, unknown> = { tags: { ...p.tags, cutout_check: { ...check, at: new Date().toISOString() } } };
    const drop: string[] = p.previous && p.previous !== p.cutout ? [p.previous] : [];

    if (check.best === "B" && p.alt) {
      patch.cutout_path = p.alt;
      drop.push(p.cutout);
    } else {
      patch.cutout_path = p.cutout;
      if (p.alt) drop.push(p.alt);
    }
    if (check.best === "none") {
      try {
        const shot = await generateProductShot(p.imgB64, p.mime, p.tags, p.userId);
        const productPath = `products/${p.userId}/${p.itemId}.png`;
        const { error } = await admin.storage.from("garments").upload(productPath, shot.bytes, { contentType: shot.mime, upsert: true });
        if (error) throw error;
        Object.assign(patch, { product_path: productPath, cutout_path: null, display: "product" }); // 보여주는 순서가 컷 → 상품컷이라 컷을 비움
        drop.push(p.cutout);
      } catch (e) {
        console.error("fallback product shot failed:", e);
        patch.display = "original"; // 컷은 남겨둬서 사용자가 상세에서 직접 바꿀 수 있음
      }
    }

    // 그사이 사용자가 옷을 지웠으면 0행이라 아무 일 없음
    const { error } = await admin.from("items").update(patch).eq("id", p.itemId).eq("user_id", p.userId);
    if (error) throw error;
    if (drop.length) await removeWithThumbs(drop);
    console.log(`cutout check ${p.itemId}: ${check.best} [${check.problems.join(",")}]`);
  } catch (e) {
    console.error("cutout check failed:", e); // 검증 실패 = 지금 컷 그대로
  }
}

/** Gemini 호출 + 비용 기록 (step: tag / check / product_shot) */
async function callGemini(model: string, body: unknown, userId: string, step: string) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_KEY },
      body: JSON.stringify(body),
    },
  );
  if (!res.ok) throw new Error(`${model} ${res.status}: ${await res.text()}`);
  const json = await res.json();
  await logUsage(admin, { userId, fn: "register-garment", step }, model, json);
  return json;
}

// ---------- 핸들러 ----------
Deno.serve(async (req) => {
  try {
    // 호출한 사용자 확인
    const jwt = req.headers.get("Authorization")?.replace("Bearer ", "");
    const { data: { user } } = await admin.auth.getUser(jwt);
    if (!user) return json({ error: "unauthorized" }, 401);

    const { itemId, originalPath, cutoutPath, cutoutAltPath, recheck, title, rewarm, fabric: rawFabric, splitTitle } = await req.json();

    // 상품 페이지 제목 → 상품명·브랜드 (옷 상세 이름 칸에 링크를 넣을 때). 쇼핑몰마다 형식이 달라 규칙 대신 태깅과 같은 기준의 AI로
    if (typeof splitTitle === "string") {
      const limited = await checkAiQuota(admin, user.id);
      if (limited) return limited;
      const json = await callGemini(TAG_MODEL, {
        contents: [{ parts: [{ text:
          `A shop page title: "${splitTitle.slice(0, 200)}". ` +
          "name_ko = the product name only (Korean if given in Korean), WITHOUT the brand, collaboration tags like [A X B], shop name, product codes, sizes or option text like [블루]. " +
          "brand = the brand as written (Korean if given, e.g. 드로우핏), or null if there is none." }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: { type: "OBJECT", properties: { name_ko: { type: "STRING" }, brand: { type: "STRING", nullable: true } }, required: ["name_ko"] },
          temperature: 0,
        },
      }, user.id, "split_title");
      const text = json.candidates?.[0]?.content?.parts?.find((p: any) => p.text)?.text;
      const r = JSON.parse(text ?? "{}");
      return json_({ name: String(r.name_ko ?? "").trim(), brand: r.brand ? String(r.brand).trim() : null });
    }
    const fabric = typeof rawFabric === "string" ? rawFabric.slice(0, 120) : undefined; // 상품 페이지 소재 혼용률 (링크 등록)

    // 두께 다시 매기기: 내 옷 전부를 새 판단(assessWarmth, 원본 사진)으로
    if (rewarm) {
      const limited = await checkAiQuota(admin, user.id);
      if (limited) return limited;
      // itemId가 있으면 그 옷만 (옷 상세에서 링크로 소재를 알게 됐을 때)
      let q = admin.from("items").select("id, category, color, original_path, cutout_path, warmth, tags").eq("user_id", user.id);
      if (typeof itemId === "string") q = q.eq("id", itemId);
      const { data: rows } = await q;
      const list = rows ?? [];
      const changed: { id: string; name: string; from: number; to: number; colorFrom: string; colorTo: string; hex: string | null }[] = [];
      for (let i = 0; i < list.length; i += 4) { // 4개씩 (Gemini 분당 한도)
        await Promise.all(list.slice(i, i + 4).map(async (it) => {
          try {
            const name = (it.tags as Tags)?.name_ko ?? "";
            const [r, measured] = await Promise.all([
              assessWarmth(await downloadB64(it.original_path), "image/jpeg", it.category, name, user.id, (it.tags as { fabric?: string })?.fabric),
              measureAt(it.cutout_path),
            ]);
            const oldHex = (it.tags as { hex?: string })?.hex ?? null;
            const hex = trustedHex(r.color, measured);
            if (r.warmth !== it.warmth || r.color !== it.color || hex !== oldHex) {
              const { hex: _, ...rest } = it.tags as { hex?: string };
              const tags = { ...rest, warmth: r.warmth, color: r.color, ...(hex && { hex }) };
              await admin.from("items").update({ warmth: r.warmth, color: r.color, tags }).eq("id", it.id).eq("user_id", user.id);
              changed.push({ id: it.id, name, from: it.warmth, to: r.warmth, colorFrom: it.color, colorTo: r.color, hex });
            }
          } catch (e) {
            console.error("rewarm", it.id, e);
          }
        }));
      }
      return json({ total: list.length, changed });
    }
    const mine = (p: unknown) => (typeof p === "string" && p.startsWith(`originals/${user.id}/`) ? p : null);

    // 다시 검증: 이미 등록된 옷의 새 컷 후보를 검증만 (태깅·쿼터 없음). 앱이 예전 옷을 다시 처리할 때 씀
    if (recheck) {
      const cutout = mine(cutoutPath);
      const { data: item } = await admin.from("items").select("original_path, cutout_path, tags").eq("id", itemId).eq("user_id", user.id).maybeSingle();
      if (!cutout || !item) return json({ error: "invalid item" }, 400);
      const aiLimited = await checkAiQuota(admin, user.id); // 검증이 이미지 생성까지 이어질 수 있어서
      if (aiLimited) return aiLimited;
      const { data: file, error: dlErr } = await admin.storage.from("garments").download(item.original_path);
      if (dlErr || !file) throw dlErr ?? new Error("download failed");
      EdgeRuntime.waitUntil(verifyCutout({
        itemId, userId: user.id, imgB64: encodeBase64(new Uint8Array(await file.arrayBuffer())), mime: file.type || "image/jpeg",
        tags: item.tags as Tags, cutout, alt: mine(cutoutAltPath), previous: item.cutout_path,
      }));
      return json({ ok: true });
    }

    if (!originalPath?.startsWith(`originals/${user.id}/`)) {
      return json({ error: "invalid path" }, 400);
    }
    // 기기에서 배경을 지운 PNG (없거나 경로가 이상하면 무시)
    const cutout = mine(cutoutPath);
    const alt = cutout ? mine(cutoutAltPath) : null; // 그림자까지 지운 후보 (검증에서 고르면 교체)

    // Gemini 호출 전에 일일 쿼터 확인
    const limited = await checkDailyQuota(admin, "items", user.id, DAILY_LIMIT,
      `옷 등록은 하루 ${DAILY_LIMIT}벌까지 가능해요. 내일 다시 시도해주세요.`) ?? await checkAiQuota(admin, user.id);
    if (limited) {
      await removeWithThumbs([originalPath, ...[cutout, alt].filter((p): p is string => !!p)]); // 앱이 먼저 올린 사진 정리
      return limited;
    }

    // 원본 다운로드
    const { data: file, error: dlErr } = await admin.storage.from("garments").download(originalPath);
    if (dlErr || !file) throw dlErr ?? new Error("download failed");
    const mime = file.type || "image/jpeg";
    const imgB64 = encodeBase64(new Uint8Array(await file.arrayBuffer()));

    // 1) 태깅
    const measuring = measureAt(cutout); // AI 태깅과 동시에 (기다리는 시간이 늘지 않게)
    const tags = await tagGarment(imgB64, mime, user.id, typeof title === "string" ? title.trim().slice(0, 200) : undefined);
    const judged = await assessWarmth(imgB64, mime, tags.category, tags.name_ko, user.id, fabric).catch(() => null);
    if (judged) Object.assign(tags, { warmth: judged.warmth, color: judged.color });
    const hex = trustedHex(tags.color, await measuring);
    if (hex) (tags as Tags & { hex?: string }).hex = hex;
    if (fabric) (tags as Tags & { fabric?: string }).fabric = fabric; // 다시 매길 때도 쓰게 남김

    // 2) 상품컷 — 실패해도 원본으로 등록은 진행 (폴백)
    let productPath: string | null = null;
    if (PRODUCT_SHOT) try {
      const shot = await generateProductShot(imgB64, mime, tags, user.id);
      productPath = `products/${user.id}/${itemId}.png`;
      const { error: upErr } = await admin.storage
        .from("garments")
        .upload(productPath, shot.bytes, { contentType: shot.mime, upsert: true });
      if (upErr) throw upErr;
    } catch (e) {
      console.error("product shot failed:", e);
      productPath = null;
    }

    // 3) DB 저장
    const { data: item, error: insErr } = await admin.from("items").insert({
      id: itemId,
      user_id: user.id,
      original_path: originalPath,
      product_path: productPath,
      cutout_path: cutout,
      display: productPath || cutout ? "product" : "original",
      category: tags.category,
      type: tags.type,
      color: tags.color,
      warmth: clamp(tags.warmth),
      formality: clamp(tags.formality),
      tags,
    }).select().single();
    if (insErr) throw insErr;

    // 응답은 지금 컷으로 바로 보내고, 검증·다시 처리는 뒤에서 (끝나면 사진이 바뀌어 있음)
    if (cutout && !productPath) {
      EdgeRuntime.waitUntil(verifyCutout({ itemId, userId: user.id, imgB64, mime, tags, cutout, alt }));
    } else if (alt) {
      await removeWithThumbs([alt]); // 상품컷을 쓰는 경우 후보는 필요 없음
    }

    // 앱에서 바로 보여줄 서명 URL
    const sign = async (p: string | null) =>
      p ? (await admin.storage.from("garments").createSignedUrl(p, 60 * 60)).data?.signedUrl ?? null : null;

    return json({
      item,
      originalUrl: await sign(originalPath),
      productUrl: await sign(productPath),
    });
  } catch (e) {
    console.error(e);
    // PostgrestError 등 Error가 아닌 객체도 메시지가 보이게
    const message = e instanceof Error ? e.message : (e as { message?: string })?.message ?? JSON.stringify(e);
    return json({ error: "internal", message }, 500);
  }
});

const clamp = (n: number) => Math.min(5, Math.max(1, Math.round(n)));
const json_ = (b: unknown, status = 200) => json(b, status);
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
