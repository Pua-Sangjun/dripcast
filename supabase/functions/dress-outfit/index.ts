// 오늘의 코디를 사용자 실루엣에 입힌 그림 (AI 이미지 생성)
// 입력: { outfitId }   출력: { url, path, cached }
// 같은 실루엣 + 같은 옷 조합이면 예전에 만든 그림을 재사용
// 시크릿: GEMINI_API_KEY, (선택) DRESS_MODEL, DAILY_DRESS_LIMIT

import { createClient } from "npm:@supabase/supabase-js@2";
import { checkAiQuota, envLimit } from "../_shared/quota.ts";
import { logUsage } from "../_shared/usage.ts";

const GEMINI_KEY = Deno.env.get("GEMINI_API_KEY")!;
const DRESS_MODEL = Deno.env.get("DRESS_MODEL") ?? Deno.env.get("IMAGE_MODEL") ?? "gemini-nano-banana-2.1";
const DAILY_LIMIT = envLimit("DAILY_DRESS_LIMIT", 10); // 월 예산 2만 원 기준 (하루 10장 × 30일)

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const encodeBase64 = (bytes: Uint8Array) => {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
const decodeBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

type Item = {
  id: string;
  category: "top" | "bottom" | "outer" | "shoes" | "accessory";
  color: string;
  type: string;
  display: "product" | "original";
  original_path: string;
  product_path: string | null;
  cutout_path: string | null;
  tags: { name_ko?: string };
};

const LABEL: Record<string, string> = { outer: "outerwear", top: "top", bottom: "bottoms", shoes: "shoes" };
const ORDER = ["top", "bottom", "outer", "shoes"];

async function download(path: string) {
  const { data, error } = await admin.storage.from("garments").download(path);
  if (error || !data) throw error ?? new Error(`download failed: ${path}`);
  return { b64: encodeBase64(new Uint8Array(await data.arrayBuffer())), mime: data.type || "image/png" };
}

async function sha1(text: string) {
  const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 20);
}

function prompt(items: Item[], fitLabel: string) {
  return [
    "Image 1 is a cute, minimal flat vector mannequin illustration (featureless face, light grey body, thin outline, plain light grey background).",
    "The following images are real photos of clothing items. Dress the mannequin from Image 1 in ALL of these items, layered naturally as a person would wear them:",
    ...items.map((it, n) => `- Image ${n + 2}: ${LABEL[it.category]} — ${it.tags.name_ko ?? ""} (${it.color} ${it.type.replaceAll("_", " ")})`),
    "",
    "Rules:",
    "- Keep the mannequin's body shape, proportions, pose, head, and the exact same flat illustration style, line weight and background from Image 1.",
    "- Draw the clothes in the SAME flat vector illustration style (clean outlines, soft flat shading), not photorealistic.",
    "- Preserve each item's real color, pattern, length and key details (pockets, buttons, washing) so it is clearly recognizable.",
    `- Fit: ${fitLabel}. Clothes should drape naturally on the body (folded or flat-lay photos must be shown as worn).`,
    "- Outerwear is worn open over the top if both are given.",
    "- Do not add any items, accessories, text, logos, props, or a face. Full body visible, centered, same framing as Image 1.",
  ].join("\n");
}

Deno.serve(async (req) => {
  try {
    const jwt = req.headers.get("Authorization")?.replace("Bearer ", "");
    const { data: { user } } = await admin.auth.getUser(jwt);
    if (!user) return json({ error: "unauthorized" }, 401);

    const { outfitId } = await req.json();
    if (typeof outfitId !== "string") return json({ error: "outfitId required" }, 400);

    const [{ data: outfit }, { data: profile }] = await Promise.all([
      admin.from("outfits").select("id, item_ids, dressed_path").eq("id", outfitId).eq("user_id", user.id).maybeSingle(),
      admin.from("profiles").select("body_set, silhouette, fit").eq("user_id", user.id).maybeSingle(),
    ]);
    if (!outfit) return json({ error: "not_found" }, 404);
    if (!profile) return json({ error: "no_profile", message: "먼저 내 실루엣을 골라주세요" }, 422);

    const silhouette = `${profile.body_set}-${profile.silhouette ?? "wave"}`;
    const key = await sha1(`${silhouette}|${[...outfit.item_ids].sort().join(",")}`);

    // 1) 이미 만든 그림이 있으면 재사용 (이 코디 또는 같은 조합의 예전 코디)
    const reuse = outfit.dressed_path
      ? { dressed_path: outfit.dressed_path as string }
      : (await admin.from("outfits").select("dressed_path").eq("user_id", user.id).eq("dressed_key", key)
          .not("dressed_path", "is", null).limit(1).maybeSingle()).data;
    if (reuse?.dressed_path) {
      if (!outfit.dressed_path) {
        await admin.from("outfits").update({ dressed_path: reuse.dressed_path, dressed_key: key }).eq("id", outfit.id);
      }
      return json({ ...(await signed(reuse.dressed_path)), cached: true });
    }

    // 2) 하루 생성 한도 (재사용은 세지 않음)
    const kstMidnight = new Date(Date.now() + 9 * 3600_000);
    kstMidnight.setUTCHours(0, 0, 0, 0);
    const { count } = await admin.from("outfits").select("id", { count: "exact", head: true })
      .eq("user_id", user.id).gte("dressed_at", new Date(kstMidnight.getTime() - 9 * 3600_000).toISOString());
    if ((count ?? 0) >= DAILY_LIMIT) {
      return json({ error: "daily_limit", message: `입혀보기는 하루 ${DAILY_LIMIT}번까지예요. 내일 또 입혀볼게요` }, 429);
    }
    const aiLimited = await checkAiQuota(admin, user.id);
    if (aiLimited) return aiLimited;

    // 3) 실루엣 + 옷 사진(배경 지운 컷 우선) 준비
    const { data: rows } = await admin.from("items")
      .select("id, category, color, type, display, original_path, product_path, cutout_path, tags")
      .in("id", outfit.item_ids).eq("user_id", user.id);
    const items = ((rows ?? []) as Item[])
      .filter((i) => ORDER.includes(i.category))
      .sort((a, b) => ORDER.indexOf(a.category) - ORDER.indexOf(b.category));
    const [base, ...clothes] = await Promise.all([
      download(`silhouettes/${silhouette}.png`),
      ...items.map((i) => download(i.cutout_path ?? i.product_path ?? i.original_path)),
    ]);

    const fitLabel = { slim: "slim fit", regular: "regular fit", over: "relaxed oversized fit" }[profile.fit as string] ?? "regular fit";
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${DRESS_MODEL}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_KEY },
      body: JSON.stringify({
        contents: [{
          parts: [
            { inline_data: { mime_type: base.mime, data: base.b64 } },
            ...clothes.map((c) => ({ inline_data: { mime_type: c.mime, data: c.b64 } })),
            { text: prompt(items, fitLabel) },
          ],
        }],
        generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "9:16" } },
      }),
    });
    if (!res.ok) throw new Error(`${DRESS_MODEL} ${res.status}: ${await res.text()}`);
    const out = await res.json();
    await logUsage(admin, { userId: user.id, fn: "dress-outfit", step: "dress" }, DRESS_MODEL, out); // 비용 측정
    const part = out.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData || p.inline_data);
    const img = part?.inlineData ?? part?.inline_data;
    if (!img?.data) throw new Error("no image returned");

    // 4) 저장 + 기록
    const path = `dressed/${user.id}/${key}.png`;
    const { error: upErr } = await admin.storage.from("garments")
      .upload(path, decodeBase64(img.data), { contentType: img.mimeType ?? img.mime_type ?? "image/png", upsert: true });
    if (upErr) throw upErr;
    await admin.from("outfits")
      .update({ dressed_path: path, dressed_key: key, dressed_at: new Date().toISOString() })
      .eq("id", outfit.id);

    return json({ ...(await signed(path)), cached: false });
  } catch (e) {
    console.error(e);
    const message = e instanceof Error ? e.message : (e as { message?: string })?.message ?? JSON.stringify(e);
    return json({ error: "internal", message }, 500);
  }
});

async function signed(path: string) {
  const { data } = await admin.storage.from("garments").createSignedUrl(path, 60 * 60);
  return { url: data?.signedUrl ?? null, path };
}

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
