import { requireOptionalNativeModule } from "expo";

export type CutoutCandidates = { plain: string; noShadow?: string };

type NativeBackgroundRemover = {
  isSupported: boolean;
  cutoutCandidatesAsync(uri: string): Promise<CutoutCandidates | null>;
};

const Native = requireOptionalNativeModule<NativeBackgroundRemover>("BackgroundRemover");

export async function cutoutCandidates(uri: string): Promise<CutoutCandidates | null> {
  if (!Native?.isSupported) return null;
  try {
    return await Native.cutoutCandidatesAsync(uri);
  } catch {
    return null;
  }
}
