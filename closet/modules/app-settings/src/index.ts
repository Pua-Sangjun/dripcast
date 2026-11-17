import { Linking } from "react-native";
import { requireOptionalNativeModule } from "expo";

type NativeAppSettings = { openNotificationSettingsAsync(): Promise<boolean> };

// iOS 전용. Android·웹이나 네이티브 빌드 전에는 null
const Native = requireOptionalNativeModule<NativeAppSettings>("AppSettings");

/** 설정 앱의 이 앱 알림 화면을 바로 엶. 못 열면 앱 설정 화면으로 */
export async function openNotificationSettings() {
  const opened = await Native?.openNotificationSettingsAsync().catch(() => false);
  if (!opened) await Linking.openSettings();
}
