// 앱 전역 피드백: 토스트(짧은 알림) · 확인 시트 · 입력 시트
// 화면 어디서든 toast("…") / await confirm({…}) / await prompt({…}) 로 부르고,
// 실제 그리기는 _layout의 <FeedbackHost/>가 한 곳에서 담당
import { useSyncExternalStore } from "react";

export type ToastKind = "success" | "error" | "info";
export type Toast = { id: number; message: string; kind: ToastKind };

export type ConfirmOptions = {
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
};
export type PromptOptions = {
  title: string;
  message?: string;
  initial?: string;
  placeholder?: string;
  maxLength?: number;
  confirmLabel?: string;
};

export type Dialog =
  | ({ type: "confirm"; resolve: (ok: boolean) => void } & ConfirmOptions)
  | ({ type: "prompt"; resolve: (value: string | null) => void } & PromptOptions);

type State = { toast: Toast | null; dialog: Dialog | null };
let state: State = { toast: null, dialog: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

let seq = 0;
export function toast(message: string, kind: ToastKind = "success") {
  set({ toast: { id: ++seq, message, kind } });
}
export const toastError = (message: string) => toast(message, "error");

export function dismissToast(id: number) {
  if (state.toast?.id === id) set({ toast: null });
}

export function confirm(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => set({ dialog: { type: "confirm", ...options, resolve } }));
}

export function prompt(options: PromptOptions): Promise<string | null> {
  return new Promise((resolve) => set({ dialog: { type: "prompt", ...options, resolve } }));
}

export function closeDialog() {
  set({ dialog: null });
}

export function useFeedback() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}
