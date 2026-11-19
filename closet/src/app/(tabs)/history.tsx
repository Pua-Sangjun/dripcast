// 기록 탭: 월별 달력(칸마다 그날 입은 실루엣) + 이번 달 요약 + 오늘과 비슷한 날씨에 입었던 코디. 코디는 누르면 시트로 크게
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { router, useFocusEffect } from "expo-router";
import { SymbolView } from "expo-symbols";
import { loadMonth, loadSimilar, type DayLook } from "../../lib/history";
import { fetchItems, type ClosetItem } from "../../lib/closet";
import { loadTodayWeather } from "../../lib/recommend";
import { BottomSheet } from "../../ui/BottomSheet";
import { Glass, ScreenTitle, Skeleton } from "../../ui/components";
import { Highlight, TourCard } from "../../ui/Onboarding";
import { tourNext, useTourStep } from "../../lib/onboarding";
import { color, font, radius, space } from "../../ui/theme";

const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
const dateLabel = (date: string) => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`;

export default function HistoryScreen() {
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() + 1 });
  const [days, setDays] = useState<Map<number, DayLook> | null>(null);
  // 오늘 추천을 받아 날씨를 알 때만 (null = 모름 → 섹션 숨김)
  const [similar, setSimilar] = useState<{ temp: { min: number; max: number }; looks: DayLook[] } | null>(null);
  const [open, setOpen] = useState<DayLook | null>(null);

  // "이거 입을래요" 하고 넘어오면 바로 보이게 탭에 들어올 때마다
  useFocusEffect(useCallback(() => {
    loadMonth(ym.y, ym.m).then(setDays).catch(() => setDays(new Map()));
  }, [ym]));
  useFocusEffect(useCallback(() => {
    loadTodayWeather()
      .then(async (temp) => setSimilar(temp ? { temp, looks: await loadSimilar(temp) } : null))
      .catch(() => setSimilar(null));
  }, []));

  const isThisMonth = ym.y === now.getFullYear() && ym.m === now.getMonth() + 1;
  const move = (d: number) => {
    setDays(null);
    setYm(({ y, m }) => (m + d < 1 ? { y: y - 1, m: 12 } : m + d > 12 ? { y: y + 1, m: 1 } : { y, m: m + d }));
  };

  const lastDay = new Date(ym.y, ym.m, 0).getDate();
  const lead = new Date(ym.y, ym.m - 1, 1).getDay(); // 1일의 요일(0=일)만큼 앞을 비움
  const cells = [...Array(lead).fill(0), ...Array.from({ length: lastDay }, (_, i) => i + 1)];
  const today = isThisMonth ? now.getDate() : 0;
  const step = useTourStep();

  return (
    <View style={s.screen}>
      <ScreenTitle
        title="기록"
        right={
          <Glass style={s.monthNav}>
            <Pressable onPress={() => move(-1)} hitSlop={10} accessibilityRole="button" accessibilityLabel="이전 달">
              <SymbolView name="chevron.left" tintColor={color.text} size={18} />
            </Pressable>
            <Text style={font.label}>{ym.y === now.getFullYear() ? `${ym.m}월` : `${ym.y}.${ym.m}`}</Text>
            <Pressable onPress={() => move(1)} disabled={isThisMonth} hitSlop={10} accessibilityRole="button" accessibilityLabel="다음 달">
              <SymbolView name="chevron.right" tintColor={isThisMonth ? color.grey200 : color.text} size={18} />
            </Pressable>
          </Glass>
        }
      />
      {/* 안내 카드는 스크롤 밖에 고정 (목록 안에 두면 스크롤된 상태에선 화면 밖이라 전체가 덮여 먹통) */}
      {step === 5 && (
        <View style={{ paddingHorizontal: space.lg, paddingBottom: space.md }}>
          <TourCard step={5} onNext={() => { tourNext(); router.navigate("/closet"); }} />
        </View>
      )}
      <ScrollView contentContainerStyle={s.content} contentInsetAdjustmentBehavior="automatic">
        <View style={s.grid}>
          {WEEK.map((w) => <Text key={w} style={[font.caption, s.week]}>{w}</Text>)}
          {cells.map((d, n) => {
            const look = d ? days?.get(d) : undefined;
            return (
              <View key={n} style={s.cell}>
                {d > 0 && (
                  <Highlight on={step === 5 && d === today} radius={radius.sm}>
                  <Pressable
                    disabled={!look}
                    onPress={() => look && setOpen(look)}
                    style={[s.dayBox, look && s.dayBoxFilled, d === today && s.dayBoxToday]}
                    accessibilityRole={look ? "button" : undefined}
                    accessibilityLabel={`${ym.m}월 ${d}일${look ? ", 코디 보기" : ""}`}
                  >
                    {look?.dressedUrl ? (
                      <Image source={{ uri: look.dressedUrl, cacheKey: look.dressedKey ?? undefined }} style={s.dayImage} contentFit="cover" contentPosition="top" />
                    ) : look ? (
                      <SymbolView name="tshirt" tintColor={color.grey500} size={18} />
                    ) : null}
                    <Text style={[s.dayNum, d > today && isThisMonth && { color: color.grey400 }]}>{d}</Text>
                  </Pressable>
                  </Highlight>
                )}
              </View>
            );
          })}
        </View>

        {!days ? <Skeleton style={{ height: 48, borderRadius: radius.lg }} /> : <MonthSummary days={days} today={today} />}

        {similar && (
          <View style={s.card}>
            <Text style={font.label}>{`오늘처럼 ${similar.temp.min}°→${similar.temp.max}°였던 날`}</Text>
            {similar.looks.length ? (
              <View style={s.similarRow}>
                {similar.looks.map((l) => (
                  <Pressable key={l.date} style={s.similarItem} onPress={() => setOpen(l)} accessibilityRole="button" accessibilityLabel={`${dateLabel(l.date)} 코디 보기`}>
                    <View style={s.similarImage}>
                      {l.dressedUrl
                        ? <Image source={{ uri: l.dressedUrl, cacheKey: l.dressedKey ?? undefined }} style={s.fill} contentFit="cover" contentPosition="top" />
                        : <SymbolView name="tshirt" tintColor={color.grey400} size={24} />}
                    </View>
                    <Text style={font.caption}>{`${dateLabel(l.date)} · ${l.weather!.min}°→${l.weather!.max}°`}</Text>
                  </Pressable>
                ))}
              </View>
            ) : (
              <Text style={font.caption}>아직 비슷한 날씨에 입은 기록이 없어요. 기록이 쌓이면 여기서 다시 꺼내 볼 수 있어요</Text>
            )}
          </View>
        )}
      </ScrollView>

      <BottomSheet visible={open !== null} onClose={() => setOpen(null)}>
        {open && <DayDetail look={open} onClose={() => setOpen(null)} />}
      </BottomSheet>
    </View>
  );
}

/** "12일 기록 · 4일 연속 · 가장 추운 날 -2° (11월 28일)" */
function MonthSummary({ days, today }: { days: Map<number, DayLook>; today: number }) {
  if (!days.size) {
    return <Text style={[font.caption, s.summary]}>{"오늘의 추천에서 '이거 입을래요'를 누르면 그날 코디가 달력에 남아요"}</Text>;
  }
  // 연속 기록: 오늘(오늘 기록 전이면 어제)부터 거꾸로. shortcut: 달을 넘어가는 연속은 안 셈, 필요하면 지난달까지 불러서 셀 것
  let streak = 0;
  if (today) for (let d = days.has(today) ? today : today - 1; d >= 1 && days.has(d); d--) streak++;
  const coldest = [...days.values()].filter((l) => l.weather).sort((a, b) => a.weather!.min - b.weather!.min)[0];
  const parts = [
    `${days.size}일 기록`,
    streak >= 2 ? `${streak}일 연속` : "",
    coldest ? `가장 추운 날 ${coldest.weather!.min}° (${dateLabel(coldest.date)})` : "",
  ].filter(Boolean);
  return <Text style={[font.label, s.summary]}>{parts.join(" · ")}</Text>;
}

/** 그날 코디: 날씨 · 실루엣 크게 · 입은 옷(누르면 옷장) · 추천 이유 */
function DayDetail({ look, onClose }: { look: DayLook; onClose: () => void }) {
  const [items, setItems] = useState<ClosetItem[] | null>(null);
  useEffect(() => {
    fetchItems(look.itemIds).then(setItems).catch(() => setItems([]));
  }, [look.itemIds]);

  const w = look.weather;
  return (
    <View style={s.detail}>
      <View style={{ gap: space.xs }}>
        <Text style={font.heading}>{dateLabel(look.date)}</Text>
        {w && <Text style={font.caption}>{`${w.min}°→${w.max}°${w.rain || w.pop >= 60 ? ` · 비 ${w.pop}%` : ""}`}</Text>}
      </View>

      <View style={s.detailBody}>
        {look.dressedUrl ? (
          <Image source={{ uri: look.dressedUrl, cacheKey: look.dressedKey ?? undefined }} style={s.detailImage} contentFit="contain" />
        ) : (
          <View style={[s.detailImage, { alignItems: "center", justifyContent: "center" }]}>
            <SymbolView name="tshirt" tintColor={color.grey400} size={32} />
          </View>
        )}
        <View style={s.detailItems}>
          {items === null
            ? [0, 1, 2].map((n) => <Skeleton key={n} style={s.itemImage} />)
            : items.map((i) => (
                <Pressable
                  key={i.id}
                  onPress={() => { onClose(); router.navigate({ pathname: "/closet", params: { item: i.id } }); }}
                  accessibilityRole="button"
                  accessibilityLabel={i.tags.name_ko ?? i.color}
                >
                  <Image source={{ uri: i.imageUrl ?? undefined, cacheKey: i.imageKey }} style={s.itemImage} contentFit="contain" />
                </Pressable>
              ))}
        </View>
      </View>

      {!!look.reason && <Text style={font.body}>{look.reason}</Text>}
    </View>
  );
}

const CELL_H = 52;
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  content: { paddingHorizontal: space.lg, paddingBottom: space.xxl, gap: space.lg },
  monthNav: { flexDirection: "row", alignItems: "center", gap: space.md, height: 40, paddingHorizontal: space.md, borderRadius: 20 },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  week: { width: `${100 / 7}%`, textAlign: "center", paddingBottom: space.sm },
  cell: { width: `${100 / 7}%`, padding: 2 },
  dayBox: { height: CELL_H, borderRadius: radius.sm, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  dayBoxFilled: { backgroundColor: color.silhouetteBg },
  dayBoxToday: { borderWidth: 1.5, borderColor: color.primary },
  dayImage: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
  dayNum: { position: "absolute", top: 3, left: 5, fontSize: 11, fontWeight: "600", color: color.grey600 },
  summary: { paddingHorizontal: space.lg, paddingVertical: space.md, borderRadius: radius.lg, backgroundColor: color.grey50, overflow: "hidden" },
  card: { padding: space.lg, borderRadius: radius.lg, backgroundColor: color.grey50, gap: space.md },
  similarRow: { flexDirection: "row", gap: space.sm },
  similarItem: { flex: 1, gap: space.xs },
  similarImage: { aspectRatio: 1, borderRadius: radius.md, backgroundColor: color.silhouetteBg, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  fill: { width: "100%", height: "100%" },
  detail: { paddingHorizontal: space.xl, paddingBottom: space.xl, gap: space.lg },
  detailBody: { flexDirection: "row", gap: space.md },
  detailImage: { flex: 1, aspectRatio: 9 / 16, borderRadius: radius.md, backgroundColor: color.silhouetteBg },
  detailItems: { width: 84, gap: space.sm },
  itemImage: { width: 84, height: 84, borderRadius: radius.md, backgroundColor: color.grey50 },
});
