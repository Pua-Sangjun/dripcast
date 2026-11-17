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

/**
 * Apple 로그인 연결 끊기 (심사 필수). 앱이 탈퇴 직전 받은 일회용 코드 → Apple에서 토큰 교환 → 그 토큰 철회.
 * 시크릿: APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY(.p8 내용), APPLE_CLIENT_ID(기본 com.dripcast.ios).
 * 키가 없거나 실패해도 탈퇴는 계속 진행
 */
export async function revokeApple(code: string) {
  const teamId = Deno.env.get("APPLE_TEAM_ID");
  const keyId = Deno.env.get("APPLE_KEY_ID");
  const pem = Deno.env.get("APPLE_PRIVATE_KEY");
  const clientId = Deno.env.get("APPLE_CLIENT_ID") ?? "com.dripcast.ios";
  if (!teamId || !keyId || !pem) return { skipped: "no APPLE keys" };

  const secret = await appleClientSecret({ teamId, keyId, clientId, pem });
  const form = (fields: Record<string, string>) => ({
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: secret, ...fields }),
  });

  const tokenRes = await fetch("https://appleid.apple.com/auth/token", form({ code, grant_type: "authorization_code" }));
  if (!tokenRes.ok) {
    console.error("apple token failed", tokenRes.status, await tokenRes.text());
    return { status: tokenRes.status };
  }
  const { refresh_token, access_token } = await tokenRes.json();
  const res = await fetch("https://appleid.apple.com/auth/revoke", form(
    refresh_token ? { token: refresh_token, token_type_hint: "refresh_token" } : { token: access_token, token_type_hint: "access_token" },
  ));
  if (!res.ok) console.error("apple revoke failed", res.status, await res.text());
  return { status: res.status };
}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Apple에 보내는 client_secret: .p8 키로 서명한 5분짜리 JWT (ES256) */
export async function appleClientSecret(p: { teamId: string; keyId: string; clientId: string; pem: string }) {
  // 시크릿에 줄바꿈이 \n 글자로 들어가는 경우도 있어서 머리·꼬리 줄과 공백을 모두 떼고 본문만
  const body = p.pem.replace(/\\n/g, "\n").replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const now = Math.floor(Date.now() / 1000);
  const enc = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = `${enc({ alg: "ES256", kid: p.keyId })}.${enc({ iss: p.teamId, iat: now, exp: now + 300, aud: "https://appleid.apple.com", sub: p.clientId })}`;
  // WebCrypto ECDSA 서명은 r||s 64바이트(JWT가 요구하는 형식 그대로)
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(unsigned)));
  return `${unsigned}.${b64url(sig)}`;
}
