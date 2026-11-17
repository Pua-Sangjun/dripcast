import { useCallback, useEffect, useState } from "react";
import { Image as RNImage, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, AppState, Alert, Animated } from "react-native";
import { Image } from "expo-image";
import { useFocusEffect } from "expo-router";
import { SymbolView } from "expo-symbols";
import { deleteAccount, loadAccount, loadStats, updateNickname, type Account, type Stats } from "../lib/account";
import { appleRevokeCode, signOut } from "../lib/auth";
import { messageOf } from "../lib/errors";
import { cutoutStats, type CutoutStats } from "../lib/metrics";
import { confirm, prompt, toast, toastError } from "../lib/feedback";
import { ALARM_TIMES, DEFAULT_ALARM, alarmLabel, loadAlarm, notificationsAllowed, setAlarm, testAlarmInAMinute, type AlarmTime } from "../lib/morningAlarm";
import { FITS, MOODS, SILHOUETTES, daysLabel, saveStyle, silhouetteImage, suggestStyle, useProfile } from "../lib/profile";
import { BottomSheet } from "../ui/BottomSheet";
import { openNotificationSettings } from "../../modules/app-settings/src";
import { ProfileSetup } from "../ui/ProfileSetup";
import { RoutineSheet } from "../ui/RoutineSheet";
import { Choices, ScreenTitle, Skeleton } from "../ui/components";
import { color, font, radius, space } from "../ui/theme";

const PROVIDER_NAME = { kakao: "카카오", google: "Google", apple: "Apple" } as const;

export default function MyScreen() {
  const profile = useProfile();
  const [account, setAccount] = useState<Account | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [cutout, setCutout] = useState<CutoutStats | null>(null);
  const [editingStep, setEditingStep] = useState<number | null>(null); // 실루엣 시트를 열 단계 (null = 닫힘)
  const [editingRoutine, setEditingRoutine] = useState<number | "new" | null>(null);

  const [refreshing, setRefreshing] = useState(false);

  // 아침 알림: 토글로 켜고 끄고, 시각은 따로 고름 (고르면 바로 적용하고 닫음)
  const [alarm, setAlarmState] = useState<AlarmTime | null>(null);
  const [editingAlarm, setEditingAlarm] = useState(false);
  useEffect(() => {
    loadAlarm().then(setAlarmState).catch(() => {});
  }, []);
  // 설정 앱에서 알림 권한을 끌 수 있어서, 이 화면이 다시 보이거나 앱이 앞으로 올 때마다 확인
  const [allowed, setAllowed] = useState(true);
  useFocusEffect(useCallback(() => {
    notificationsAllowed().then(setAllowed);
    const sub = AppState.addEventListener("change", (s) => s === "active" && notificationsAllowed().then(setAllowed));
    return () => sub.remove();
  }, []));
  const alarmOn = !!alarm && allowed; // 토글은 "실제로 알림이 오는지" 그대로 (설정에서 꺼져 있으면 꺼짐)
  const applyAlarm = async (next: AlarmTime | null) => {
    try {
      if (!(await setAlarm(next))) {
        // iOS는 설정에서 끈 알림 권한을 앱이 다시 물어볼 수 없어서, 켜는 곳(설정)으로 한 번 안내
        Alert.alert("알림을 허용해 주세요", "설정에서 dripcast 알림을 켜면 아침마다 오늘 입을 옷을 알려드려요", [
          { text: "취소", style: "cancel" },
          { text: "설정 열기", onPress: () => openNotificationSettings() }, // dripcast 알림 화면으로 바로
        ]);
        return;
      }
      setAlarmState(next);
      if (next) setAllowed(true);
      toast(next ? `매일 ${alarmLabel(next)}에 알려드릴게요` : "아침 알림을 껐어요");
    } catch (e) {
      toastError(messageOf(e));
    }
  };
  const toggleAlarm = (on: boolean) => applyAlarm(on ? alarm ?? DEFAULT_ALARM : null); // 처음 켜면 7:30
  const chooseAlarm = (key: string) => {
    setEditingAlarm(false);
    const next = ALARM_TIMES.find((t) => alarmLabel(t) === key);
    if (next) applyAlarm(next);
  };

  const reload = useCallback(
    () =>
      Promise.all([
        loadAccount().then(setAccount).catch((e) => toastError(messageOf(e))),
        loadStats().then(setStats).catch(() => {}),
        __DEV__ && cutoutStats().then(setCutout),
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

  const logout = async () => {
    const ok = await confirm({
      title: "로그아웃할까요?",
      message: "다시 로그인하면 옷장이 그대로 돌아와요.",
      confirmLabel: "로그아웃",
    });
    if (ok) signOut().catch((e) => toastError(messageOf(e)));
  };

  // 탈퇴는 사진 삭제·연결 끊기까지 몇 초 걸려서, 그동안 멈춘 것처럼 보이지 않게 진행 중 표시
  const [withdrawing, setWithdrawing] = useState(false);
  const withdraw = async () => {
    if (withdrawing) return;
    const ok = await confirm({
      title: "정말 탈퇴할까요?",
      message: "옷장의 옷 사진과 착용 기록이 모두 지워지고, 되돌릴 수 없어요.",
      confirmLabel: "탈퇴하기",
      destructive: true,
    });
    if (!ok) return;
    setWithdrawing(true);
    try {
      // Apple 로그인 사용자는 Apple 창에서 한 번 더 확인 → 그 코드로 서버가 Apple 연결까지 끊음 (취소하면 탈퇴 안 함)
      const appleCode = account?.provider === "apple" ? await appleRevokeCode() : undefined;
      if (appleCode === null) return;
      await deleteAccount(appleCode);
      toast("탈퇴했어요. 그동안 고마웠어요"); // 로그인 화면 위에 뜸
    } catch (e) {
      toastError(messageOf(e));
    } finally {
      setWithdrawing(false);
    }
  };

  const silhouetteName = profile
    ? SILHOUETTES.find((s) => s.key === profile.silhouette)?.name ?? "잘 모르겠어요"
    : "-";
  const fitName = profile ? FITS.find((f) => f.key === profile.fit)?.label : "-";

  return (
    <View style={s.screen}>
      <ScreenTitle title="마이페이지" />
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={color.grey400} />}
      >
        {/* 프로필 카드 */}
        <View style={s.card}>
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
              {account.avatarUrl ? (
                <Image source={{ uri: account.avatarUrl }} style={s.avatar} cachePolicy="memory-disk" />
              ) : (
                <View style={[s.avatar, s.avatarFallback]}>
                  {profile && (
                    <RNImage source={silhouetteImage(profile.body_set, profile.silhouette)} style={s.avatarSilhouette} resizeMode="cover" />
                  )}
                </View>
              )}
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[font.heading, !account.nickname && { color: color.grey500 }]}>{account.nickname ?? "닉네임을 정해주세요"}</Text>
                <Text style={font.caption}>
                  {`${account.provider ? PROVIDER_NAME[account.provider] : "소셜"} 계정으로 로그인했어요`}
                </Text>
              </View>
              <SymbolView name="pencil" tintColor={color.grey400} size={18} />
            </Pressable>
          )}

        </View>

        {/* 작은 기록 */}
        <View style={s.stats}>
          <Stat label="옷장" value={stats ? `${stats.items}벌` : null} />
          <Stat label="이번 달 기록" value={stats ? `${stats.wornDaysThisMonth}일` : null} />
        </View>

        {/* 내 정보 */}
        <Section title="내 정보">
          <Row label="닉네임" value={account?.nickname ?? ""} onPress={editNickname} />
          <Row label="내 실루엣" value={silhouetteName} onPress={() => setEditingStep(1)} />
          <Row label="좋아하는 핏" value={fitName ?? ""} onPress={() => setEditingStep(3)} />
          <Row label="내 스타일" value={suggesting ? "옷장 살펴보는 중…" : profile?.style || "옷장 보고 정리하기"} onPress={editStyle} />
        </Section>

        {/* 캘린더에 안 적는 고정 일정 → 오늘의 추천에 반영 */}
        <Section title="고정 일정">
          {profile?.routines?.map((r, n) => (
            <Row
              key={n}
              label={r.title}
              value={`${daysLabel(r.days)} · ${MOODS.find((m) => m.key === r.mood)?.label ?? ""}`}
              onPress={() => setEditingRoutine(n)}
            />
          ))}
          <Row label="고정 일정 추가" onPress={() => setEditingRoutine("new")} muted />
        </Section>

        <Section title="알림">
          <ToggleRow label="아침 알림" value={alarmOn} onChange={toggleAlarm} />
          {alarmOn && <Row label="알림 시각" value={alarmLabel(alarm!)} onPress={() => setEditingAlarm(true)} />}
        </Section>

        {/* 계정 */}
        <Section title="계정">
          <Row label="로그아웃" onPress={logout} />
          <Row label={withdrawing ? "탈퇴하는 중…" : "회원 탈퇴"} onPress={withdraw} muted />
        </Section>

        {/* 개발 빌드에서만: 기기 배경 제거 실측 */}
        {__DEV__ && (
          <Section title="개발용">
            <Row
              label="알림 1분 뒤 시험"
              onPress={async () =>
                toast((await testAlarmInAMinute()) ? "1분 뒤에 울려요. 홈 화면으로 나가 있어요" : "설정 앱에서 알림을 허용해주세요", "info")}
            />
            <Text style={[font.caption, s.devText]}>
              {cutout
                ? `배경 제거 ${cutout.count}회 · 중앙값 ${cutout.median}ms · 상위 10% ${cutout.p90}ms`
                : "배경 제거 기록이 아직 없어요"}
            </Text>
          </Section>
        )}

      </ScrollView>

      <RoutineSheet index={editingRoutine} onClose={() => setEditingRoutine(null)} />

      <BottomSheet visible={editingAlarm} onClose={() => setEditingAlarm(false)}>
        <View style={s.alarmSheet}>
          <Text style={font.heading}>알림 시각</Text>
          <Text style={[font.body, { color: color.grey600 }]}>매일 이 시간에 오늘 입을 옷을 알려드려요</Text>
          <Choices
            options={ALARM_TIMES.map((t) => ({ key: alarmLabel(t), label: alarmLabel(t) }))}
            value={alarm ? alarmLabel(alarm) : ""}
            onChange={chooseAlarm}
          />
        </View>
      </BottomSheet>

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

function Stat({ label, value }: { label: string; value: string | null }) {
  return (
    <View style={s.stat} accessible accessibilityLabel={value ? `${label} ${value}` : label}>
      <Text style={font.caption}>{label}</Text>
      {value === null ? <Skeleton style={{ width: 48, height: 22 }} /> : <Text style={font.heading}>{value}</Text>}
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space.xs }}>
      <Text style={[font.caption, { paddingHorizontal: space.xs }]}>{title}</Text>
      <View style={s.section}>{children}</View>
    </View>
  );
}

/**
 * 켜고 끄는 줄. iOS 기본 토글(Switch)은 iOS 26에서 크기가 바뀌었는데 React Native가 예전 크기로 자리를 잡아
 * 줄 위쪽으로 밀려 그려짐 → 크기를 직접 정한 토글. 줄 전체를 눌러도 바뀜
 */
function ToggleRow({ label, value, onChange }: { label: string; value: boolean; onChange: (on: boolean) => void }) {
  const [x] = useState(() => new Animated.Value(value ? 1 : 0));
  useEffect(() => {
    Animated.spring(x, { toValue: value ? 1 : 0, useNativeDriver: true, stiffness: 320, damping: 26 }).start();
  }, [value, x]);
  return (
    <Pressable
      onPress={() => onChange(!value)}
      style={s.row}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={label}
    >
      <Text style={[font.label, { flex: 1, fontWeight: "500", color: color.text }]}>{label}</Text>
      <View style={[s.track, { backgroundColor: value ? color.primary : color.grey200 }]}>
        <Animated.View style={[s.thumb, { transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, TRACK_W - THUMB - 4] }) }] }]} />
      </View>
    </Pressable>
  );
}
const TRACK_W = 48;
const THUMB = 24;

function Row({ label, value, onPress, muted }: { label: string; value?: string; onPress: () => void; muted?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.row, pressed && { backgroundColor: color.grey100 }]}
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${value}` : label}
    >
      <Text style={[font.label, { flex: 1, fontWeight: "500", color: muted ? color.grey500 : color.text }]}>{label}</Text>
      {/* 긴 값(내 스타일 문장)은 줄임표로: 라벨 자리를 밀어내지 않게 최대 60% */}
      {!!value && <Text style={[font.label, { fontWeight: "500", color: color.grey500, flexShrink: 1, maxWidth: "60%" }]} numberOfLines={1}>{value}</Text>}
      <SymbolView name="chevron.right" tintColor={color.grey400} size={13} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  alarmSheet: { paddingHorizontal: space.xl, paddingBottom: space.xl, gap: space.md },
  screen: { flex: 1, backgroundColor: color.bg },
  content: { paddingHorizontal: space.xl, paddingBottom: space.xxl, gap: space.xl },
  card: { padding: space.lg, borderRadius: radius.lg, backgroundColor: color.grey50 },
  profileRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  avatar: { width: 56, height: 56, borderRadius: 28 },
  avatarFallback: { backgroundColor: color.silhouetteBg, overflow: "hidden", alignItems: "center" },
  avatarSilhouette: { width: 56, height: 120, marginTop: 4 }, // 얼굴·어깨만 보이게
  stats: { flexDirection: "row", gap: space.md },
  stat: { flex: 1, padding: space.lg, borderRadius: radius.md, backgroundColor: color.grey50, gap: space.xs },
  section: { borderRadius: radius.md, backgroundColor: color.grey50, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.lg, height: 54 },
  track: { width: TRACK_W, height: THUMB + 4, borderRadius: (THUMB + 4) / 2, padding: 2 },
  thumb: { width: THUMB, height: THUMB, borderRadius: THUMB / 2, backgroundColor: "#FFFFFF", shadowColor: "#000", shadowOpacity: 0.15, shadowRadius: 2, shadowOffset: { width: 0, height: 1 } },
  devText: { padding: space.lg },
});
