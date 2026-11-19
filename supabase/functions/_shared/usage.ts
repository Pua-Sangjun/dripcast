import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

export type UsageMeta = { userId: string | null; fn: string; step: string };

export async function logUsage(admin: SupabaseClient, meta: UsageMeta, model: string, json: { usageMetadata?: Record<string, unknown> }) {
  const u = json?.usageMetadata;
  if (!u) return;
  const { error } = await admin.from("ai_usage").insert({
    user_id: meta.userId, fn: meta.fn, step: meta.step, model,
    input_tokens: u.promptTokenCount ?? null, output_tokens: u.candidatesTokenCount ?? null, usage: u,
  });
  if (error) console.error("ai_usage insert failed:", error.message);
}
