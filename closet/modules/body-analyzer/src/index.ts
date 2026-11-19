import { requireOptionalNativeModule } from "expo";

export type BodyRatios = { shoulderHip: number; legTorso?: number; ms: number };
export type BodyError = "no_person" | "no_torso" | "bad_image" | "unsupported";

type NativeBodyAnalyzer = {
  analyzeAsync(uri: string): Promise<BodyRatios | { error: Exclude<BodyError, "unsupported"> }>;
};

const Native = requireOptionalNativeModule<NativeBodyAnalyzer>("BodyAnalyzer");

export async function analyzeBody(uri: string): Promise<BodyRatios | { error: BodyError }> {
  if (!Native) return { error: "unsupported" };
  try {
    return await Native.analyzeAsync(uri);
  } catch {
    return { error: "bad_image" };
  }
}
