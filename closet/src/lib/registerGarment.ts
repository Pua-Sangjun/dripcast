import * as ImageManipulator from "expo-image-manipulator";
import * as Crypto from "expo-crypto";
import { decode } from "base64-arraybuffer";
import { supabase } from "./supabase";

export type RegisterResult = {
  item: {
    id: string;
    category: string;
    type: string;
    color: string;
    warmth: number;
    formality: number;
    display: "product" | "original";
    tags: { name_ko: string; details: string[] } & Record<string, unknown>;
  };
  originalUrl: string | null;
  productUrl: string | null;
};

/** 사진 URI → 리사이즈 → 업로드 → Edge Function(태깅+상품컷) */
export async function registerGarment(photoUri: string): Promise<RegisterResult> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("로그인이 필요해요");

  // 1) 1024px로 줄여서 업로드 비용·생성 시간 절약
  const resized = await ImageManipulator.manipulateAsync(
    photoUri,
    [{ resize: { width: 1024 } }],
    { compress: 0.85, format: ImageManipulator.SaveFormat.JPEG, base64: true },
  );

  // 2) 원본 업로드
  const itemId = Crypto.randomUUID();
  const originalPath = `originals/${user.id}/${itemId}.jpg`;
  const { error: upErr } = await supabase.storage
    .from("garments")
    .upload(originalPath, decode(resized.base64!), { contentType: "image/jpeg" });
  if (upErr) throw upErr;

  // 3) 태깅 + 상품컷 생성
  const { data, error } = await supabase.functions.invoke<RegisterResult>("register-garment", {
    body: { itemId, originalPath },
  });
  if (error) {
    // 429(daily_limit) 등 서버 메시지를 그대로 보여주기
    const body = await (error as any).context?.json?.().catch(() => null);
    throw new Error(body?.message ?? error.message);
  }
  if (!data) throw new Error("등록 실패");
  return data;
}

/** 사용자가 원본/상품컷 중 고른 걸 저장 */
export async function setDisplay(itemId: string, display: "product" | "original") {
  const { error } = await supabase.from("items").update({ display }).eq("id", itemId);
  if (error) throw error;
}
