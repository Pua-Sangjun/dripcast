import { useCallback, useEffect, useRef, useState } from "react";
import { Image as RNImage, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { router, useFocusEffect } from "expo-router";
import { SymbolView } from "expo-symbols";
import * as WebBrowser from "expo-web-browser";
import { dressOutfit, fetchRecommendation, loadMorningRec, loadTodayRec, markWorn, saveTodayRec, type Recommendation } from "../../lib/recommend";
import { codeOf, messageOf, type AppErrorCode } from "../../lib/errors";
import { shownPath } from "../../lib/closet";
import { toast, toastError } from "../../lib/feedback";
import { haptic } from "../../lib/haptics";
import { silhouetteImage, useProfile } from "../../lib/profile";
import { DressedLook } from "../../ui/DressedLook";
import { BottomSheet } from "../../ui/BottomSheet";
import { ProfileSetup } from "../../ui/ProfileSetup";
import { Highlight, TapDemo, TourCard } from "../../ui/Onboarding";
import { tourNext, useTourStep } from "../../lib/onboarding";
import { BottomCTA, Button, Chip, Notice, ScreenTitle, Skeleton } from "../../ui/components";
import { color, font, radius, space } from "../../ui/theme";

const LABEL: Record<string, string> = { outer: "아우터", top: "상의", bottom: "하의", shoes: "신발" };
const ORDER = ["outer", "top", "bottom", "shoes"];
const todayLabel = () =>
  new Date().toLocaleDateString("ko-KR", { month: "long", day: "numeric", weekday: "long" });

export default function TodayScreen() {
  const [rec, setRec] = useState<Recommendation | null>(null);
  const [worn, setWorn] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [busy, setBusy] = useState<"next" | null>(null);
  const [error, setError] = useState<{ code: AppErrorCode; message: string } | null>(null);
  const profile = useProfile();
  const [editingProfile, setEditingProfile] = useState(false);
  const [dressFailed, setDressFailed] = useState<string | null>(null);

  // 실루엣에 입히기 (자동). 실패하면 옷 사진 격자로 대체
  const hasProfile = !!profile;
  // force = 방금 실루엣을 골라서(프로필이 막 생겨서) 이 함수가 아직 예전 값을 볼 때
  const dress = useCallback((r: Recommendation, force = false) => {
    if ((!hasProfile && !force) || r.dressed) return;
    setDressFailed(null);
    dressOutfit(r)
      .then((next) => setRec((cur) => (cur?.outfit.id === next.outfit.id ? next : cur)))
      .catch((e) => setDressFailed(messageOf(e)));
  }, [hasProfile]);

  const show = useCallback((r: Recommendation) => {
    setRec(r);
    setWorn(false);
    setError(null);
    dress(r);
  }, [dress]);

  const fetchNew = useCallback(async () => {
    try {
      show(await fetchRecommendation());
    } catch (e) {
      setError({ code: codeOf(e), message: messageOf(e) });
    }
  }, [show]);

  // "다른 코디 볼래요"를 한 번 누르면 계속 넘겨볼 가능성이 높아서, 다음 코디를 미리 받아둠.
  // 입힌 그림은 미리 만들지 않음: 이미지 생성이 가장 비싸서, 실제로 화면에 나올 때(show → dress)만
  const ahead = useRef<{ after: string; next: Promise<Recommendation> } | null>(null);
  const prefetch = (cur: Recommendation) => {
    const next = fetchRecommendation(cur.outfit.item_ids, { save: false });
    next.catch(() => {});
    ahead.current = { after: cur.outfit.id, next };
  };

  // 첫 진입: 오늘 받은 추천이 있으면 즉시 표시, 없으면 새로 받기
  useEffect(() => {
    // 오늘 이미 본 추천 → 없으면 서버가 아침 알림 때 미리 계산해 둔 추천 → 그것도 없으면 새로 받기
    loadTodayRec()
      .then((cached) => cached ?? loadMorningRec().catch(() => null))
      .then((cached) => {
        if (cached) {
          setRec(cached.rec);
          setWorn(cached.worn);
          dress(cached.rec);
          return;
        }
        return fetchNew();
      })
      .finally(() => setInitialLoading(false));
  }, [fetchNew, dress]);

  // 옷 추가 탭에서 돌아왔을 때, 옷이 부족해서 실패했던 상태면 다시 시도
  useFocusEffect(useCallback(() => {
    if (error?.code !== "need_more_items") return;
    fetchNew().catch(() => {});
  }, [error?.code, fetchNew]));

  const onNext = async () => {
    if (!rec) return;
    haptic("light");
    setBusy("next");
    const ready = ahead.current?.after === rec.outfit.id ? ahead.current.next : null;
    ahead.current = null;
    try {
      const r = await (ready ?? Promise.reject()).catch(() => fetchRecommendation(rec.outfit.item_ids, { save: false }));
      await saveTodayRec(r, false);
      show(r);
      prefetch(r);
    } catch (e) {
      // 보여주던 추천은 그대로 두고 안내만
      toastError(messageOf(e));
    }
    setBusy(null);
  };

  // 누르는 즉시 완료로 보여주고, 실패하면 되돌림
  const onWorn = async () => {
    if (!rec) return;
    setWorn(true);
    try {
      await markWorn(rec);
      toast("오늘 입은 옷으로 기록했어요");
    } catch (e) {
      setWorn(false);
      toastError(messageOf(e));
    }
  };

  const retry = () => {
    setError(null);
    setInitialLoading(true);
    fetchNew().finally(() => setInitialLoading(false));
  };

  const step = useTourStep();
  return (
    <View style={s.screen}>
      <ScreenTitle
        subtitle={todayLabel()}
        title="오늘의 추천"
        right={
          // 내 실루엣 — 눌러서 언제든 변경 (아직 안 골랐으면 빈 사람 모양 → 처음부터 고르기)
          <Pressable onPress={() => setEditingProfile(true)} hitSlop={8} style={[s.me, !profile && s.meEmpty]} accessibilityRole="button" accessibilityLabel={profile ? "내 실루엣 바꾸기" : "내 실루엣 고르기"}>
            {profile
              ? <RNImage source={silhouetteImage(profile.body_set, profile.silhouette)} style={s.meImg} resizeMode="cover" />
              : <SymbolView name="person.fill" tintColor={color.grey400} size={22} />}
          </Pressable>
        }
      />

      {(step === 3 || step === 4) && (
        <View style={s.tour}>
          <TourCard step={step} onNext={step === 4 ? () => { tourNext(); router.navigate("/history"); } : undefined}>
            {step === 4 && <TapDemo label="이거 입을래요" />}
          </TourCard>
        </View>
      )}

      {initialLoading ? (
        <LoadingSkeleton />
      ) : error || !rec ? (
        error?.code === "need_more_items" ? (
          <Notice title="옷장이 비어 있어요" description={error.message}>
            <View style={s.noticeAction}>
              <Button label="옷 추가하러 가기" onPress={() => router.navigate("/closet")} />
            </View>
          </Notice>
        ) : (
          <Notice title="추천을 불러오지 못했어요" description={error?.message}>
            <View style={s.noticeAction}>
              <Button label="다시 시도" variant="secondary" onPress={retry} />
            </View>
          </Notice>
        )
      ) : (
        <>
          <ScrollView contentContainerStyle={s.content}>
            <Situation rec={rec} />
            {/* 핵심 메시지를 먼저: 이유 → 옷 → 팁 */}
            {busy === "next" ? (
              <OutfitSkeleton />
            ) : (
              <>
                <Text style={[font.body, { fontSize: 17, color: color.text }]}>{rec.outfit.reason}</Text>
                {profile && !dressFailed && <DressedLook rec={rec} profile={profile} />}
                {profile === null && (
                  // 실루엣을 아직 안 골랐으면: 고르면 이 코디를 입혀서 보여줌
                  <Pressable onPress={() => setEditingProfile(true)} style={s.pickSilhouette} accessibilityRole="button">
                    <SymbolView name="person.fill" tintColor={color.grey400} size={28} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={font.label}>내 실루엣에 입혀보기</Text>
                      <Text style={font.caption}>성별과 체형을 고르면 이 코디를 입혀서 보여드려요</Text>
                    </View>
                    <SymbolView name="chevron.right" tintColor={color.grey400} size={13} />
                  </Pressable>
                )}
                {!!profile && !!dressFailed && (
                  <Pressable onPress={() => dress(rec)} hitSlop={8} accessibilityRole="button">
                    <Text style={[font.caption, { textAlign: "center" }]}>{dressFailed} · 다시 입혀보기</Text>
                  </Pressable>
                )}
                <ItemList rec={rec} />
              </>
            )}
            {busy !== "next" && !!rec.buy?.length && <BuyCard buy={rec.buy} />}
          </ScrollView>

          <BottomCTA overTabBar>
            <Button label="다른 코디 볼래요" variant="secondary" onPress={onNext} disabled={busy === "next"} />
            <Highlight on={step === 4} style={{ flex: 1 }}>
              <Button label={worn ? "입었어요 ✓" : "이거 입을래요"} onPress={onWorn} disabled={worn || busy === "next"} style={{ flex: 0 }} />
            </Highlight>
          </BottomCTA>
        </>
      )}

      <BottomSheet visible={editingProfile} onClose={() => setEditingProfile(false)}>
        <ProfileSetup
          initial={profile}
          onClose={() => setEditingProfile(false)}
          startStep={profile ? 1 : 0} // 이미 골랐으면 실루엣부터, 처음이면 성별부터
          onDone={() => {
            setEditingProfile(false);
            toast(profile ? "내 실루엣을 바꿨어요" : "내 실루엣에 입혀볼게요");
            ahead.current = null; // 미리 받아둔 건 예전 실루엣으로 입힌 그림
            // 실루엣이 바뀌었으니 새 실루엣으로 다시 입힘
            if (rec) {
              const r = { ...rec, dressed: undefined };
              setRec(r);
              dress(r, true);
            }
          }}
        />
      </BottomSheet>
    </View>
  );
}

// 기온 → 느낌 (아침·낮 따로 보여줌)
const feel = (t: number) => (t <= 4 ? "추워요" : t <= 11 ? "쌀쌀해요" : t <= 16 ? "선선해요" : t <= 22 ? "포근해요" : t <= 27 ? "더워요" : "무더워요");

/** 무엇을 보고 골랐는지: 아침·낮 기온과 느낌, 오늘 일정, 비, 오늘 팁 한 줄 (날씨 얘기라 한 칸에 모음) */
function Situation({ rec }: { rec: Recommendation }) {
  const { min, max, pop, rain } = rec.weather;
  const schedules = rec.schedules ?? []; // 예전에 받아둔 추천에는 일정 정보가 없음 → 아무것도 안 보여줌
  return (
    <View style={s.situation}>
      <View style={s.temps}>
        <Temp label="아침" value={min} />
        <View style={s.tempDivider} />
        <Temp label="낮" value={max} />
      </View>
      {(schedules.length > 0 || pop >= 30) && (
        <View style={s.chips}>
          {schedules.slice(0, 3).map((t) => <Chip key={t} label={t} />)}
          {rain ? <Chip label={`비 예보 ${pop}%`} /> : pop >= 30 && <Chip label={`강수 ${pop}%`} />}
        </View>
      )}
      {!!rec.tip && <Text style={[font.caption, { color: color.grey600 }]}>{rec.tip}</Text>}
    </View>
  );
}

function Temp({ label, value }: { label: string; value: number }) {
  return (
    <View style={{ flex: 1, gap: 2 }} accessible accessibilityLabel={`${label} ${value}도, ${feel(value)}`}>
      <Text style={font.caption}>{label}</Text>
      <Text style={font.heading}>{value}°</Text>
      <Text style={[font.caption, { color: color.grey600 }]}>{feel(value)}</Text>
    </View>
  );
}

/** 고른 옷: 내 옷 사진 + 이름, 누르면 옷장에서 그 옷 상세 (옷마다 이유는 화면이 길어져서 읽어주기에만) */
function ItemList({ rec }: { rec: Recommendation }) {
  const items = [...rec.items].sort((a, b) => ORDER.indexOf(a.category) - ORDER.indexOf(b.category));
  return (
    <View style={{ gap: space.sm }}>
      {items.map((i) => (
        <Pressable
          key={i.id}
          onPress={() => router.navigate({ pathname: "/closet", params: { item: i.id } })}
          style={({ pressed }) => [s.itemRow, pressed && { backgroundColor: color.grey100 }]}
          accessibilityRole="button"
          accessibilityLabel={`${LABEL[i.category] ?? ""} ${i.tags.name_ko ?? i.color}${i.why ? `, ${i.why}` : ""}`}
        >
          <View style={s.thumb}>
            {i.imageUrl && (
              <Image source={{ uri: i.imageUrl, cacheKey: shownPath(i) }} cachePolicy="memory-disk" contentFit="contain" transition={150} style={s.img} />
            )}
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={font.caption}>{LABEL[i.category] ?? i.category}</Text>
            <Text style={font.label} numberOfLines={1}>{i.tags.name_ko ?? i.color}</Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

const LACK_TITLE = { thin: "두꺼운 {c}가 없어요", thick: "얇은 {c}가 없어요", none: "{c}가 없어요" };

/** 오늘 기온에 맞는 옷이 옷장에 없을 때: 부족한 것 한 줄씩, 누르면 사면 좋을 옷을 무신사에서 검색 */
function BuyCard({ buy }: { buy: NonNullable<Recommendation["buy"]> }) {
  return (
    <View style={s.buy}>
      {buy.map((b) => (
        <Pressable
          key={b.category}
          onPress={() => WebBrowser.openBrowserAsync(`https://www.musinsa.com/search/goods?keyword=${encodeURIComponent(b.name)}`)}
          style={({ pressed }) => [s.buyRow, pressed && { backgroundColor: color.grey100 }]}
          accessibilityRole="link"
          accessibilityLabel={`${LACK_TITLE[b.lack].replace("{c}", LABEL[b.category])}, ${b.name} 무신사에서 찾아보기`}
        >
          <Text style={[font.label, { flex: 1 }]}>{LACK_TITLE[b.lack].replace("{c}", LABEL[b.category])}</Text>
          <Text style={[font.caption, { color: color.grey600 }]}>찾아보기</Text>
          <SymbolView name="chevron.right" tintColor={color.grey400} size={12} />
        </Pressable>
      ))}
    </View>
  );
}

function LoadingSkeleton() {
  return (
    <View style={s.content}>
      <Skeleton style={{ width: 120, height: 28 }} />
      <OutfitSkeleton />
    </View>
  );
}

/** 이유 한 줄 + 옷 3줄 자리 */
function OutfitSkeleton() {
  return (
    <>
      <Skeleton style={{ width: "85%", height: 22 }} />
      <View style={{ gap: space.sm }}>
        {[0, 1, 2].map((n) => (
          <View key={n} style={s.itemRow}>
            <Skeleton style={s.thumb} />
            <View style={{ flex: 1, gap: space.xs }}>
              <Skeleton style={{ width: "30%", height: 14 }} />
              <Skeleton style={{ width: "70%", height: 16 }} />
            </View>
          </View>
        ))}
      </View>
    </>
  );
}

const s = StyleSheet.create({
  tour: { paddingHorizontal: space.xl, paddingBottom: space.md },
  screen: { flex: 1, backgroundColor: color.bg },
  content: { paddingHorizontal: space.xl, paddingBottom: space.xl, gap: space.xl },
  situation: { gap: space.md, padding: space.lg, borderRadius: radius.lg, backgroundColor: color.grey50 },
  temps: { flexDirection: "row", alignItems: "center" },
  tempDivider: { width: 1, alignSelf: "stretch", backgroundColor: color.grey200, marginHorizontal: space.lg },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.xs },
  itemRow: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.sm, borderRadius: radius.md },
  thumb: { width: 64, height: 64, borderRadius: radius.sm, backgroundColor: color.surface, overflow: "hidden" },
  img: { width: "100%", height: "100%" },
  buy: { paddingHorizontal: space.lg, paddingVertical: space.xs, borderRadius: radius.md, borderWidth: 1, borderColor: color.grey200 },
  buyRow: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.sm, borderRadius: radius.sm },
  meEmpty: { alignItems: "center", justifyContent: "center" },
  pickSilhouette: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, borderRadius: radius.lg, backgroundColor: color.grey50 },
  me: { width: 40, height: 40, borderRadius: 20, backgroundColor: color.silhouetteBg, overflow: "hidden" },
  meImg: { width: 40, height: 85, marginTop: 2 }, // 얼굴·어깨 쪽만 보이게
  noticeAction: { flexDirection: "row", marginTop: space.lg, alignSelf: "stretch" },
});
