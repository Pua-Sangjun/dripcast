// 처음 로그인한 사람의 온보딩: 옷 2벌(상의·하의) → 첫 추천 → 아침 알림
// 상의·하의가 이미 있거나, 한 번 끝내거나 건너뛰면 다시 안 뜸 (계정별로 기기에 기록)
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "./supabase";

const key = (userId: string) => `onboarded:${userId}`;

export async function needsOnboarding(userId: string): Promise<boolean> {
  const seen = await AsyncStorage.getItem(key(userId)).catch(() => null);
  if (seen) return false;
  const count = (category: string) =>
    supabase.from("items").select("id", { count: "exact", head: true }).eq("category", category);
  const [tops, bottoms] = await Promise.all([count("top"), count("bottom")]);
  if (tops.error || bottoms.error) return false; // 확인 못 하면 막지 않음
  if (tops.count && bottoms.count) {
    await markOnboarded(userId); // 이미 옷이 있는 사람은 다음부터 조회도 안 함
    return false;
  }
  return true;
}

export const markOnboarded = (userId: string) => AsyncStorage.setItem(key(userId), "1").catch(() => {});
