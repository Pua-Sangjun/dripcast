import { useCallback, useEffect, useState } from "react";
import { Image as RNImage, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { router, useFocusEffect } from "expo-router";
import { dressOutfit, fetchRecommendation, loadTodayRec, markWorn, type Recommendation } from "../lib/recommend";
import { codeOf, messageOf, type AppErrorCode } from "../lib/errors";
import { shownPath } from "../lib/closet";
import { silhouetteImage, useProfile } from "../lib/profile";
import { DressedLook } from "../ui/DressedLook";
import { ProfileSetup } from "../ui/ProfileSetup";
import { BottomCTA, Button, Chip, Notice, ScreenTitle, Skeleton } from "../ui/components";
import { color, font, radius, space } from "../ui/theme";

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
  const [actionError, setActionError] = useState<string | null>(null);
  const profile = useProfile();
  const [editingProfile, setEditingProfile] = useState(false);
  const [dressFailed, setDressFailed] = useState<string | null>(null);

  // 실루엣에 입히기 (자동). 실패하면 옷 사진 격자로 대체
  const hasProfile = !!profile;
  const dress = useCallback((r: Recommendation) => {
    if (!hasProfile || r.dressed) return;
    setDressFailed(null);
    dressOutfit(r)
      .then((next) => setRec((cur) => (cur?.outfit.id === next.outfit.id ? next : cur)))
      .catch((e) => setDressFailed(messageOf(e)));
  }, [hasProfile]);

  const fetchNew = useCallback(async (prev: string[] = []) => {
    setActionError(null);
    try {
      const r = await fetchRecommendation(prev);
      setRec(r);
      setWorn(false);
      setError(null);
      dress(r);
    } catch (e) {
      // 이미 보여주던 추천이 있으면 화면은 유지하고 안내만
      if (prev.length) setActionError(messageOf(e));
      else setError({ code: codeOf(e), message: messageOf(e) });
    }
  }, [dress]);

  // 첫 진입: 오늘 받은 추천이 있으면 즉시 표시, 없으면 새로 받기
  useEffect(() => {
    loadTodayRec()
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
    setBusy("next");
    await fetchNew(rec.outfit.item_ids);
    setBusy(null);
  };

  // 누르는 즉시 완료로 보여주고, 실패하면 되돌림
  const onWorn = async () => {
    if (!rec) return;
    setWorn(true);
    setActionError(null);
    try {
      await markWorn(rec);
    } catch (e) {
      setWorn(false);
      setActionError(messageOf(e));
    }
  };

  const retry = () => {
    setError(null);
    setInitialLoading(true);
    fetchNew().finally(() => setInitialLoading(false));
  };

  return (
    <View style={s.screen}>
      <ScreenTitle
        subtitle={todayLabel()}
        title="오늘의 추천"
        right={profile && (
          // 내 실루엣 — 눌러서 언제든 변경
          <Pressable onPress={() => setEditingProfile(true)} hitSlop={8} style={s.me}>
            <RNImage source={silhouetteImage(profile.body_set, profile.silhouette)} style={s.meImg} resizeMode="cover" />
          </Pressable>
        )}
      />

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
            <Weather rec={rec} />
            {/* 핵심 메시지를 먼저: 이유 → 옷 → 팁 */}
            {busy === "next" ? (
              <OutfitSkeleton />
            ) : (
              <>
                <Text style={[font.body, { fontSize: 17, color: color.text }]}>{rec.outfit.reason}</Text>
                {profile && !dressFailed ? (
                  <>
                    <DressedLook rec={rec} profile={profile} />
                    <ItemNames rec={rec} />
                  </>
                ) : (
                  <>
                    <Outfit rec={rec} />
                    {!!profile && !!dressFailed && (
                      <Pressable onPress={() => dress(rec)} hitSlop={8}>
                        <Text style={[font.caption, { textAlign: "center" }]}>{dressFailed} · 다시 입혀보기</Text>
                      </Pressable>
                    )}
                  </>
                )}
              </>
            )}
            {busy !== "next" && !!rec.tip && (
              <View style={s.tip}>
                <Text style={[font.body, { fontSize: 15, color: color.grey600 }]}>{rec.tip}</Text>
              </View>
            )}
          </ScrollView>

          {!!actionError && <Text style={s.actionError}>{actionError}</Text>}
          <BottomCTA>
            <Button label="다른 거" variant="secondary" onPress={onNext} disabled={busy === "next"} />
            <Button label={worn ? "입었어요 ✓" : "이거 입을래요"} onPress={onWorn} disabled={worn || busy === "next"} />
          </BottomCTA>
        </>
      )}

      <Modal visible={editingProfile} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setEditingProfile(false)}>
        <ProfileSetup
          initial={profile}
          onClose={() => setEditingProfile(false)}
          onDone={() => {
            setEditingProfile(false);
            // 실루엣이 바뀌었으니 새 실루엣으로 다시 입힘
            if (rec) {
              const r = { ...rec, dressed: undefined };
              setRec(r);
              dress(r);
            }
          }}
        />
      </Modal>
    </View>
  );
}

function Weather({ rec }: { rec: Recommendation }) {
  const { min, max, pop, rain } = rec.weather;
  return (
    <View style={s.weather}>
      <Text style={font.heading}>{min}° / {max}°</Text>
      <View style={s.chips}>
        <Chip label={`강수 ${pop}%`} />
        {rain && <Chip label="비 예보" />}
        {max - min >= 8 && <Chip label={`일교차 ${max - min}°`} />}
      </View>
    </View>
  );
}

/** 실루엣 아래 옷 이름 목록 */
function ItemNames({ rec }: { rec: Recommendation }) {
  const items = [...rec.items].sort((a, b) => ORDER.indexOf(a.category) - ORDER.indexOf(b.category));
  return (
    <View style={{ gap: space.sm }}>
      {items.map((i) => (
        <View key={i.id} style={{ flexDirection: "row", gap: space.md }}>
          <Text style={[font.caption, { width: 40 }]}>{LABEL[i.category] ?? i.category}</Text>
          <Text style={[font.label, { flex: 1 }]} numberOfLines={1}>{i.tags.name_ko ?? i.color}</Text>
        </View>
      ))}
    </View>
  );
}

function Outfit({ rec }: { rec: Recommendation }) {
  const items = [...rec.items].sort((a, b) => ORDER.indexOf(a.category) - ORDER.indexOf(b.category));
  return (
    <View style={s.grid}>
      {items.map((i) => (
        <View key={i.id} style={s.cell}>
          <View style={s.imgBox}>
            {i.imageUrl && (
              <Image
                source={{ uri: i.imageUrl, cacheKey: shownPath(i) }}
                cachePolicy="memory-disk"
                contentFit="contain"
                transition={150}
                style={s.img}
              />
            )}
          </View>
          <Text style={font.caption}>{LABEL[i.category] ?? i.category}</Text>
          <Text style={font.label} numberOfLines={1}>{i.tags.name_ko ?? i.color}</Text>
        </View>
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

/** 이유 한 줄 + 옷 3칸 자리 */
function OutfitSkeleton() {
  return (
    <>
      <Skeleton style={{ width: "85%", height: 22 }} />
      <View style={s.grid}>
        {[0, 1, 2].map((n) => (
          <View key={n} style={s.cell}>
            <Skeleton style={{ width: "100%", aspectRatio: 1 }} />
            <Skeleton style={{ width: "60%", height: 16 }} />
          </View>
        ))}
      </View>
    </>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  content: { paddingHorizontal: space.xl, paddingBottom: space.xl, gap: space.xl },
  weather: { gap: space.sm },
  chips: { flexDirection: "row", gap: space.xs },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: space.lg },
  cell: { width: "48%", gap: space.xs },
  imgBox: { width: "100%", aspectRatio: 1, borderRadius: radius.md, backgroundColor: color.surface, overflow: "hidden", marginBottom: space.xs },
  img: { width: "100%", height: "100%" },
  tip: { padding: space.lg, borderRadius: radius.md, backgroundColor: color.grey50 },
  me: { width: 40, height: 40, borderRadius: 20, backgroundColor: color.silhouetteBg, overflow: "hidden" },
  meImg: { width: 40, height: 85, marginTop: 2 }, // 얼굴·어깨 쪽만 보이게
  noticeAction: { flexDirection: "row", marginTop: space.lg, alignSelf: "stretch" },
  actionError: { ...font.caption, color: color.danger, textAlign: "center", paddingHorizontal: space.xl },
});
