// 온보딩 두 가지
// 1) 첫 로그인 안내 5단계: 옷장(추가할 수 있어요 → 앨범·링크) → 오늘의 추천(추천받아요 → '이거 입을래요') → 기록(달력에 남아요)
//    각 화면 안의 카드로 보여주고 [다음]·[건너뛰기]. 옷장이 비어 있는 첫 로그인에만
// 2) 옷 추가 시연: "앨범에서 선택"·"링크로 추가"를 처음 누를 때 애니메이션 → [확인했어요] 뒤 실제 동작
// 본 것은 계정별로 기기에 기록
import { useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "./supabase";
import type { Rect } from "./dim";

export const TOUR_STEPS = 5;
let step: number | null = null; // 1~5, null = 안내 안 함
// 안내 중 밝게 둘 곳(안내 카드·짚는 버튼)의 화면 위치. 나머지는 루트의 딤이 어둡게 덮음
let holes: Record<string, Rect> = {};
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function setHole(id: string, r: Rect | null) {
  const old = holes[id];
  if (!r) {
    if (!old) return;
    const { [id]: _, ...rest } = holes;
    holes = rest;
  } else {
    if (old && old.x === r.x && old.y === r.y && old.w === r.w && old.h === r.h) return;
    holes = { ...holes, [id]: r };
  }
  emit();
}
export const useTourHoles = () => useSyncExternalStore(subscribe, () => holes);

async function key(name: string) {
  const { data } = await supabase.auth.getSession();
  return `onboard:${name}:${data.session?.user.id ?? "anon"}`;
}
const seen = async (name: string) => !!(await AsyncStorage.getItem(await key(name)).catch(() => null));
const mark = async (name: string) => AsyncStorage.setItem(await key(name), "1").catch(() => {});

/** 첫 로그인: 안내를 본 적 없고 옷장이 비어 있으면 1단계부터. 옷이 있으면(기존 사용자) 본 것으로 */
export async function startTourIfNew(): Promise<boolean> {
  if (await seen("tour")) return false;
  const { count, error } = await supabase.from("items").select("id", { count: "exact", head: true });
  if (error) return false;
  if (count) {
    mark("tour");
    return false;
  }
  step = 1;
  emit();
  return true;
}

/** 설정 "사용법 다시 보기": 안내 1단계부터 + 옷 추가 시연도 다시 */
export async function replayOnboarding() {
  await Promise.all(["tour", "demo-album", "demo-link"].map(async (n) => AsyncStorage.removeItem(await key(n)).catch(() => {})));
  step = 1;
  emit();
}

export const tourNext = () => {
  step = step && step < TOUR_STEPS ? step + 1 : null;
  if (step === null) mark("tour");
  emit();
};

export const tourSkip = () => {
  step = null;
  mark("tour");
  emit();
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useTourStep = () => useSyncExternalStore(subscribe, () => step);

/** 옷 추가 시연을 이번에 보여줘야 하는지 (보여주면 본 것으로 기록) */
export async function shouldShowAddDemo(kind: "album" | "link") {
  if (await seen(`demo-${kind}`)) return false;
  mark(`demo-${kind}`);
  return true;
}
