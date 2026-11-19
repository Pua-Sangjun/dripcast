import { Linking } from "react-native";
import { requireOptionalNativeModule } from "expo";

type NativeAppSettings = { openNotificationSettingsAsync(): Promise<boolean> };

const Native = requireOptionalNativeModule<NativeAppSettings>("AppSettings");

export async function openNotificationSettings() {
  const opened = await Native?.openNotificationSettingsAsync().catch(() => false);
  if (!opened) await Linking.openSettings();
}
