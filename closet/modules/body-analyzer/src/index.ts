import { requireOptionalNativeModule } from "expo";

export type BodyRatios = { shoulderHip: number; legTorso?: number; ms: number };
export type BodyError = "no_person" | "no_torso" | "bad_image" | "unsupported";

type NativeBodyAnalyzer = {
  analyzeAsync(uri: string): Promise<BodyRatios | { error: Exclude<BodyError, "unsupported"> }>;
};

// iOS 전용. Android·웹이나 네이티브 빌드 전에는 null
const Native = requireOptionalNativeModule<NativeBodyAnalyzer>("BodyAnalyzer");

/** 전신 사진의 체형 비율 (기기 안에서 분석) */
export async function analyzeBody(uri: string): Promise<BodyRatios | { error: BodyError }> {
  if (!Native) return { error: "unsupported" };
  try {
    return await Native.analyzeAsync(uri);
  } catch {
    return { error: "bad_image" };
  }
}
