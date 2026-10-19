import * as ImageManipulator from "expo-image-manipulator";
import * as Crypto from "expo-crypto";
import { decode } from "base64-arraybuffer";
import { supabase } from "./supabase";
import { AppError, toAppError } from "./errors";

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
  if (!user) throw new AppError("auth", "로그인이 풀렸어요. 앱을 다시 열어주세요");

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
  if (upErr) throw new AppError("network", "사진을 올리지 못했어요. 인터넷 연결을 확인해주세요");

  // 3) 태깅 + 상품컷 생성
  const { data, error } = await supabase.functions.invoke<RegisterResult>("register-garment", {
    body: { itemId, originalPath },
  });
  if (error) throw await toAppError(error);
  if (!data) throw new AppError("unknown", "옷을 등록하지 못했어요. 다시 시도해주세요");
  return data;
}

/** 사용자가 원본/상품컷 중 고른 걸 저장 */
export async function setDisplay(itemId: string, display: "product" | "original") {
  const { error } = await supabase.from("items").update({ display }).eq("id", itemId);
  if (error) throw new AppError("unknown", "저장하지 못했어요. 다시 시도해주세요");
}
