// 계절: 옷장을 "이번 계절에 입을 수 있는 옷"으로 거르기 + 옷장 색 테마
import type { SymbolViewProps } from "expo-symbols";
import type { ClosetItem } from "./closet";

export type Season = "spring" | "summer" | "autumn" | "winter";

/**
 * 오늘 날씨가 아주 춥거나(평균 5° 이하) 더우면(23° 이상) 그 계절, 아니면 날짜 기준
 * (봄 3~5월, 여름 6~8월, 가을 9~11월, 겨울 12~2월). 11월인데 이미 한겨울 같은 날을 겨울로 보려고
 */
export function seasonOf(d = new Date(), temp?: { min: number; max: number }): Season {
  if (temp) {
    const avg = (temp.min + temp.max) / 2;
    if (avg <= 5) return "winter";
    if (avg >= 23) return "summer";
  }
  const m = d.getMonth() + 1;
  return m >= 3 && m <= 5 ? "spring" : m >= 6 && m <= 8 ? "summer" : m >= 9 && m <= 11 ? "autumn" : "winter";
}

// 배경은 흰색 그대로, 봉·선반·아이콘 색만 살짝
export const SEASON_THEME: Record<Season, { label: string; symbol: SymbolViewProps["name"]; rod: string; shelf: string; accent: string }> = {
  spring: { label: "봄", symbol: "camera.macro", rod: "#EBCFD6", shelf: "#FBF3F5", accent: "#C98A9A" },
  // 여름은 햇살 노랑: 푸른색이면 겨울과 겹치고 바닥(바다)과도 같은 색이라. 누런 노랑은 가을과 겹쳐서 맑은 레몬빛으로
  summer: { label: "여름", symbol: "sun.max", rod: "#F3DE8A", shelf: "#FFF9E5", accent: "#E0A81E" },
  autumn: { label: "가을", symbol: "leaf", rod: "#E3CDB4", shelf: "#FAF5EF", accent: "#B07A45" },
  winter: { label: "겨울", symbol: "snowflake", rod: "#D2DAE6", shelf: "#F3F6FA", accent: "#6F86A6" },
};

// 겨울에 코트·패딩 안에 껴입는 얇은 아우터 (등록 때 붙은 종류 태그·이름으로 판단)
const LAYERABLE = /cardigan|vest|fleece|shirt_jacket|overshirt|zip_?up|hood|가디건|조끼|베스트|플리스|셔츠 ?[재자]킷|집업|후드/i;

/**
 * 이번 계절에 입을 수 있는 옷인지 (두께 1~5 기준).
 * 상의는 겨울에 껴입을 수 있어서 다 보이고, 하의는 껴입기가 안 돼서 계절이 그대로 드러남
 */
export function inSeason(i: Pick<ClosetItem, "category" | "warmth" | "tags">, s: Season): boolean {
  const w = i.warmth;
  switch (i.category) {
    case "top":
      return s === "summer" ? w <= 3 : true;
    case "bottom":
      return s === "summer" ? w <= 3 : w >= 2;
    case "outer":
      if (s === "summer") return w <= 2;
      if (s === "winter") return w >= 3 || LAYERABLE.test(`${i.tags.type ?? ""} ${i.tags.name_ko ?? ""}`);
      return w <= 4; // 봄·가을은 패딩·두꺼운 코트만 숨김
    default:
      return true; // 신발·액세서리는 계절 구분이 애매해서 그대로
  }
}
