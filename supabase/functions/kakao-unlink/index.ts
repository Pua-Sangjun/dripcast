// 카카오 연결 해제 웹훅: 사용자가 카카오 쪽(카카오톡 설정 → 연결된 서비스)에서 dripcast 연결을 끊으면
// 카카오가 이 주소로 알려줌 → 그 사용자의 사진·기록·계정을 삭제
// 카카오 콘솔 → 앱 설정 → 웹훅 → 연결 해제 웹훅에 이 함수 주소 등록 (GET/POST 모두 처리)
// JWT 없이 카카오가 직접 호출하므로 verify_jwt = false (config.toml), 대신 어드민 키로 검증

import { createClient } from "npm:@supabase/supabase-js@2";
import { deleteUserAndData } from "../_shared/deleteUser.ts";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const ADMIN_KEY = Deno.env.get("KAKAO_ADMIN_KEY");

Deno.serve(async (req) => {
  // 진짜 카카오가 보낸 요청인지: Authorization: KakaoAK {어드민 키}
  if (!ADMIN_KEY || req.headers.get("Authorization") !== `KakaoAK ${ADMIN_KEY}`) {
    return new Response("unauthorized", { status: 401 });
  }

  const params = req.method === "POST"
    ? new URLSearchParams(await req.text())
    : new URL(req.url).searchParams;
  const kakaoUserId = params.get("user_id");
  if (!kakaoUserId) return new Response("user_id required", { status: 400 });

  try {
    const { data: userId, error } = await admin.rpc("user_id_by_identity", { p_provider: "kakao", p_provider_id: kakaoUserId });
    if (error) throw error;
    if (userId) {
      const removed = await deleteUserAndData(admin, userId as string);
      console.log(`kakao unlink: deleted user ${userId} (${removed} files), referrer=${params.get("referrer_type")}`);
    } else {
      console.log(`kakao unlink: no user for kakao id ${kakaoUserId}`);
    }
    return new Response("ok", { status: 200 }); // 카카오는 200만 확인
  } catch (e) {
    console.error("kakao unlink failed", e);
    return new Response("error", { status: 500 }); // 실패하면 카카오가 다시 보내줄 수 있게
  }
});
