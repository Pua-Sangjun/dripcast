// 회원 탈퇴 (App Store 규정: 회원가입이 있는 앱은 앱 안에서 탈퇴 가능해야 함)
// 카카오·Apple 연결 해제 → 사진 파일 삭제 → 계정 삭제(기록은 cascade)
// 입력: { appleCode? } = Apple 로그인 사용자가 탈퇴 직전 받은 일회용 코드 (Apple 토큰 철회용)

import { createClient } from "npm:@supabase/supabase-js@2";
import { deleteUserAndData, revokeApple, unlinkKakao } from "../_shared/deleteUser.ts";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

Deno.serve(async (req) => {
  try {
    const jwt = req.headers.get("Authorization")?.replace("Bearer ", "");
    const { data: { user } } = await admin.auth.getUser(jwt);
    if (!user) return json({ error: "unauthorized" }, 401);

    // 카카오 회원번호 = 카카오 identity의 provider_id
    const kakao = user.identities?.find((i) => i.provider === "kakao");
    const kakaoId = (kakao?.identity_data?.provider_id ?? kakao?.identity_data?.sub ?? kakao?.id) as string | undefined;
    const kakaoResult = kakaoId ? await unlinkKakao(kakaoId) : null;

    const { appleCode } = await req.json().catch(() => ({}));
    const isApple = user.identities?.some((i) => i.provider === "apple");
    const appleResult = isApple && typeof appleCode === "string" ? await revokeApple(appleCode).catch((e) => ({ error: String(e) })) : null;

    const removedFiles = await deleteUserAndData(admin, user.id);
    return json({ ok: true, removedFiles, kakao: kakaoResult, apple: appleResult });
  } catch (e) {
    console.error(e);
    const message = e instanceof Error ? e.message : (e as { message?: string })?.message ?? JSON.stringify(e);
    return json({ error: "internal", message }, 500);
  }
});

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
