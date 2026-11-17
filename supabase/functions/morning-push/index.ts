// 아침 알림에 그날 코디: pg_cron이 5분마다 부름 (migrations/015_morning_push.sql)
// 알림 시각이 된 사용자마다 → recommend-outfit으로 추천 계산(그 사용자로) → morning_recs에 저장 → Apple 푸시(APNs)로 보냄
// 앱은 알림을 누르면 저장된 추천을 기다림 없이 보여줌. 캘린더 일정은 기기에만 있어서 고정 일정만 반영됨
// 시크릿: CRON_SECRET, APNS_KEY_ID, APNS_PRIVATE_KEY(.p8 내용), APPLE_TEAM_ID, APPLE_CLIENT_ID(번들 ID)
import { createClient } from "npm:@supabase/supabase-js@2";
import { signES256 } from "../_shared/jwt.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SUPABASE_URL, SERVICE_KEY);
const CRON_SECRET = Deno.env.get("CRON_SECRET");
const TOPIC = Deno.env.get("APPLE_CLIENT_ID") ?? "com.dripcast.ios";
const WINDOW = 10; // 알림 시각부터 이 분 안에 돌면 보냄 (5분마다 실행 + 한 번 놓쳐도 다음에)
const SEOUL = { lat: 37.5665, lon: 126.978 }; // 위치를 모르면 서울 날씨

type Due = { user_id: string; push_token: string; push_env: "sandbox" | "production" | null; last_lat: number | null; last_lon: number | null };
type Rec = {
  weather: { min: number; max: number; pop: number; rain: boolean };
  items: { category: string; color: string; tags: { name_ko?: string } }[];
};

Deno.serve(async (req) => {
  if (!CRON_SECRET || req.headers.get("x-cron-secret") !== CRON_SECRET) return json({ error: "unauthorized" }, 401);
  try {
    const kst = new Date(Date.now() + 9 * 3600_000);
    const today = kst.toISOString().slice(0, 10);
    const nowMin = kst.getUTCHours() * 60 + kst.getUTCMinutes();

    // 알림 시각이 (지금 - 10분, 지금] 사이이고 푸시 토큰이 있는 사용자
    const { data: due, error } = await admin.from("profiles")
      .select("user_id, push_token, push_env, last_lat, last_lon")
      .not("push_token", "is", null)
      .lte("alarm_minutes", nowMin).gt("alarm_minutes", nowMin - WINDOW);
    if (error) throw error;
    if (!due?.length) return json({ due: 0 });

    // 오늘 이미 보낸 사람 빼기 (5분마다 돌아서 같은 창에 두 번 걸림)
    const { data: done } = await admin.from("morning_recs").select("user_id").eq("date", today).in("user_id", due.map((d) => d.user_id));
    const sent = new Set((done ?? []).map((d) => d.user_id));
    const todo = (due as Due[]).filter((d) => !sent.has(d.user_id));

    const auth = await apnsToken(); // 한 번 만든 인증 토큰을 이번 실행 동안 같이 씀 (1시간 유효)
    // DB 오류는 Error가 아니라 { message } 객체라 message를 꺼냄
    const results = await Promise.all(todo.map((u) => sendMorning(u, today, auth).catch((e) => ({ user: u.user_id, error: e?.message ?? String(e) }))));
    return json({ due: due.length, results });
  } catch (e) {
    console.error(e);
    return json({ error: "internal", message: e instanceof Error ? e.message : String(e) }, 500);
  }
});

async function sendMorning(u: Due, today: string, auth: string | null) {
  // 1) 그 사용자로 추천 (게이트웨이는 서비스 키로 통과, 함수 안에서는 x-cron-secret으로 사용자 지정)
  const res = await fetch(`${SUPABASE_URL}/functions/v1/recommend-outfit`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${SERVICE_KEY}`, "x-cron-secret": CRON_SECRET! },
    body: JSON.stringify({ asUser: u.user_id, lat: u.last_lat ?? SEOUL.lat, lon: u.last_lon ?? SEOUL.lon, events: [] }),
  });
  if (!res.ok) throw new Error(`recommend ${res.status}: ${await res.text()}`);
  const rec = (await res.json()) as Rec;

  // 2) 저장 (앱이 알림을 누르면 이걸 바로 보여줌). 저장이 곧 "오늘 보냄" 표시
  const { error } = await admin.from("morning_recs").upsert({ user_id: u.user_id, date: today, rec });
  if (error) throw error;

  // 3) 푸시
  if (!auth) return { user: u.user_id, push: "skipped: no APNS keys" };
  const status = await push(u, auth, morningText(rec));
  // 410 = 앱을 지웠거나 토큰이 바뀜 → 다시 보내지 않게 지움
  if (status === 410) await admin.from("profiles").update({ push_token: null }).eq("user_id", u.user_id);
  return { user: u.user_id, push: status };
}

/** "오늘 11°→16° · 비 60%" / "네이비 니트 가디건 + 화이트 셔츠 + 생지 데님" */
export function morningText(rec: Rec) {
  const { min, max, pop, rain } = rec.weather;
  const ORDER = ["outer", "top", "bottom"];
  const names = rec.items
    .filter((i) => ORDER.includes(i.category))
    .sort((a, b) => ORDER.indexOf(a.category) - ORDER.indexOf(b.category))
    .map((i) => i.tags.name_ko ?? i.color);
  return {
    title: `오늘 ${min}°→${max}°${rain || pop >= 60 ? ` · 비 ${pop}%` : ""}`,
    body: names.length ? `${names.join(" + ")} 어때요?` : "오늘 입을 옷을 골라뒀어요",
  };
}

/** APNs 인증 토큰 (.p8 키로 서명한 JWT). 키가 없으면 null → 추천만 저장하고 푸시는 건너뜀 */
async function apnsToken() {
  const keyId = Deno.env.get("APNS_KEY_ID");
  const pem = Deno.env.get("APNS_PRIVATE_KEY");
  const teamId = Deno.env.get("APPLE_TEAM_ID");
  if (!keyId || !pem || !teamId) return null;
  return signES256({ kid: keyId }, { iss: teamId, iat: Math.floor(Date.now() / 1000) }, pem);
}

async function push(u: Due, auth: string, text: { title: string; body: string }) {
  const host = u.push_env === "production" ? "api.push.apple.com" : "api.sandbox.push.apple.com"; // 개발 빌드는 sandbox
  const res = await fetch(`https://${host}/3/device/${u.push_token}`, {
    method: "POST",
    headers: {
      authorization: `bearer ${auth}`,
      "apns-topic": TOPIC,
      "apns-push-type": "alert",
      "apns-priority": "10",
      "content-type": "application/json",
    },
    body: JSON.stringify({ aps: { alert: text, sound: "default" }, type: "morning" }),
  });
  if (!res.ok) console.error("apns", res.status, await res.text());
  return res.status;
}

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
