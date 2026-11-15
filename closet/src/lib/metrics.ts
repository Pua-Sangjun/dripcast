// 기기 배경 제거 시간 실측 (최적화 전후 비교·포트폴리오 수치용). 이 기기에만 쌓임
import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "metrics:cutout-ms";
const MAX = 200; // 최근 200번만

let queue = Promise.resolve(); // 2장씩 동시에 등록돼도 기록이 덮어써지지 않게 한 번에 하나씩

export function recordCutoutMs(ms: number) {
  if (__DEV__) console.log(`[metrics] 배경 제거 ${ms}ms`);
  queue = queue.then(async () => {
    const list = await readList();
    await AsyncStorage.setItem(KEY, JSON.stringify([...list, ms].slice(-MAX)));
  }).catch(() => {});
}

export type CutoutStats = { count: number; median: number; p90: number };

/** 중앙값·상위 10% (평균은 첫 실행처럼 튀는 값에 끌려가서 안 씀) */
export async function cutoutStats(): Promise<CutoutStats | null> {
  const list = await readList();
  if (!list.length) return null;
  const sorted = [...list].sort((a, b) => a - b);
  const at = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  return { count: list.length, median: at(0.5), p90: at(0.9) };
}

async function readList(): Promise<number[]> {
  try {
    const list = JSON.parse((await AsyncStorage.getItem(KEY)) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
