// 회원 탈퇴: 내 사진 파일(원본·컷·썸네일·상품컷·입힌 그림)을 지우고 계정 삭제
// 계정을 지우면 items / wear_logs / outfits / profiles 는 on delete cascade로 함께 삭제됨
// (App Store 규정: 회원가입이 있는 앱은 앱 안에서 탈퇴 가능해야 함)

import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

/** 폴더 아래 파일 전부 (하위 폴더 없음) */
async function listAll(prefix: string) {
  const names: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await admin.storage.from("garments").list(prefix, { limit: 1000, offset });
    if (error) throw error;
    names.push(...(data ?? []).map((f) => `${prefix}/${f.name}`));
    if (!data || data.length < 1000) return names;
  }
}

Deno.serve(async (req) => {
  try {
    const jwt = req.headers.get("Authorization")?.replace("Bearer ", "");
    const { data: { user } } = await admin.auth.getUser(jwt);
    if (!user) return json({ error: "unauthorized" }, 401);

    const folders = ["originals", "products", "dressed"].map((f) => `${f}/${user.id}`);
    const files = (await Promise.all(folders.map(listAll))).flat();
    for (let i = 0; i < files.length; i += 100) {
      const { error } = await admin.storage.from("garments").remove(files.slice(i, i + 100));
      if (error) throw error;
    }

    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) throw error;
    return json({ ok: true, removedFiles: files.length });
  } catch (e) {
    console.error(e);
    const message = e instanceof Error ? e.message : (e as { message?: string })?.message ?? JSON.stringify(e);
    return json({ error: "internal", message }, 500);
  }
});

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
