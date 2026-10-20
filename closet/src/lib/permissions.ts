// 권한 요청 전에 "왜 필요한지" 먼저 알려주기 (iOS 창은 한 번 거절하면 다시 못 띄움)
import { Linking } from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import * as Calendar from "expo-calendar/legacy";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { confirm } from "./feedback";

type Status = { granted: boolean; canAskAgain: boolean };
type Kind = "camera" | "photos" | "location" | "calendar";

const API: Record<Kind, { get: () => Promise<Status>; request: () => Promise<Status> }> = {
  camera: { get: ImagePicker.getCameraPermissionsAsync, request: ImagePicker.requestCameraPermissionsAsync },
  photos: { get: () => ImagePicker.getMediaLibraryPermissionsAsync(), request: () => ImagePicker.requestMediaLibraryPermissionsAsync() },
  location: { get: Location.getForegroundPermissionsAsync, request: Location.requestForegroundPermissionsAsync },
  calendar: { get: Calendar.getCalendarPermissionsAsync, request: Calendar.requestCalendarPermissionsAsync },
};

const PICK_COPY = {
  camera: {
    title: "카메라로 옷을 찍을게요",
    message: "찍은 사진은 옷장 정리에만 써요.",
    denied: "카메라 접근이 꺼져 있어요",
  },
  photos: {
    title: "앨범에서 옷 사진을 고를게요",
    message: "고른 사진만 옷장에 올라가요.",
    denied: "사진 접근이 꺼져 있어요",
  },
} as const;

/** 옷 추가(카메라·앨범): 처음이면 안내 후 요청, 이미 거절했으면 설정으로 안내 */
export async function askPickPermission(kind: "camera" | "photos"): Promise<boolean> {
  const api = API[kind];
  const now = await api.get();
  if (now.granted) return true;
  const copy = PICK_COPY[kind];

  if (now.canAskAgain) {
    const ok = await confirm({ title: copy.title, message: copy.message, confirmLabel: "좋아요", cancelLabel: "나중에" });
    return ok && (await api.request()).granted;
  }

  const go = await confirm({
    title: copy.denied,
    message: "설정에서 허용하면 바로 쓸 수 있어요.",
    confirmLabel: "설정 열기",
    cancelLabel: "닫기",
  });
  if (go) Linking.openSettings();
  return false;
}

const CONTEXT_PRIMER_KEY = "primer:context";

/**
 * 오늘의 추천(위치·캘린더): 아직 안 물어본 게 있으면 한 번만 안내 후 요청.
 * 거절해도 추천은 기본 위치·일정 없이 계속 동작
 */
export async function askContextPermissions(): Promise<{ location: boolean; calendar: boolean }> {
  const [loc, cal] = await Promise.all([API.location.get(), API.calendar.get()]);
  const result = { location: loc.granted, calendar: cal.granted };
  const askLoc = !loc.granted && loc.canAskAgain;
  const askCal = !cal.granted && cal.canAskAgain;
  if (!askLoc && !askCal) return result;

  if (await AsyncStorage.getItem(CONTEXT_PRIMER_KEY).catch(() => null)) return result;
  await AsyncStorage.setItem(CONTEXT_PRIMER_KEY, "1").catch(() => {});

  const what = askLoc && askCal ? "날씨와 일정" : askLoc ? "날씨" : "일정";
  const ok = await confirm({
    title: `오늘 ${what}에 맞춰 골라드릴게요`,
    message: askLoc && askCal
      ? "위치는 동네 날씨에, 캘린더는 오늘 일정에 맞는 옷을 고르는 데만 써요."
      : askLoc
        ? "위치는 동네 날씨를 보는 데만 써요."
        : "캘린더는 오늘 일정에 맞는 옷을 고르는 데만 써요.",
    confirmLabel: "좋아요",
    cancelLabel: "나중에",
  });
  if (!ok) return result;

  // iOS 창은 한 번에 하나씩
  if (askLoc) result.location = (await API.location.request()).granted;
  if (askCal) result.calendar = (await API.calendar.request()).granted;
  return result;
}
