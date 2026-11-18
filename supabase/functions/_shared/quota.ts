// 유저별 일일 쿼터 (Gemini 비용 남용 방지)
// 한도는 시크릿으로 조정: DAILY_REGISTER_LIMIT, DAILY_RECOMMEND_LIMIT
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

/** 오늘 0시(KST)를 UTC ISO 문자열로 */
function kstMidnightIso() {
  const kstNow = new Date(Date.now() + 9 * 3600_000);
  kstNow.setUTCHours(0, 0, 0, 0);
  return new Date(kstNow.getTime() - 9 * 3600_000).toISOString();
}

/** 오늘 table에 쌓인 내 행 수가 limit 이상이면 429 응답, 아니면 null */
export async function checkDailyQuota(
  admin: SupabaseClient,
  table: "items" | "outfits" | "ai_usage",
  userId: string,
  limit: number,
  message: string,
): Promise<Response | null> {
  const { count, error } = await admin
    .from(table)
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("created_at", kstMidnightIso());
  if (error) throw error;
  if ((count ?? 0) < limit) return null;
  return new Response(
    JSON.stringify({ error: "daily_limit", message, limit }),
    { status: 429, headers: { "Content-Type": "application/json" } },
  );
}

export const envLimit = (name: string, fallback: number) => {
  const n = Number(Deno.env.get(name));
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

// 기능별 한도와 별개로 사용자당 하루 Gemini 호출 상한 (옷을 지웠다 다시 등록·다시 검증·스타일 정리처럼 기능별 한도를 피해 가는 길까지 막음)
// 옷 50벌 등록(벌당 2~3회) + 추천 30번이 들어가는 크기
const AI_DAILY_LIMIT = envLimit("DAILY_AI_LIMIT", 300);
export const checkAiQuota = (admin: SupabaseClient, userId: string) =>
  checkDailyQuota(admin, "ai_usage", userId, AI_DAILY_LIMIT, "오늘은 AI를 많이 썼어요. 내일 다시 시도해주세요.");
