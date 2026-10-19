// 사용자 실루엣·선호 — 처음 시작 화면에서 고르고, 오늘의 추천에서 언제든 변경
import { useSyncExternalStore } from "react";
import type { ImageSourcePropType } from "react-native";
import { supabase } from "./supabase";
import { AppError } from "./errors";

export type BodySet = "female" | "male";
export type Silhouette = "straight" | "wave" | "natural";
export type Fit = "slim" | "regular" | "over";

export type Profile = {
  body_set: BodySet;
  silhouette: Silhouette | null; // null = 잘 모르겠어요
  fit: Fit;
  concerns: string[];
};

// 진단처럼 들리지 않게 귀여운 이름 + 모습 설명만
export const SILHOUETTES: { key: Silhouette; name: string; desc: string }[] = [
  { key: "straight", name: "단단한 실루엣", desc: "상체가 탄탄해요" },
  { key: "wave", name: "부드러운 실루엣", desc: "곡선이 부드러워요" },
  { key: "natural", name: "시원한 실루엣", desc: "어깨가 넓고 길쭉해요" },
];

export const FITS: { key: Fit; label: string }[] = [
  { key: "slim", label: "슬림핏" },
  { key: "regular", label: "레귤러핏" },
  { key: "over", label: "오버핏" },
];

export const CONCERNS = [
  "어깨가 넓어 보이기 싫어요",
  "상체가 커 보이기 싫어요",
  "하체가 커 보이기 싫어요",
  "다리가 길어 보이고 싶어요",
  "키가 커 보이고 싶어요",
  "편한 옷이 좋아요",
];

const IMAGES: Record<BodySet, Record<Silhouette, ImageSourcePropType>> = {
  female: {
    straight: require("../../assets/silhouettes/female-straight.png"),
    wave: require("../../assets/silhouettes/female-wave.png"),
    natural: require("../../assets/silhouettes/female-natural.png"),
  },
  male: {
    straight: require("../../assets/silhouettes/male-straight.png"),
    wave: require("../../assets/silhouettes/male-wave.png"),
    natural: require("../../assets/silhouettes/male-natural.png"),
  },
};

/** "잘 모르겠어요"면 가운데 체형 이미지 */
export const silhouetteImage = (set: BodySet, s: Silhouette | null) => IMAGES[set][s ?? "wave"];

// ---------- 앱 전역 상태 (undefined = 아직 불러오는 중) ----------
let current: Profile | null | undefined;
const listeners = new Set<() => void>();
const set = (p: Profile | null) => {
  current = p;
  listeners.forEach((l) => l());
};

export function useProfile() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

/** 내 프로필 불러오기. 없으면 null (→ 처음 시작 화면) */
export async function loadProfile(): Promise<Profile | null> {
  const { data, error } = await supabase.from("profiles").select("body_set, silhouette, fit, concerns").maybeSingle();
  if (error) throw new AppError("network", "정보를 불러오지 못했어요");
  set((data as Profile | null) ?? null);
  return current ?? null;
}

export async function saveProfile(p: Profile) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new AppError("auth", "로그인이 풀렸어요. 앱을 다시 열어주세요");
  const { error } = await supabase
    .from("profiles")
    .upsert({ user_id: user.id, ...p, updated_at: new Date().toISOString() });
  if (error) throw new AppError("unknown", "저장하지 못했어요. 다시 시도해주세요");
  set(p);
}
