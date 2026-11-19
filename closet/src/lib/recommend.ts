import * as Location from "expo-location";
// SDK 58부터 기존 API는 메인 엔트리에서 호출 시 예외 → legacy 엔트리 사용
import * as Calendar from "expo-calendar/legacy";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "./supabase";
import { loadAlarm } from "./morningAlarm";
import { AppError, toAppError } from "./errors";
import { askContextPermissions } from "./permissions";

export type RecItem = {
  id: string;
  category: "top" | "bottom" | "outer" | "shoes" | "accessory";
  color: string;
  tags: { name_ko?: string };
  display: "product" | "original";
  original_path: string;
  product_path: string | null;
  cutout_path: string | null;
  imageUrl: string | null;
  why?: string | null; // 이 옷을 고른 이유 (예전에 받아둔 추천에는 없음)
};

export type Recommendation = {
  outfit: { id: string; item_ids: string[]; reason: string };
  items: RecItem[];
  weather: { min: number; max: number; pop: number; rain: boolean };
  schedules?: string[]; // 오늘 고정 일정 + 캘린더 일정 (예전에 받아둔 추천에는 없음)
  /** 오늘 기온에 맞는 두께가 옷장에 없을 때 사면 좋을 옷 (부족한 종류마다 하나) */
  buy?: { category: "outer" | "top" | "bottom"; lack: "thin" | "thick" | "none"; name: string; why: string | null }[];
  tip: string;
  /** 실루엣에 입힌 그림 (앱에서만 쓰는 값, dress-outfit 결과) */
  dressed?: { url: string; path: string };
};

// 위치 권한 거부 시 서울(옥수동 근처) 기본값
const FALLBACK = { lat: 37.5403, lon: 127.0185 };

async function getCoords(granted: boolean) {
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
async function getTodayEventTitles(granted: boolean): Promise<string[]> {
  if (!granted) return [];
  const cals = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const end = new Date(); end.setHours(23, 59, 59, 999);
  const events = await Calendar.getEventsAsync(cals.map((c) => c.id), start, end);
  return events.map((e) => e.title).filter(Boolean);
}

/** 상의·하의가 없으면 위치·날씨를 기다릴 필요 없이 바로 안내 (빈 옷장에서 스켈레톤이 오래 뜨지 않게) */
async function ensureEnoughItems() {
  const count = (category: string) =>
    supabase.from("items").select("id", { count: "exact", head: true }).eq("category", category);
  const [tops, bottoms] = await Promise.all([count("top"), count("bottom")]);
  if (tops.error || bottoms.error) return; // 확인 못 하면 서버에 맡김
  if (!tops.count || !bottoms.count) {
    throw new AppError("need_more_items", "상의와 하의를 한 벌씩 등록하면 추천해드릴게요");
  }
}

/** 위치는 최대 3초만 기다리고, 못 잡으면 기본 위치 */
const within = <T,>(ms: number, p: Promise<T>, fallback: T) =>
  Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);

/** save=false: 미리 받아두기용 (보여줄 때 saveTodayRec) */
export async function fetchRecommendation(previousItemIds: string[] = [], { save = true } = {}): Promise<Recommendation> {
  await ensureEnoughItems();
  const perm = await askContextPermissions();
  const [coords, events] = await Promise.all([
    within(3000, getCoords(perm.location), FALLBACK),
    getTodayEventTitles(perm.calendar).catch(() => []),
  ]);
  saveLocationForMorning(coords);
  const { data, error } = await supabase.functions.invoke<Recommendation>("recommend-outfit", {
    body: { ...coords, events, previousItemIds },
  });
  if (error) throw await toAppError(error);
  if (save) await saveTodayRec(data!, false);
  return data!;
}

export type CompareItem = { id: string; category: string; name: string; imageUrl: string | null };
export type CompareResult = {
  weather: { min: number; max: number };
  v1: { reason: string; items: CompareItem[] } | null;
  v2: { reason: string; vibe: string; point: string; items: CompareItem[]; others: { vibe: string; point: string; items: CompareItem[] }[] } | null;
};

/** 슈퍼어드민 전용: 같은 옷장·날씨로 지금 방식(v1)과 새 방식(v2) 추천을 나란히 (기록은 남지 않음) */
export async function compareRecommendations(): Promise<CompareResult> {
  const perm = await askContextPermissions();
  const [coords, events] = await Promise.all([
    within(3000, getCoords(perm.location), FALLBACK),
    getTodayEventTitles(perm.calendar).catch(() => []),
  ]);
  const { data, error } = await supabase.functions.invoke<CompareResult>("recommend-outfit", {
    body: { ...coords, events, compare: true },
  });
  if (error) throw await toAppError(error);
  return data!;
}

/**
 * 아침 알림을 켠 사람만: 서버가 아침에 날씨를 볼 대략적 위치를 프로필에 저장 (소수 둘째 자리 ≈ 1km).
 * 위치를 못 잡아 기본값(서울)이면 저장 안 함. 실패해도 추천에는 영향 없음
 */
function saveLocationForMorning(c: { lat: number; lon: number }) {
  if (c === FALLBACK) return;
  loadAlarm().then(async (alarm) => {
    if (!alarm) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const round = (v: number) => Math.round(v * 100) / 100;
    await supabase.from("profiles").update({ last_lat: round(c.lat), last_lon: round(c.lon), location_at: new Date().toISOString() }).eq("user_id", user.id);
  }).catch(() => {});
}

/** 서버가 아침에 미리 계산해 둔 오늘 추천 (아침 알림). 있으면 오늘 캐시로 저장하고 사진 주소를 새로 받아 반환 */
export async function loadMorningRec(): Promise<{ rec: Recommendation; worn: boolean } | null> {
  const { data } = await supabase.from("morning_recs").select("rec").eq("date", today()).maybeSingle();
  if (!data?.rec) return null;
  await saveTodayRec(data.rec as Recommendation, false);
  return loadTodayRec();
}

// ---------- 오늘 추천 캐시 (앱을 열자마자 바로 보여주기) ----------
type Cached = { date: string; rec: Recommendation; worn: boolean };
const today = () => new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD (기기 시간대)

async function cacheKey() {
  const { data: { session } } = await supabase.auth.getSession();
  return `todayRec:${session?.user.id ?? "anon"}`;
}

export async function saveTodayRec(rec: Recommendation, worn: boolean) {
  const v: Cached = { date: today(), rec, worn };
  await AsyncStorage.setItem(await cacheKey(), JSON.stringify(v)).catch(() => {});
}

/** 오늘 받은 추천의 날씨만 (기기 저장소만 읽음, 사진 주소 서명 없음). 옷장 계절 판단용 */
export async function loadTodayWeather(): Promise<{ min: number; max: number } | null> {
  const raw = await AsyncStorage.getItem(await cacheKey()).catch(() => null);
  const c = raw ? (JSON.parse(raw) as Cached) : null;
  return c?.date === today() ? c.rec.weather : null;
}

/** 오늘 받은 추천이 있으면 이미지 URL만 새로 서명해서 반환 (서명 URL은 1시간 만료) */
export async function loadTodayRec(): Promise<{ rec: Recommendation; worn: boolean } | null> {
  const raw = await AsyncStorage.getItem(await cacheKey()).catch(() => null);
  if (!raw) return null;
  const c = JSON.parse(raw) as Cached;
  if (c.date !== today() || !c.rec.items[0]?.original_path) return null;

  const paths = c.rec.items.map((i) =>
    i.display === "product" ? i.cutout_path ?? i.product_path ?? i.original_path : i.original_path);
  const { data } = await supabase.storage.from("garments").createSignedUrls(paths, 60 * 60);
  const items = c.rec.items.map((i, n) => ({ ...i, imageUrl: data?.[n]?.signedUrl ?? i.imageUrl }));
  let dressed = c.rec.dressed;
  if (dressed) {
    const { data: d } = await supabase.storage.from("garments").createSignedUrl(dressed.path, 60 * 60);
    dressed = d?.signedUrl ? { ...dressed, url: d.signedUrl } : undefined;
  }
  return { rec: { ...c.rec, items, dressed }, worn: c.worn };
}

/** "이거 입었어" → 착용 기록 + 추천 수락 표시 */
export async function markWorn(rec: Recommendation) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new AppError("auth", "로그인이 풀렸어요. 앱을 다시 열어주세요");
  const [logs, upd] = await Promise.all([
    supabase.from("wear_logs").insert(rec.outfit.item_ids.map((item_id) => ({ user_id: user.id, item_id }))),
    supabase.from("outfits").update({ accepted: true }).eq("id", rec.outfit.id),
  ]);
  if (logs.error || upd.error) throw new AppError("unknown", "기록하지 못했어요. 다시 시도해주세요");
  await saveTodayRec(rec, true);
}

/** 오늘의 코디를 내 실루엣에 입힌 그림 (같은 조합이면 서버가 예전 그림을 재사용) */
export async function dressOutfit(rec: Recommendation): Promise<Recommendation> {
  const { data, error } = await supabase.functions.invoke<{ url: string; path: string }>("dress-outfit", {
    body: { outfitId: rec.outfit.id },
  });
  if (error) throw await toAppError(error);
  if (!data?.url) throw new AppError("unknown", "입혀보지 못했어요");
  const next = { ...rec, dressed: { url: data.url, path: data.path } };

  // 캐시에 저장된 오늘 추천이 같은 코디면 그림도 같이 저장
  const raw = await AsyncStorage.getItem(await cacheKey()).catch(() => null);
  const c = raw ? (JSON.parse(raw) as Cached) : null;
  if (c?.rec.outfit.id === rec.outfit.id) await saveTodayRec(next, c.worn);
  return next;
}
