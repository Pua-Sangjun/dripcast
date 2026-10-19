import { requireOptionalNativeModule } from "expo";

type NativeBackgroundRemover = {
  isSupported: boolean;
  removeBackgroundAsync(uri: string): Promise<string | null>;
};

// iOS 전용. Android·웹이나 네이티브 빌드 전에는 null → 원본 사용
const Native = requireOptionalNativeModule<NativeBackgroundRemover>("BackgroundRemover");

/** 옷만 남긴 투명 PNG의 file:// URI. 지원하지 않거나 실패하면 null */
export async function removeBackground(uri: string): Promise<string | null> {
  if (!Native?.isSupported) return null;
  try {
    return await Native.removeBackgroundAsync(uri);
  } catch {
    return null;
  }
}
