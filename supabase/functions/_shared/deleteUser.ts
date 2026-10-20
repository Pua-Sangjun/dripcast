// 회원 데이터 삭제: 사진 파일(원본·컷·썸네일·상품컷·입힌 그림) → 계정
// 계정을 지우면 items / wear_logs / outfits / profiles 는 on delete cascade로 함께 삭제됨
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

async function listAll(admin: SupabaseClient, prefix: string) {
  const names: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await admin.storage.from("garments").list(prefix, { limit: 1000, offset });
    if (error) throw error;
    names.push(...(data ?? []).map((f) => `${prefix}/${f.name}`));
    if (!data || data.length < 1000) return names;
  }
}

export async function deleteUserAndData(admin: SupabaseClient, userId: string) {
  const folders = ["originals", "products", "dressed"].map((f) => `${f}/${userId}`);
  const files = (await Promise.all(folders.map((p) => listAll(admin, p)))).flat();
  for (let i = 0; i < files.length; i += 100) {
    const { error } = await admin.storage.from("garments").remove(files.slice(i, i + 100));
    if (error) throw error;
  }
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) throw error;
  return files.length;
}

/** 카카오 쪽 연결도 끊기 (어드민 키 필요). 실패해도 탈퇴는 계속 진행 */
export async function unlinkKakao(kakaoUserId: string) {
  const key = Deno.env.get("KAKAO_ADMIN_KEY");
  if (!key) return { skipped: "no KAKAO_ADMIN_KEY" };
  const res = await fetch("https://kapi.kakao.com/v1/user/unlink", {
    method: "POST",
    headers: {
      Authorization: `KakaoAK ${key}`,
      "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
    },
    body: new URLSearchParams({ target_id_type: "user_id", target_id: kakaoUserId }),
  });
  if (!res.ok) console.error("kakao unlink failed", res.status, await res.text());
  return { status: res.status };
}
