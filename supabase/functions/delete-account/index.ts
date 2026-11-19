// 회원 탈퇴 (App Store 규정: 회원가입이 있는 앱은 앱 안에서 탈퇴 가능해야 함)

import { createClient } from "npm:@supabase/supabase-js@2";
import { deleteUserAndData, revokeApple, unlinkKakao } from "../_shared/deleteUser.ts";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

Deno.serve(async (req) => {
  try {
    const jwt = req.headers.get("Authorization")?.replace("Bearer ", "");
    const { data: { user } } = await admin.auth.getUser(jwt);
    if (!user) return json({ error: "unauthorized" }, 401);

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
