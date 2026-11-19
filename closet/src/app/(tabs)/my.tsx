import { useCallback, useState } from "react";
import { Image as RNImage, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { router, useFocusEffect } from "expo-router";
import { SymbolView } from "expo-symbols";
import { loadAccount, loadStats, updateNickname, type Account, type Stats } from "../../lib/account";
import { messageOf } from "../../lib/errors";
import { prompt, toast, toastError } from "../../lib/feedback";
import { FITS, MOODS, SILHOUETTES, daysLabel, saveStyle, silhouetteImage, suggestStyle, useProfile } from "../../lib/profile";
import { BottomSheet } from "../../ui/BottomSheet";
import { ProfileSetup } from "../../ui/ProfileSetup";
import { RoutineSheet } from "../../ui/RoutineSheet";
import { Row, Section } from "../../ui/ListRows";
import { GlassIconButton, ScreenTitle, Skeleton } from "../../ui/components";
import { color, font, radius, space } from "../../ui/theme";

const PROVIDER_NAME = { kakao: "카카오", google: "Google", apple: "Apple" } as const;

export default function MyScreen() {
  const profile = useProfile();
  const [account, setAccount] = useState<Account | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false); // 사진을 못 받으면 실루엣으로
  const [stats, setStats] = useState<Stats | null>(null);
  const [editingStep, setEditingStep] = useState<number | null>(null); // 실루엣 시트를 열 단계 (null = 닫힘)
  const [editingRoutine, setEditingRoutine] = useState<number | "new" | null>(null);

  const [refreshing, setRefreshing] = useState(false);

  const reload = useCallback(
    () =>
      Promise.all([
        loadAccount().then(setAccount).catch((e) => toastError(messageOf(e))),
        loadStats().then(setStats).catch(() => {}),
      ]),
    [],
  );
  useFocusEffect(useCallback(() => { reload(); }, [reload]));

  const refresh = async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  };

  // 추천이 가장 먼저 지키는 값. 빈칸에 쓰기는 어려워서, 처음엔 옷장을 보고 AI가 쓴 문장을 확인·고치게 함
  const [suggesting, setSuggesting] = useState(false);
  const editStyle = async () => {
    if (suggesting) return; // 살펴보는 중에 또 누르면 두 번 부르지 않게
    let suggestion: string | null = null;
    if (!profile?.style) {
      setSuggesting(true);
      suggestion = await suggestStyle();
      setSuggesting(false);
    }
    const value = await prompt({
      title: "내 스타일",
      message: suggestion
        ? "옷장을 보고 정리해봤어요. 맞으면 저장, 다르면 고쳐주세요. 좋아하는 것·싫어하는 것을 더 적으면 더 잘 맞춰요"
        : "좋아하는 것과 싫어하는 걸 자유롭게 적어주세요. 추천할 때 가장 먼저 지켜요. 지우고 저장하면 다음에 옷장을 보고 다시 정리해요",
      initial: profile?.style ?? suggestion ?? "",
      placeholder: "예: 무채색 미니멀, 와이드 팬츠 좋아함, 큰 로고 싫어함",
      maxLength: 200,
      confirmLabel: "저장",
    });
    if (value === null || value === (profile?.style ?? "")) return;
    try {
      await saveStyle(value);
      toast("스타일을 저장했어요");
    } catch (e) {
      toastError(messageOf(e));
    }
  };

  const editNickname = async () => {
    const value = await prompt({
      title: "닉네임",
      message: "1~20자로 적어주세요",
      initial: account?.nickname ?? "",
      placeholder: "닉네임",
      maxLength: 20,
      confirmLabel: "저장",
    });
    if (value === null || value === account?.nickname) return;
    try {
      await updateNickname(value);
      reload();
      toast("닉네임을 바꿨어요");
    } catch (e) {
      toastError(messageOf(e));
    }
  };

  const silhouetteName = profile
    ? SILHOUETTES.find((s) => s.key === profile.silhouette)?.name ?? "잘 모르겠어요"
    : "고르기";
  const fitName = profile ? FITS.find((f) => f.key === profile.fit)?.label : "고르기";

  return (
    <View style={s.screen}>
      <ScreenTitle
        title="마이페이지"
        right={
          <GlassIconButton symbol="gearshape" label="설정" onPress={() => router.push("/settings")} />
        }
      />
      <ScrollView
        contentContainerStyle={s.content}
        contentInsetAdjustmentBehavior="automatic" // 떠 있는 탭 바 아래로도 끝까지 보이게
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={color.grey400} />}
      >
        {/* 프로필: 상자 없이 바탕 위에. 닉네임은 여기를 눌러 바꿈 */}
        <View>
          {account === null ? (
            <View style={s.profileRow}>
              <Skeleton style={s.avatar} />
              <View style={{ gap: space.sm, flex: 1 }}>
                <Skeleton style={{ width: 120, height: 20 }} />
                <Skeleton style={{ width: 90, height: 14 }} />
              </View>
            </View>
          ) : (
            <Pressable style={s.profileRow} onPress={editNickname} accessibilityRole="button" accessibilityLabel={`${account.nickname ?? "닉네임 없음"}, 닉네임 정하기`}>
              {account.avatarUrl && !avatarFailed ? (
                <Image source={{ uri: account.avatarUrl }} style={s.avatar} cachePolicy="memory-disk" onError={() => setAvatarFailed(true)} />
              ) : (
                <View style={[s.avatar, s.avatarFallback]}>
                  {profile && (
                    <RNImage source={silhouetteImage(profile.body_set, profile.silhouette)} style={s.avatarSilhouette} resizeMode="cover" />
                  )}
                </View>
              )}
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[font.heading, !account.nickname && { color: color.grey500 }]}>{account.nickname ?? "닉네임을 정해주세요"}</Text>
                <Text style={font.caption} numberOfLines={1}>
                  {[
                    `${account.provider ? PROVIDER_NAME[account.provider] : "소셜"}로 로그인`,
                    stats && `옷장 ${stats.items}벌`,
                  ].filter(Boolean).join(" · ")}
                </Text>
              </View>
              <SymbolView name="pencil" tintColor={color.grey400} size={18} />
            </Pressable>
          )}

        </View>

        <TopWornCard stats={stats} />

        {/* 둘 다 추천에 쓰이지만 성격이 달라서 나눔: 나(체형·취향, 거의 안 바뀜) / 내 일주일(요일마다 다름) */}
        <Section title="내 체형·취향">
          <Row label="내 실루엣" value={silhouetteName} onPress={() => setEditingStep(profile ? 1 : 0)} />
          <Row label="좋아하는 핏" value={fitName ?? ""} onPress={() => setEditingStep(profile ? 3 : 0)} />
          <Row label="내 스타일" value={suggesting ? "옷장 살펴보는 중…" : profile?.style || "옷장 보고 정리하기"} onPress={editStyle} />
        </Section>

        <Section title="자주 있는 일정">
          {profile?.routines?.map((r, n) => (
            <Row
              key={n}
              label={r.title}
              value={`${daysLabel(r.days)} · ${MOODS.find((m) => m.key === r.mood)?.label ?? ""}`}
              onPress={() => setEditingRoutine(n)}
            />
          ))}
          <Row label="+ 일정 추가" onPress={() => setEditingRoutine("new")} muted />
        </Section>

      </ScrollView>

      <RoutineSheet index={editingRoutine} onClose={() => setEditingRoutine(null)} />

      <BottomSheet visible={editingStep !== null} onClose={() => setEditingStep(null)}>
        <ProfileSetup
          initial={profile}
          onDone={() => {
            setEditingStep(null);
            toast("내 실루엣을 바꿨어요");
          }}
          onClose={() => setEditingStep(null)}
          startStep={editingStep ?? 0}
        />
      </BottomSheet>
    </View>
  );
}

/** 이번 달 많이 입은 옷 3벌 (날짜별 기록은 기록 탭). "이거 입을래요"를 누를수록 채워짐 */
function TopWornCard({ stats }: { stats: Stats | null }) {
  const month = new Date().getMonth() + 1;
  if (!stats) return <Skeleton style={{ height: 150, borderRadius: radius.lg }} />;
  return (
    <View style={s.card}>
      <Text style={font.label}>{month}월에 자주 입은 옷</Text>
      {stats.topWorn.length ? (
        <View style={s.topRow}>
          {stats.topWorn.map((i) => (
            <Pressable
              key={i.id}
              style={s.topItem}
              onPress={() => router.navigate({ pathname: "/closet", params: { item: i.id } })}
              accessibilityRole="button"
              accessibilityLabel={`${i.tags.name_ko ?? i.color}, ${i.times}번 입음`}
            >
              <Image source={{ uri: i.imageUrl ?? undefined, cacheKey: i.imageKey }} style={s.topImage} contentFit="contain" />
              <Text style={font.caption}>{i.times}번</Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <Text style={font.caption}>{"오늘의 추천에서 '이거 입을래요'를 누르면 여기에 쌓여요"}</Text>
      )}

      {/* 자주 입은 옷의 짝: 옷장을 고르게 입도록 */}
      {stats.unworn.count > 0 && (
        <Pressable onPress={() => router.navigate("/closet")} style={{ gap: space.sm }} accessibilityRole="button" accessibilityLabel={`${month}월에 안 입은 옷 ${stats.unworn.count}벌, 옷장 보기`}>
          <View style={s.unwornHead}>
            <Text style={font.label}>{month}월에 안 입은 옷 {stats.unworn.count}벌</Text>
            <SymbolView name="chevron.right" tintColor={color.grey400} size={13} />
          </View>
          <View style={s.topRow}>
            {stats.unworn.items.map((i) => (
              <Image key={i.id} source={{ uri: i.imageUrl ?? undefined, cacheKey: i.imageKey }} style={s.unwornImage} contentFit="contain" />
            ))}
          </View>
        </Pressable>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: { padding: space.lg, borderRadius: radius.lg, backgroundColor: color.grey50, gap: space.lg },
  topRow: { flexDirection: "row", gap: space.sm },
  // 칸 크기를 개수와 상관없이 고정: flex: 1이면 1벌일 때 한 칸이 줄 전체를 차지해 사진이 엄청 커짐
  topItem: { width: "31%", alignItems: "center", gap: space.xs }, // 3칸 기준
  unwornHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  unwornImage: { width: "23%", aspectRatio: 1, borderRadius: radius.md, backgroundColor: "#FFFFFF" }, // 4칸 기준
  topImage: { width: "100%", aspectRatio: 1, borderRadius: radius.md, backgroundColor: "#FFFFFF" },
  screen: { flex: 1, backgroundColor: color.bg },
  content: { paddingHorizontal: space.xl, paddingBottom: space.xxl, gap: space.xl },
  profileRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  avatar: { width: 56, height: 56, borderRadius: 28 },
  avatarFallback: { backgroundColor: color.silhouetteBg, overflow: "hidden", alignItems: "center" },
  avatarSilhouette: { width: 56, height: 120, marginTop: 4 }, // 얼굴·어깨만 보이게
});
