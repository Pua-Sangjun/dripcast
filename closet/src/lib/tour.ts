// 처음 쓰는 사람 안내(코치마크): 실제 화면의 버튼을 밝게 뚫어 보여주고 직접 누르게 함
// closet = 옷장에서 상의·하의 한 벌씩 올리기 → today = 첫 추천에서 "이거 입을래요" → alarm = 아침 알림 켜기
// 화면들은 CoachTarget으로 강조할 자리를 알려주고, TourOverlay(루트)가 그 위를 덮어 그림
import { useSyncExternalStore } from "react";

export type TourStep = "closet" | "today" | "alarm";
export type Rect = { x: number; y: number; w: number; h: number };
type State = { step: TourStep | null; rects: Record<string, Rect>; say: string; fresh: boolean };

let state: State = { step: null, rects: {}, say: "", fresh: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

export const tour = {
  get step() {
    return state.step;
  },
  /** fresh = 이미 있는 옷은 안 세고 안내 중에 새로 올린 옷으로만 넘어감 (다시 보기) */
  get fresh() {
    return state.fresh;
  },
  start: (fresh: boolean) => set({ step: "closet", fresh, say: "" }),
  go: (step: TourStep | null) => set({ step }),
  /** 말풍선 문구 (옷장은 올린 옷에 따라 바뀜) */
  say: (text: string) => state.say !== text && set({ say: text }),
  setRect: (id: string, r: Rect) => {
    const old = state.rects[id];
    if (old && old.x === r.x && old.y === r.y && old.w === r.w && old.h === r.h) return;
    set({ rects: { ...state.rects, [id]: r } });
  },
  clearRect: (id: string) => {
    if (!state.rects[id]) return;
    const { [id]: _, ...rest } = state.rects;
    set({ rects: rest });
  },
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useTour = () => useSyncExternalStore(subscribe, () => state);
