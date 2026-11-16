import { requireOptionalNativeModule } from "expo";

export type CutoutCandidates = { plain: string; noShadow?: string };

type NativeBackgroundRemover = {
  isSupported: boolean;
  cutoutCandidatesAsync(uri: string): Promise<CutoutCandidates | null>;
};

// iOS 전용. Android·웹이나 네이티브 빌드 전에는 null → 원본 사용
const Native = requireOptionalNativeModule<NativeBackgroundRemover>("BackgroundRemover");

/**
 * 옷만 남긴 투명 PNG 후보 (file:// URI). plain = 그대로, noShadow = 옷에 붙은 그림자까지 지운 것(있을 때만).
 * 어느 쪽이 깨끗한지는 서버가 검증해서 고름. 지원하지 않거나 실패하면 null
 */
export async function cutoutCandidates(uri: string): Promise<CutoutCandidates | null> {
  if (!Native?.isSupported) return null;
  try {
    return await Native.cutoutCandidatesAsync(uri);
  } catch {
    return null;
  }
}
