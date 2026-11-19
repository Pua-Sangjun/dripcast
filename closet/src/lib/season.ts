import type { SymbolViewProps } from "expo-symbols";
import type { ClosetItem } from "./closet";

export type Season = "spring" | "summer" | "autumn" | "winter";

export function seasonOf(d = new Date(), temp?: { min: number; max: number }): Season {
  if (temp) {
    const avg = (temp.min + temp.max) / 2;
    if (avg <= 5) return "winter";
    if (avg >= 23) return "summer";
  }
  const m = d.getMonth() + 1;
  return m >= 3 && m <= 5 ? "spring" : m >= 6 && m <= 8 ? "summer" : m >= 9 && m <= 11 ? "autumn" : "winter";
}

export const SEASON_THEME: Record<Season, { label: string; symbol: SymbolViewProps["name"]; rod: string; shelf: string; accent: string }> = {
  spring: { label: "봄", symbol: "camera.macro", rod: "#EBCFD6", shelf: "#FBF3F5", accent: "#C98A9A" },
  // 여름은 햇살 노랑: 푸른색이면 겨울과 겹치고 바닥(바다)과도 같은 색이라. 누런 노랑은 가을과 겹쳐서 맑은 레몬빛으로
  summer: { label: "여름", symbol: "sun.max", rod: "#F3DE8A", shelf: "#FFF9E5", accent: "#E0A81E" },
  autumn: { label: "가을", symbol: "leaf", rod: "#E3CDB4", shelf: "#FAF5EF", accent: "#B07A45" },
  winter: { label: "겨울", symbol: "snowflake", rod: "#D2DAE6", shelf: "#F3F6FA", accent: "#6F86A6" },
};

const LAYERABLE = /cardigan|vest|fleece|shirt_jacket|overshirt|zip_?up|hood|가디건|조끼|베스트|플리스|셔츠 ?[재자]킷|집업|후드/i;

// 상의는 겨울에 껴입을 수 있어서 다 보이고, 하의는 껴입기가 안 돼서 계절이 그대로 드러남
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
      return w <= 4;
    default:
      return true;
  }
}
