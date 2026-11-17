// AI 호출 비용 기록 (migrations/014_ai_usage.sql). 실패해도 본래 기능은 계속 (기록은 부가 기능)
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export type UsageMeta = { userId: string | null; fn: string; step: string };

/** Gemini 응답(json)의 usageMetadata를 ai_usage에 한 줄 */
export async function logUsage(admin: SupabaseClient, meta: UsageMeta, model: string, json: { usageMetadata?: Record<string, unknown> }) {
  const u = json?.usageMetadata;
  if (!u) return;
  const { error } = await admin.from("ai_usage").insert({
    user_id: meta.userId, fn: meta.fn, step: meta.step, model,
    input_tokens: u.promptTokenCount ?? null, output_tokens: u.candidatesTokenCount ?? null, usage: u,
  });
  if (error) console.error("ai_usage insert failed:", error.message);
}
