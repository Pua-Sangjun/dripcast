// 기록 탭: 날마다 "이거 입을래요"한 코디 (그날 실루엣 그림·날씨·옷·추천 이유)
import { supabase } from "./supabase";

type Weather = { min: number; max: number; pop: number; rain: boolean };

export type DayLook = {
  date: string; // YYYY-MM-DD (한국 날짜)
  outfitId: string;
  itemIds: string[];
  reason: string;
  weather: Weather | null;
  dressedUrl: string | null;
  dressedKey: string | null; // 그림 캐시 키 (서명 URL은 매번 바뀜)
};

const KST = 9 * 3600_000;
const kstDate = (iso: string) => new Date(Date.parse(iso) + KST).toISOString().slice(0, 10);

/**
 * 기간 안의 날짜별 코디 (하루에 여러 번 골랐으면 마지막 것), 오래된 날부터.
 * 날짜는 created_at을 한국 시간으로 (outfits.date는 서버 UTC 기준이라 아침 추천이 전날로 찍힘)
 */
async function loadLooks(fromIso: string, toIso: string): Promise<DayLook[]> {
  const { data, error } = await supabase.from("outfits")
    .select("id, item_ids, reason, weather, dressed_path, created_at")
    .eq("accepted", true).gte("created_at", fromIso).lt("created_at", toIso)
    .order("created_at", { ascending: true });
  if (error) throw error;

  const rows = data ?? [];
  const paths = rows.map((r) => r.dressed_path).filter((p): p is string => !!p);
  const { data: signed } = paths.length
    ? await supabase.storage.from("garments").createSignedUrls(paths, 60 * 60)
    : { data: [] };
  const urlOf = new Map(paths.map((p, n) => [p, signed?.[n]?.signedUrl ?? null]));

  const byDate = new Map<string, DayLook>();
  for (const r of rows) {
    const date = kstDate(r.created_at);
    byDate.set(date, {
      date,
      outfitId: r.id,
      itemIds: r.item_ids ?? [],
      reason: r.reason ?? "",
      weather: r.weather ?? null,
      dressedUrl: r.dressed_path ? urlOf.get(r.dressed_path) ?? null : null,
      dressedKey: r.dressed_path ?? null,
    });
  }
  return [...byDate.values()];
}

/** 그 달의 날짜(1~31) → 코디 */
export async function loadMonth(year: number, month: number): Promise<Map<number, DayLook>> {
  const from = new Date(Date.UTC(year, month - 1, 1) - KST).toISOString();
  const to = new Date(Date.UTC(year, month, 1) - KST).toISOString();
  const looks = await loadLooks(from, to);
  return new Map(looks.map((l) => [Number(l.date.slice(8, 10)), l]));
}

/** 최근 120일 중 오늘과 기온이 비슷했던 날의 코디 (아침·낮 기온 차이 합이 6도 이내, 가까운 순 3개, 오늘 제외) */
export async function loadSimilar(today: { min: number; max: number }): Promise<DayLook[]> {
  const now = Date.now();
  const looks = await loadLooks(new Date(now - 120 * 86400_000).toISOString(), new Date(now).toISOString());
  const todayDate = kstDate(new Date(now).toISOString());
  const gap = (w: Weather) => Math.abs(w.min - today.min) + Math.abs(w.max - today.max);
  return looks
    .filter((l): l is DayLook & { weather: Weather } => !!l.weather && l.date !== todayDate && gap(l.weather) <= 6)
    .sort((a, b) => gap(a.weather) - gap(b.weather))
    .slice(0, 3);
}
