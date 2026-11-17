// 아침 알림: 기기 안에서 매일 같은 시각에 울리는 알림 (서버 푸시 아님 → 무료 Apple 계정에서도 됨)
// 알림은 기기마다 따로라 설정도 기기 저장소에
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";

export type AlarmTime = { hour: number; minute: number };

const CONTENT = { title: "오늘 입을 옷 볼까요?", body: "날씨와 일정에 맞춰 골라드릴게요" };

const KEY = "morningAlarm";

export const ALARM_TIMES: AlarmTime[] = [
  { hour: 6, minute: 30 }, { hour: 7, minute: 0 }, { hour: 7, minute: 30 }, { hour: 8, minute: 0 }, { hour: 8, minute: 30 },
];
export const alarmLabel = (t: AlarmTime) => `${t.hour}:${String(t.minute).padStart(2, "0")}`;

/** 개발용: 같은 알림을 1분 뒤 한 번만 (매일 알림은 그대로). 권한을 거절했으면 false */
export async function testAlarmInAMinute(): Promise<boolean> {
  if (!(await Notifications.requestPermissionsAsync()).granted) return false;
  await Notifications.scheduleNotificationAsync({
    content: CONTENT,
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 60 },
  });
  return true;
}

/** 저장된 알림 시각 (꺼져 있으면 null) */
export async function loadAlarm(): Promise<AlarmTime | null> {
  const raw = await AsyncStorage.getItem(KEY).catch(() => null);
  return raw ? (JSON.parse(raw) as AlarmTime) : null;
}

/**
 * 알림 켜기(시각) / 끄기(null). 알림 권한을 거절했으면 false.
 * 이 앱이 예약하는 알림은 아침 알림뿐이라 전부 지우고 다시 예약
 */
export async function setAlarm(t: AlarmTime | null): Promise<boolean> {
  if (t) {
    const perm = await Notifications.requestPermissionsAsync();
    if (!perm.granted) return false;
  }
  await Notifications.cancelAllScheduledNotificationsAsync();
  if (t) {
    await Notifications.scheduleNotificationAsync({
      content: CONTENT,
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: t.hour, minute: t.minute },
    });
  }
  await AsyncStorage.setItem(KEY, JSON.stringify(t));
  return true;
}
