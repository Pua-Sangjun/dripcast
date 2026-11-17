// 사용자 실루엣·선호 — 처음 시작 화면에서 고르고, 오늘의 추천에서 언제든 변경
import { useSyncExternalStore } from "react";
import { Image as RNImage, type ImageSourcePropType } from "react-native";
import { Image } from "expo-image";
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
  // 구체적인 체형 (null = 모름)
  height_cm: number | null;
  build: Build | null;
  shoulders: Shoulders | null;
  legs: Legs | null;
  routines?: Routine[]; // 실루엣 고르는 화면에서는 안 건드림
  style?: string | null; // 직접 적은 스타일 (마이 탭)
};

export type Build = "slim" | "average" | "muscular" | "heavy";
export type Shoulders = "narrow" | "average" | "broad";
export type Legs = "short" | "average" | "long";

export const BUILDS: { key: Build; label: string }[] = [
  { key: "slim", label: "마른 편" },
  { key: "average", label: "보통" },
  { key: "muscular", label: "근육형" },
  { key: "heavy", label: "통통한 편" },
];
export const SHOULDERS: { key: Shoulders; label: string }[] = [
  { key: "narrow", label: "좁은 편" },
  { key: "average", label: "보통" },
  { key: "broad", label: "넓은 편" },
];
export const LEGS: { key: Legs; label: string }[] = [
  { key: "short", label: "짧은 편" },
  { key: "average", label: "보통" },
  { key: "long", label: "긴 편" },
];

/**
 * 사진에서 잰 관절 비율 → 어깨·다리 구분.
 * shortcut: 기준값은 무신사 모델 사진 13장(남 1.67, 여 1.41~1.61 / 다리 1.39~1.45)을 보고 잡은 대략값.
 * 실제 사용자 사진과 "고치기" 기록이 쌓이면 그걸로 다시 맞추기
 */
export function classifyBody(set: BodySet, r: { shoulderHip: number; legTorso?: number }) {
  const [narrow, broad] = set === "male" ? [1.5, 1.75] : [1.4, 1.6];
  const shoulders: Shoulders = r.shoulderHip < narrow ? "narrow" : r.shoulderHip >= broad ? "broad" : "average";
  const legs: Legs | null = r.legTorso === undefined ? null : r.legTorso < 1.25 ? "short" : r.legTorso >= 1.4 ? "long" : "average";
  return { shoulders, legs };
}

/** 캘린더에 안 적는 고정 일정. days: 0=일 ~ 6=토 */
export type Mood = "casual" | "usual" | "neat";
export type Routine = { days: number[]; title: string; mood: Mood };

export const MOODS: { key: Mood; label: string }[] = [
  { key: "casual", label: "편하게" },
  { key: "usual", label: "평소대로" },
  { key: "neat", label: "단정하게" },
];

export const DAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** [1,2,3,4,5] → "평일", [0,6] → "주말", 나머지 → "월·수·금" */
export function daysLabel(days: number[]) {
  const key = [...days].sort().join("");
  if (key === "0123456") return "매일";
  if (key === "12345") return "평일";
  if (key === "06") return "주말";
  return [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d)).map((d) => DAYS[d]).join("·");
}

// 진단처럼 들리지 않게 귀여운 이름 + 모습 설명만. 같은 실루엣이라도 남녀 체형 특징이 달라서 설명은 따로
export const SILHOUETTES: { key: Silhouette; name: string; desc: Record<BodySet, string> }[] = [
  { key: "straight", name: "단단한 실루엣", desc: { female: "상체가 탄탄해요", male: "상체가 두꺼워요" } },
  { key: "wave", name: "부드러운 실루엣", desc: { female: "곡선이 부드러워요", male: "마른 편이에요" } },
  { key: "natural", name: "시원한 실루엣", desc: { female: "어깨가 넓고 길쭉해요", male: "어깨가 넓어요" } },
];

export const FITS: { key: Fit; label: string }[] = [
  { key: "slim", label: "슬림핏" },
  { key: "regular", label: "레귤러핏" },
  { key: "over", label: "오버핏" },
];

// 남녀가 바라는 방향이 반대인 게 많음 (예: 어깨 넓어 보이기)
export const CONCERNS: Record<BodySet, string[]> = {
  female: [
    "어깨가 넓어 보이기 싫어요",
    "상체가 커 보이기 싫어요",
    "하체가 커 보이기 싫어요",
    "다리가 길어 보이고 싶어요",
    "키가 커 보이고 싶어요",
    "편한 옷이 좋아요",
  ],
  male: [
    "어깨가 넓어 보이고 싶어요",
    "왜소해 보이기 싫어요",
    "배가 나와 보이기 싫어요",
    "다리가 길어 보이고 싶어요",
    "키가 커 보이고 싶어요",
    "편한 옷이 좋아요",
  ],
};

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

// 실루엣 그림 6장을 앱이 켜질 때 미리 받아 둠 (메모리+디스크): 시트를 처음 열 때도, 앱을 다시 켠 뒤에도 바로 보이게
// (개발 중엔 그림을 개발 서버에서 받아와서 처음 열 때 회색 카드만 보였음)
Image.prefetch(
  Object.values(IMAGES)
    .flatMap((set) => Object.values(set))
    .map((src) => RNImage.resolveAssetSource(src as number)?.uri)
    .filter((uri): uri is string => !!uri),
  "memory-disk",
).catch(() => {});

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
  const { data, error } = await supabase.from("profiles").select("body_set, silhouette, fit, concerns, height_cm, build, shoulders, legs, routines, style").maybeSingle();
  if (error) throw new AppError("network", "정보를 불러오지 못했어요");
  set((data as Profile | null) ?? null);
  return current ?? null;
}

export async function saveProfile(p: Omit<Profile, "routines" | "style">) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new AppError("auth", "로그인이 풀렸어요. 앱을 다시 열어주세요");
  const { error } = await supabase
    .from("profiles")
    .upsert({ user_id: user.id, ...p, updated_at: new Date().toISOString() });
  if (error) throw new AppError("unknown", "저장하지 못했어요. 다시 시도해주세요");
  set({ ...current, ...p });
}

/** 고정 일정 전체를 바꿔 저장 (프로필은 처음 시작 화면에서 이미 만들어져 있음) */
export async function saveRoutines(routines: Routine[]) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !current) throw new AppError("auth", "로그인이 풀렸어요. 앱을 다시 열어주세요");
  const { error } = await supabase.from("profiles").update({ routines, updated_at: new Date().toISOString() }).eq("user_id", user.id);
  if (error) throw new AppError("unknown", "저장하지 못했어요. 다시 시도해주세요");
  set({ ...current, routines });
}

/** 옷장 사진을 보고 AI가 쓴 스타일 문장 (옷이 5벌 미만이거나 실패하면 null) */
export async function suggestStyle(): Promise<string | null> {
  const { data, error } = await supabase.functions.invoke<{ style: string | null }>("recommend-outfit", { body: { inferStyle: true } });
  return error ? null : data?.style ?? null;
}

/** 직접 적은 스타일 저장 (빈 칸이면 지움) */
export async function saveStyle(style: string) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !current) throw new AppError("auth", "로그인이 풀렸어요. 앱을 다시 열어주세요");
  const value = style.trim() || null;
  const { error } = await supabase.from("profiles").update({ style: value, updated_at: new Date().toISOString() }).eq("user_id", user.id);
  if (error) throw new AppError("unknown", "저장하지 못했어요. 다시 시도해주세요");
  set({ ...current, style: value });
}
