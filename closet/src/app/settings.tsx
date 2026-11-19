// 설정: 앱 설정(알림)·약관·계정. 마이페이지 오른쪽 위 톱니바퀴로 들어옴 (탭들 위에 쌓임, 밀어서 뒤로)
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, AppState, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import Constants from "expo-constants";
import { deleteAccount, loadAccount, useIsAdmin, type Account } from "../lib/account";
import { appleRevokeCode, signOut } from "../lib/auth";
import { messageOf } from "../lib/errors";
import { cutoutStats, type CutoutStats } from "../lib/metrics";
import { confirm, toast, toastError } from "../lib/feedback";
import { ALARM_TIMES, DEFAULT_ALARM, alarmLabel, loadAlarm, notificationsAllowed, setAlarm, testAlarmInAMinute, type AlarmTime } from "../lib/morningAlarm";
import { openPrivacy, openTerms } from "../lib/policies";
import { replayOnboarding } from "../lib/onboarding";
import { CompareSheet } from "../ui/CompareSheet";
import { supabase } from "../lib/supabase";
import { openNotificationSettings } from "../../modules/app-settings/src";
import { BottomSheet } from "../ui/BottomSheet";
import { Row, Section, ToggleRow } from "../ui/ListRows";
import { Choices, ScreenTitle } from "../ui/components";
import { color, font, space } from "../ui/theme";
import { colorOf } from "../ui/ItemFacts";

export default function SettingsScreen() {
  const isAdmin = useIsAdmin();
  const [comparing, setComparing] = useState(false);
  const [rewarming, setRewarming] = useState(false);
  const [account, setAccount] = useState<Account | null>(null);
  const [cutout, setCutout] = useState<CutoutStats | null>(null);
  useEffect(() => {
    loadAccount().then(setAccount).catch(() => {}); // 탈퇴할 때 로그인 방식(Apple)만 봄
    cutoutStats().then(setCutout).catch(() => {});
  }, []);

  // 아침 알림: 토글로 켜고 끄고, 시각은 따로 고름 (고르면 바로 적용하고 닫음)
  const [alarm, setAlarmState] = useState<AlarmTime | null>(null);
  const [editingAlarm, setEditingAlarm] = useState(false);
  useEffect(() => {
    loadAlarm().then(setAlarmState).catch(() => {});
  }, []);
  // 설정 앱에서 알림 권한을 끌 수 있어서, 이 화면이 다시 보이거나 앱이 앞으로 올 때마다 확인
  const [allowed, setAllowed] = useState(true);
  // 켜려는데 권한이 없어 설정 앱으로 보냈을 때 켜려던 시각. 돌아와서 권한이 생겼으면 그대로 켜 줌 (안 그러면 토글이 꺼진 채로 남음)
  const wanted = useRef<AlarmTime | null>(null);
  useFocusEffect(useCallback(() => {
    const check = () => notificationsAllowed().then((ok) => {
      setAllowed(ok);
      const want = wanted.current;
      if (!ok || !want) return;
      wanted.current = null;
      setAlarm(want).then((done) => {
        if (!done) return;
        setAlarmState(want);
        toast(`매일 ${alarmLabel(want)}에 알려드릴게요`);
      }).catch((e) => toastError(messageOf(e)));
    });
    check();
    const sub = AppState.addEventListener("change", (s) => s === "active" && check());
    return () => sub.remove();
  }, []));
  const alarmOn = !!alarm && allowed; // 토글은 "실제로 알림이 오는지" 그대로 (설정에서 꺼져 있으면 꺼짐)
  const applyAlarm = async (next: AlarmTime | null) => {
    try {
      if (!(await setAlarm(next))) {
        // iOS는 설정에서 끈 알림 권한을 앱이 다시 물어볼 수 없어서, 켜는 곳(설정)으로 한 번 안내
        Alert.alert("알림을 허용해 주세요", "설정에서 dripcast 알림을 켜면 아침마다 오늘 입을 옷을 알려드려요", [
          { text: "취소", style: "cancel" },
          {
            text: "설정 열기",
            onPress: () => {
              wanted.current = next; // 설정에서 켜고 돌아오면 이 시각으로 자동으로 켬
              openNotificationSettings(); // dripcast 알림 화면으로 바로
            },
          },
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

  return (
    <View style={s.screen}>
      <ScreenTitle title="설정" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={s.content}>
        <Section title="알림">
          <ToggleRow label="아침 알림" value={alarmOn} onChange={toggleAlarm} />
          {alarmOn && <Row label="알림 시각" value={alarmLabel(alarm!)} onPress={() => setEditingAlarm(true)} />}
        </Section>

        <Section title="도움말">
          <Row
            label="사용법 다시 보기"
            onPress={async () => {
              await replayOnboarding();
              router.back();
              router.navigate("/closet");
            }}
          />
        </Section>

        <Section title="약관 및 정책">
          <Row label="이용약관" onPress={openTerms} />
          <Row label="개인정보처리방침" onPress={openPrivacy} />
        </Section>

        <Section title="계정">
          <Row label="로그아웃" onPress={logout} />
          <Row label={withdrawing ? "탈퇴하는 중…" : "회원 탈퇴"} onPress={withdraw} muted />
        </Section>

        {/* 슈퍼어드민만: 알림 시험, 기기 배경 제거 실측 */}
        {isAdmin && (
          <Section title="개발용">
            <Row label="추천 비교 (지금 vs 새 방식)" onPress={() => setComparing(true)} />
            <Row
              label={rewarming ? "두께·색 다시 판단하는 중…" : "두께·색 다시 판단 (새 기준)"}
              onPress={async () => {
                if (rewarming) return;
                setRewarming(true);
                const { data, error } = await supabase.functions.invoke<{ total: number; changed: { name: string; from: number; to: number; colorFrom: string; colorTo: string; hex: string | null }[] }>("register-garment", { body: { rewarm: true } });
                setRewarming(false);
                if (error || !data) return toastError("다시 매기지 못했어요");
                Alert.alert(
                  `${data.total}벌 중 ${data.changed.length}벌 바뀜`,
                  data.changed.map((c) => `${c.name}: ${c.from === c.to ? "" : `두께 ${c.from}→${c.to} `}색 ${colorOf(c.colorTo, c.hex ?? undefined).label}${c.colorFrom === c.colorTo ? "" : ` (전: ${c.colorFrom})`}`).join("\n") || "바뀐 옷이 없어요",
                );
              }}
            />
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

        <Text style={[font.caption, { textAlign: "center" }]}>버전 {Constants.expoConfig?.version}</Text>
      </ScrollView>

      <CompareSheet visible={comparing} onClose={() => setComparing(false)} />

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
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  content: { paddingHorizontal: space.xl, paddingBottom: space.xxl, gap: space.xl },
  alarmSheet: { paddingHorizontal: space.xl, paddingBottom: space.xl, gap: space.md },
  devText: { padding: space.lg },
});
