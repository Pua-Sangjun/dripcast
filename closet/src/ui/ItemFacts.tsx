import { StyleSheet, Text, View } from "react-native";
import { SymbolView } from "expo-symbols";
import type { ClosetItem } from "../lib/closet";
import { SEASON_THEME, inSeason, type Season } from "../lib/season";
import { color, font, radius, space } from "./theme";

const WARMTH = ["", "아주 얇아요", "얇아요", "보통 두께", "도톰해요", "아주 두꺼워요"];
const FORMALITY = ["", "아주 캐주얼", "캐주얼", "세미 캐주얼", "단정해요", "포멀해요"];
const SEASONS: Season[] = ["spring", "summer", "autumn", "winter"];

// 태깅은 영어 색 이름("dark indigo")이라 한국어 이름 + 색 점으로. 앞에서부터 처음 맞는 것 (구체적인 이름이 먼저)
// shortcut: dark·light는 이름만 붙이고 점 색은 그대로, 색 점이 어색한 옷이 많아지면 태깅에서 hex를 같이 받을 것
const COLORS: [RegExp, string, string][] = [
  [/off.?white|ivory|ecru/, "아이보리", "#F4EFE3"],
  [/cream/, "크림", "#F3E9D2"],
  [/white/, "화이트", "#FFFFFF"],
  [/charcoal/, "차콜", "#3F4247"],
  [/black/, "블랙", "#1C1C1E"],
  [/navy/, "네이비", "#1F2A44"],
  [/indigo|raw denim/, "인디고", "#2B3A67"],
  [/gr[ae]y|melange/, "그레이", "#9A9CA1"],
  [/beige|sand|oatmeal/, "베이지", "#D9C6A5"],
  [/camel|tan/, "카멜", "#B5874E"],
  [/olive|khaki/, "카키", "#5B5F3A"], // 한국에서 "카키"는 국방색(올리브 그린). 영어 khaki(황갈색)도 AI가 섞어 써서 하나로
  [/brown|chocolate|mocha/, "브라운", "#6B4A32"],
  [/burgundy|wine|maroon/, "버건디", "#6E1F2E"],
  [/sky|light blue/, "스카이블루", "#9CC3E6"],
  [/denim/, "데님", "#3B5682"],
  [/teal|turquoise/, "틸", "#2F7F7F"],
  [/blue/, "블루", "#4A6FA5"],
  [/mint/, "민트", "#A8D8C4"],
  [/green/, "그린", "#3E7B50"],
  [/pink|rose/, "핑크", "#EBAFC0"],
  [/red/, "레드", "#C8323A"],
  [/yellow|lemon|citron/, "옐로", "#F2D249"],
  [/orange/, "오렌지", "#E8833A"],
  [/purple|lavender|violet/, "퍼플", "#8C6BB1"],
  [/multi/, "멀티컬러", ""],
];

// 밝기가 이름에 들어 있는 색은 "다크·라이트"를 붙이지 않음
const FIXED_TONE = new Set(["아이보리", "크림", "화이트", "차콜", "블랙", "네이비", "스카이블루", "멀티컬러"]);

/** sRGB "#rrggbb" → 사람 눈 기준 밝기 L* (0~100) */
export function lightness(hex: string) {
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y;
}

/**
 * 색 이름 → 한국어 이름과 칩 점 색. measured(사진에서 잰 실제 색)가 있으면 점은 실제 색, 진하기는 그 색의 기준보다 얼마나 밝은지로
 * shortcut: 기준과 밝기 차이 15 이상이면 다크·라이트, 사진 조명 탓에 자주 틀리면 기준값을 조정할 것
 */
export function colorOf(name: string, measured?: string): { label: string; hex: string | null } {
  const n = name.toLowerCase();
  const hit = COLORS.find(([re]) => re.test(n));
  if (!hit) return { label: name, hex: measured ?? null };
  const diff = measured ? lightness(measured) - lightness(hit[2]) : /dark|deep/.test(n) ? -99 : /light|pale/.test(n) ? 99 : 0;
  const tone = FIXED_TONE.has(hit[1]) ? "" : diff <= -15 ? "다크 " : diff >= 15 ? "라이트 " : "";
  return { label: tone + hit[1], hex: measured ?? (hit[2] || null) };
}

/** 두께는 옷(상의·하의·아우터)에만 의미가 있음. 신발·액세서리는 추천·계절 필터에서도 두께를 안 씀 */
export const hasWarmth = (c: ClosetItem["category"]) => c === "top" || c === "bottom" || c === "outer";

/** 옷 상세: 종류·색 / 입기 좋은 계절 / 두께·포멀함 눈금 */
export function ItemFacts({ item, categoryLabel }: { item: ClosetItem; categoryLabel: string }) {
  const c = colorOf(item.color, item.tags.hex);
  const seasons = SEASONS.filter((s) => inSeason(item, s));
  return (
    <View style={{ gap: space.lg }}>
      <View style={s.row}>
        {!!item.tags.brand && <Pill>{item.tags.brand}</Pill>}
        <Pill>{categoryLabel}</Pill>
        <Pill dot={c.hex}>{c.label}</Pill>
      </View>

      <View style={s.row} accessible accessibilityLabel={`입기 좋은 계절: ${seasons.map((x) => SEASON_THEME[x].label).join(", ")}`}>
        {SEASONS.map((x) => {
          const on = seasons.includes(x);
          const t = SEASON_THEME[x];
          return (
            <View key={x} style={[s.season, { backgroundColor: on ? t.shelf : color.grey50, borderColor: on ? t.rod : color.grey100 }]}>
              <SymbolView name={t.symbol} tintColor={on ? t.accent : color.grey400} size={14} />
              <Text style={[font.caption, { color: on ? t.accent : color.grey400, fontWeight: "600" }]}>{t.label}</Text>
            </View>
          );
        })}
      </View>

      {hasWarmth(item.category) && <Meter label="두께" value={item.warmth} text={WARMTH[item.warmth] ?? ""} fill="#E8833A" />}
      <Meter label="포멀함" value={item.formality} text={FORMALITY[item.formality] ?? ""} fill={color.grey800} />
    </View>
  );
}

function Pill({ children, dot }: { children: string; dot?: string | null }) {
  return (
    <View style={s.pill}>
      {!!dot && <View style={[s.dot, { backgroundColor: dot }]} />}
      <Text style={[font.caption, { color: color.grey800, fontWeight: "600" }]}>{children}</Text>
    </View>
  );
}

/** 1~5 눈금 막대 */
function Meter({ label, value, text, fill }: { label: string; value: number; text: string; fill: string }) {
  return (
    <View style={s.meter} accessible accessibilityLabel={`${label} 5단계 중 ${value}, ${text}`}>
      <Text style={[font.caption, s.meterLabel]}>{label}</Text>
      <View style={s.bar}>
        {[1, 2, 3, 4, 5].map((n) => (
          <View key={n} style={[s.seg, { backgroundColor: n <= value ? fill : color.grey100 }]} />
        ))}
      </View>
      <Text style={[font.caption, s.meterText]}>{text}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  pill: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: color.grey100 },
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: StyleSheet.hairlineWidth, borderColor: color.grey400 },
  season: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.pill, borderWidth: 1 },
  meter: { flexDirection: "row", alignItems: "center", gap: space.md },
  meterLabel: { width: 44, color: color.grey600 },
  bar: { flex: 1, flexDirection: "row", gap: 3 },
  seg: { flex: 1, height: 6, borderRadius: 3 },
  meterText: { width: 76, textAlign: "right", color: color.grey800, fontWeight: "600" },
});
