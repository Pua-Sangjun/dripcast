// 옷 사진 → (1) 태깅 → (2) 상품컷 생성(선택) → (3) 저장 → 응답 뒤 (4) 컷 검증·다시 처리(백그라운드)
// 배포: supabase functions deploy register-garment
// 시크릿: supabase secrets set GEMINI_API_KEY=...

import { createClient } from "npm:@supabase/supabase-js@2";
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
    material: { type: "STRING", description: "best guess of fabric from texture and the product name, e.g. linen, cotton twill, light denim, heavy denim, wool, knit, leather, nylon" },
    details: { type: "ARRAY", items: { type: "STRING" }, description: "logos, pockets, zippers, tabs and their positions" },
    // 사진만으로는 린넨 바지와 면 바지가 같은 두께로 찍혀서, 소재별 기준을 적어 둠
    warmth: { type: "INTEGER", description: "1 = summer only (linen, seersucker, thin nylon, short sleeves), 2 = spring/summer (thin cotton, light denim), 3 = all-season (regular denim, chino twill, light knit), 4 = autumn/winter (wool, corduroy, thick knit, leather), 5 = heavy winter (padding, heavy wool coat)" },
    formality: { type: "INTEGER", description: "1 = loungewear/gym ... 5 = suit/interview" },
    name_ko: { type: "STRING", description: "짧은 한국어 이름, 예: 차콜 피그먼트 반팔티" },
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
              ? ` The user says this item is: "${title}". Use it for name_ko: brand + product name ` +
                "(Korean if given in Korean), without shop name, product codes, sizes or option text."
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

async function downloadB64(path: string) {
  const { data, error } = await admin.storage.from("garments").download(path);
  if (error || !data) throw error ?? new Error(`download failed: ${path}`);
  return encodeBase64(new Uint8Array(await data.arrayBuffer()));
}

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

    const { itemId, originalPath, cutoutPath, cutoutAltPath, recheck, title } = await req.json();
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
    const tags = await tagGarment(imgB64, mime, user.id, typeof title === "string" ? title.trim().slice(0, 200) : undefined);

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
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
