// 손끝 피드백 (expo-haptics). 네이티브 모듈이 빌드에 없으면 아무것도 안 함
type Kind = "success" | "error" | "warning" | "light" | "selection";

type HapticsModule = {
  notificationAsync: (t: unknown) => Promise<void>;
  impactAsync: (s: unknown) => Promise<void>;
  selectionAsync: () => Promise<void>;
  NotificationFeedbackType: Record<"Success" | "Error" | "Warning", unknown>;
  ImpactFeedbackStyle: Record<"Light", unknown>;
};

let mod: HapticsModule | null | undefined;
function load() {
  if (mod !== undefined) return mod;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- 모듈 없는 빌드에서 앱이 죽지 않게
    mod = require("expo-haptics") as HapticsModule;
  } catch {
    mod = null;
  }
  return mod;
}

export function haptic(kind: Kind) {
  const h = load();
  if (!h) return;
  const run =
    kind === "selection" ? h.selectionAsync()
    : kind === "light" ? h.impactAsync(h.ImpactFeedbackStyle.Light)
    : h.notificationAsync(h.NotificationFeedbackType[kind === "success" ? "Success" : kind === "error" ? "Error" : "Warning"]);
  run.catch(() => {});
}
