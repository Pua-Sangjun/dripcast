import * as Location from "expo-location";
// SDK 58부터 기존 API는 메인 엔트리에서 호출 시 예외 → legacy 엔트리 사용
import * as Calendar from "expo-calendar/legacy";
import { supabase } from "./supabase";

export type RecItem = {
  id: string;
  category: "top" | "bottom" | "outer" | "shoes" | "accessory";
  color: string;
  tags: { name_ko?: string };
  imageUrl: string | null;
};

export type Recommendation = {
  outfit: { id: string; item_ids: string[]; reason: string };
  items: RecItem[];
  weather: { min: number; max: number; pop: number; rain: boolean };
  tip: string;
};

// 위치 권한 거부 시 서울(옥수동 근처) 기본값
const FALLBACK = { lat: 37.5403, lon: 127.0185 };

async function getCoords() {
  const { granted } = await Location.requestForegroundPermissionsAsync();
  if (!granted) return FALLBACK;
  try {
    const pos = await Location.getLastKnownPositionAsync() ?? await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
    return pos ? { lat: pos.coords.latitude, lon: pos.coords.longitude } : FALLBACK;
  } catch {
    // 위치를 못 잡는 경우(실내, 시뮬레이터 위치 미설정 등)도 기본값으로
    return FALLBACK;
  }
}

/** 오늘 기기 캘린더 일정 제목들 (권한 없으면 빈 배열) */
async function getTodayEventTitles(): Promise<string[]> {
  const { granted } = await Calendar.requestCalendarPermissionsAsync();
  if (!granted) return [];
  const cals = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const end = new Date(); end.setHours(23, 59, 59, 999);
  const events = await Calendar.getEventsAsync(cals.map((c) => c.id), start, end);
  return events.map((e) => e.title).filter(Boolean);
}

export async function fetchRecommendation(previousItemIds: string[] = []): Promise<Recommendation> {
  const [coords, events] = await Promise.all([getCoords(), getTodayEventTitles()]);
  const { data, error } = await supabase.functions.invoke<Recommendation>("recommend-outfit", {
    body: { ...coords, events, previousItemIds },
  });
  if (error) {
    // 422(need_more_items) 메시지를 그대로 보여주기
    const body = await (error as any).context?.json?.().catch(() => null);
    throw new Error(body?.message ?? error.message);
  }
  return data!;
}

/** "이거 입었어" → 착용 기록 + 추천 수락 표시 */
export async function markWorn(rec: Recommendation) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("로그인이 필요해요");
  const [logs, upd] = await Promise.all([
    supabase.from("wear_logs").insert(rec.outfit.item_ids.map((item_id) => ({ user_id: user.id, item_id }))),
    supabase.from("outfits").update({ accepted: true }).eq("id", rec.outfit.id),
  ]);
  if (logs.error) throw logs.error;
  if (upd.error) throw upd.error;
}
