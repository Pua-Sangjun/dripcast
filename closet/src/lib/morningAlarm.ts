import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import { supabase } from "./supabase";

export type AlarmTime = { hour: number; minute: number };

const CONTENT = { title: "오늘 입을 옷 볼까요?", body: "날씨와 일정에 맞춰 골라드릴게요" };

const KEY = "morningAlarm";

export const ALARM_TIMES: AlarmTime[] = [
  { hour: 6, minute: 30 }, { hour: 7, minute: 0 }, { hour: 7, minute: 30 }, { hour: 8, minute: 0 }, { hour: 8, minute: 30 },
];
export const DEFAULT_ALARM: AlarmTime = { hour: 7, minute: 30 };
export const alarmLabel = (t: AlarmTime) => `${t.hour}:${String(t.minute).padStart(2, "0")}`;

export async function testAlarmInAMinute(): Promise<boolean> {
  if (!(await Notifications.requestPermissionsAsync()).granted) return false;
  await Notifications.scheduleNotificationAsync({
    content: CONTENT,
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 60 },
  });
  return true;
}

export async function loadAlarm(): Promise<AlarmTime | null> {
  const raw = await AsyncStorage.getItem(KEY).catch(() => null);
  return raw ? (JSON.parse(raw) as AlarmTime) : null;
}

export async function setAlarm(t: AlarmTime | null): Promise<boolean> {
  if (t) {
    const perm = await Notifications.requestPermissionsAsync();
    if (!perm.granted) return false;
  }
  await Notifications.cancelAllScheduledNotificationsAsync();
  const pushToken = t ? await devicePushToken() : null;
  const { data: { user } } = await supabase.auth.getUser();
  if (user) {
    await supabase.from("profiles").update({
      alarm_minutes: t ? t.hour * 60 + t.minute : null,
      push_token: pushToken,
      push_env: pushToken ? pushEnv : null,
    }).eq("user_id", user.id);
  }
  if (t && !pushToken) {
    await Notifications.scheduleNotificationAsync({
      content: CONTENT,
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: t.hour, minute: t.minute },
    });
  }
  await AsyncStorage.setItem(KEY, JSON.stringify(t));
  return true;
}

export const notificationsAllowed = () => Notifications.getPermissionsAsync().then((p) => p.granted).catch(() => false);

/**
 * 앱이 앞으로 올 때마다: 아침 알림을 켜 둔 채로 설정 앱에서 알림 권한을 끄거나 다시 켰을 때 서버를 맞춤.
 * 꺼짐 → 서버의 푸시 토큰을 지움 (iOS가 알림을 안 띄워도 Apple 서버는 받아 주고 우리 서버는 모름 → 추천 비용만 나감)
 * 켜짐 → 토큰을 다시 등록 (알림 시각은 그대로). 서버 값이 이미 같으면 아무것도 안 씀. 반환: 권한이 켜져 있는지
 */
export async function syncAlarmPermission(): Promise<boolean> {
  const [alarm, allowed] = await Promise.all([loadAlarm(), notificationsAllowed()]);
  if (!alarm) return allowed;
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return allowed;
  const { data: profile } = await supabase.from("profiles").select("push_token").eq("user_id", user.id).maybeSingle();
  if (!profile || !!profile.push_token === allowed) return allowed;
  const token = allowed ? await devicePushToken() : null;
  if (allowed && !token) return allowed;
  await supabase.from("profiles").update({ push_token: token, push_env: token ? pushEnv : null }).eq("user_id", user.id);
  return allowed;
}

const pushEnv = __DEV__ ? "sandbox" : "production"; // 개발 빌드는 Apple 테스트 서버

async function devicePushToken(): Promise<string | null> {
  const token = Notifications.getDevicePushTokenAsync().then((r) => (typeof r.data === "string" ? r.data : null)).catch(() => null);
  return Promise.race([token, new Promise<null>((r) => setTimeout(() => r(null), 5000))]);
}
