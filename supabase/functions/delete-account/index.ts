// 회원 탈퇴 (App Store 규정: 회원가입이 있는 앱은 앱 안에서 탈퇴 가능해야 함)
// 카카오 연결 해제 → 사진 파일 삭제 → 계정 삭제(기록은 cascade)

import { createClient } from "npm:@supabase/supabase-js@2";
import { deleteUserAndData, unlinkKakao } from "../_shared/deleteUser.ts";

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

    const removedFiles = await deleteUserAndData(admin, user.id);
    return json({ ok: true, removedFiles, kakao: kakaoResult });
  } catch (e) {
    console.error(e);
    const message = e instanceof Error ? e.message : (e as { message?: string })?.message ?? JSON.stringify(e);
    return json({ error: "internal", message }, 500);
  }
});

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
