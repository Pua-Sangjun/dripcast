import { useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "./supabase";
import type { Rect } from "./dim";

export const TOUR_STEPS = 5;
let step: number | null = null;
let holes: Record<string, Rect> = {};
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function setHole(id: string, r: Rect | null) {
  const old = holes[id];
  if (!r) {
    if (!old) return;
    const { [id]: _, ...rest } = holes;
    holes = rest;
  } else {
    if (old && old.x === r.x && old.y === r.y && old.w === r.w && old.h === r.h) return;
    holes = { ...holes, [id]: r };
  }
  emit();
}
export const useTourHoles = () => useSyncExternalStore(subscribe, () => holes);

async function key(name: string) {
  const { data } = await supabase.auth.getSession();
  return `onboard:${name}:${data.session?.user.id ?? "anon"}`;
}
const seen = async (name: string) => !!(await AsyncStorage.getItem(await key(name)).catch(() => null));
const mark = async (name: string) => AsyncStorage.setItem(await key(name), "1").catch(() => {});

export async function startTourIfNew(): Promise<boolean> {
  if (await seen("tour")) return false;
  const { count, error } = await supabase.from("items").select("id", { count: "exact", head: true });
  if (error) return false;
  if (count) {
    mark("tour");
    return false;
  }
  step = 1;
  emit();
  return true;
}

export async function replayOnboarding() {
  await Promise.all(["tour", "demo-album", "demo-link"].map(async (n) => AsyncStorage.removeItem(await key(n)).catch(() => {})));
  step = 1;
  emit();
}

export const tourNext = () => {
  step = step && step < TOUR_STEPS ? step + 1 : null;
  if (step === null) mark("tour");
  emit();
};

export const tourSkip = () => {
  step = null;
  mark("tour");
  emit();
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useTourStep = () => useSyncExternalStore(subscribe, () => step);

export async function shouldShowAddDemo(kind: "album" | "link") {
  if (await seen(`demo-${kind}`)) return false;
  mark(`demo-${kind}`);
  return true;
}
