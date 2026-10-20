// 옷 사진 → (1) 태깅 → (2) 상품컷 생성 → (3) 저장
// 배포: supabase functions deploy register-garment
// 시크릿: supabase secrets set GEMINI_API_KEY=...

import { createClient } from "npm:@supabase/supabase-js@2";
import { checkDailyQuota, envLimit } from "../_shared/quota.ts";

const encodeBase64 = (bytes: Uint8Array) => {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
const decodeBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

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
  details: string[];
  warmth: number;
  formality: number;
  name_ko: string;
};

const TAG_SCHEMA = {
  type: "OBJECT",
  properties: {
    category: { type: "STRING", enum: ["top", "bottom", "outer", "shoes", "accessory"] },
    type: { type: "STRING", description: "snake_case, e.g. short_sleeve_tshirt, denim_jacket, wide_slacks" },
    color: { type: "STRING", description: "precise color name, e.g. charcoal gray, navy, off-white" },
    pattern: { type: "STRING", description: "e.g. solid, stripe, check, washed/pigment-dyed" },
    neckline: { type: "STRING", nullable: true },
    fit: { type: "STRING", description: "slim, regular, oversized, wide ..." },
    details: { type: "ARRAY", items: { type: "STRING" }, description: "logos, pockets, zippers, tabs and their positions" },
    warmth: { type: "INTEGER", description: "1 = summer-thin ... 5 = heavy winter" },
    formality: { type: "INTEGER", description: "1 = loungewear/gym ... 5 = suit/interview" },
    name_ko: { type: "STRING", description: "짧은 한국어 이름, 예: 차콜 피그먼트 반팔티" },
  },
  required: ["category", "type", "color", "pattern", "fit", "details", "warmth", "formality", "name_ko"],
};

async function tagGarment(imgB64: string, mime: string): Promise<Tags> {
  const body = {
    contents: [{
      parts: [
        { inline_data: { mime_type: mime, data: imgB64 } },
        {
          text:
            "You are tagging a single clothing item for a wardrobe app. " +
            "Ignore the background, hangers, hands and other objects. " +
            "Describe only the main garment. Be precise about color and visible details.",
        },
      ],
    }],
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: TAG_SCHEMA,
      temperature: 0.2,
    },
  };
  const json = await callGemini(TAG_MODEL, body);
  const text = json.candidates?.[0]?.content?.parts?.find((p: any) => p.text)?.text;
  if (!text) throw new Error("tagging: empty response");
  return JSON.parse(text);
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

async function generateProductShot(imgB64: string, mime: string, tags: Tags) {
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
  const json = await callGemini(IMAGE_MODEL, body);
  const part = json.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData || p.inline_data);
  const data = part?.inlineData ?? part?.inline_data;
  if (!data?.data) throw new Error("image: no image returned");
  return { bytes: decodeBase64(data.data), mime: data.mimeType ?? data.mime_type ?? "image/png" };
}

async function callGemini(model: string, body: unknown) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_KEY },
      body: JSON.stringify(body),
    },
  );
  if (!res.ok) throw new Error(`${model} ${res.status}: ${await res.text()}`);
  return res.json();
}

// ---------- 핸들러 ----------
Deno.serve(async (req) => {
  try {
    // 호출한 사용자 확인
    const jwt = req.headers.get("Authorization")?.replace("Bearer ", "");
    const { data: { user } } = await admin.auth.getUser(jwt);
    if (!user) return json({ error: "unauthorized" }, 401);

    const { itemId, originalPath, cutoutPath } = await req.json();
    if (!originalPath?.startsWith(`originals/${user.id}/`)) {
      return json({ error: "invalid path" }, 400);
    }
    // 기기에서 배경을 지운 PNG (없거나 경로가 이상하면 무시)
    const cutout = typeof cutoutPath === "string" && cutoutPath.startsWith(`originals/${user.id}/`) ? cutoutPath : null;

    // Gemini 호출 전에 일일 쿼터 확인
    const limited = await checkDailyQuota(admin, "items", user.id, DAILY_LIMIT,
      `옷 등록은 하루 ${DAILY_LIMIT}벌까지 가능해요. 내일 다시 시도해주세요.`);
    if (limited) {
      await admin.storage.from("garments").remove([originalPath]); // 앱이 먼저 올린 원본 정리
      return limited;
    }

    // 원본 다운로드
    const { data: file, error: dlErr } = await admin.storage.from("garments").download(originalPath);
    if (dlErr || !file) throw dlErr ?? new Error("download failed");
    const mime = file.type || "image/jpeg";
    const imgB64 = encodeBase64(new Uint8Array(await file.arrayBuffer()));

    // 1) 태깅
    const tags = await tagGarment(imgB64, mime);

    // 2) 상품컷 — 실패해도 원본으로 등록은 진행 (폴백)
    let productPath: string | null = null;
    if (PRODUCT_SHOT) try {
      const shot = await generateProductShot(imgB64, mime, tags);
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
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
