import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "./supabase";
import { AppError, toAppError } from "./errors";
import type { Provider } from "./auth";
import { fetchItems, type ClosetItem } from "./closet";

export type Account = {
  provider: Provider | null;
  nickname: string | null;
  avatarUrl: string | null;
};

// shortcut: 계정 id를 코드에 박아 둠, 관리자가 늘거나 서버 권한이 필요해지면 profiles에 역할 칸을 둘 것
const ADMIN_IDS = ["9673ab74-d66a-4b77-bfe4-c166d6ca75e9"];

export function useIsAdmin() {
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setAdmin(ADMIN_IDS.includes(data.session?.user.id ?? "")));
  }, []);
  return admin;
}

export type Stats = {
  items: number;
  topWorn: (ClosetItem & { times: number })[];
  unworn: { count: number; items: ClosetItem[] };
};

export async function loadAccount(): Promise<Account> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new AppError("auth", "로그인이 풀렸어요. 앱을 다시 열어주세요");

  // 소셜 계정 정보는 identity_data에 들어 있음 (익명에서 연결한 경우 user_metadata에는 없음)
  const identity = user.identities?.find((i) => ["kakao", "google", "apple"].includes(i.provider));
  const d = (identity?.identity_data ?? {}) as Record<string, string | undefined>;
  const { data: profile } = await supabase.from("profiles").select("nickname").maybeSingle();

  return {
    provider: (identity?.provider as Provider | undefined) ?? null,
    // Apple은 identity_data에 이름이 없어서, 처음 로그인할 때 받아 user_metadata에 넣어 둔 이름까지 봄
    nickname: profile?.nickname ?? d.name ?? d.full_name ?? d.preferred_username ?? user.user_metadata?.full_name ?? null,
    // 카카오는 프로필 사진을 http로 줘서 iOS가 막음(빈 동그라미) → 같은 주소의 https로
    avatarUrl: (d.avatar_url ?? d.picture)?.replace(/^http:\/\//, "https://") ?? null,
  };
}

export async function updateNickname(nickname: string) {
  const value = nickname.trim();
  if (value.length < 1 || value.length > 20) throw new AppError("unknown", "닉네임은 1~20자로 적어주세요");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new AppError("auth", "로그인이 풀렸어요. 앱을 다시 열어주세요");
  const { error } = await supabase.from("profiles").update({ nickname: value }).eq("user_id", user.id);
  if (error) throw new AppError("unknown", "저장하지 못했어요. 다시 시도해주세요");
}

export async function loadStats(): Promise<Stats> {
  const first = new Date();
  first.setDate(1);
  const [items, logs] = await Promise.all([
    supabase.from("items").select("id").order("created_at", { ascending: false }),
    supabase.from("wear_logs").select("item_id").gte("worn_on", first.toLocaleDateString("sv-SE")),
  ]);
  const rows = logs.data ?? [];
  const times = new Map<string, number>();
  for (const l of rows) times.set(l.item_id, (times.get(l.item_id) ?? 0) + 1);
  const topIds = [...times].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id]) => id);
  const unwornIds = (items.data ?? []).map((i) => i.id).filter((id) => !times.has(id));
  const [top, unworn] = await Promise.all([
    fetchItems(topIds).catch(() => []),
    fetchItems(unwornIds.slice(0, 4)).catch(() => []),
  ]);
  return {
    items: items.data?.length ?? 0,
    unworn: { count: unwornIds.length, items: unworn },
    topWorn: top.map((i) => ({ ...i, times: times.get(i.id) ?? 0 })),
  };
}

export async function deleteAccount(appleCode?: string) {
  const { error } = await supabase.functions.invoke("delete-account", { body: { appleCode } });
  if (error) throw await toAppError(error);
  await AsyncStorage.clear().catch(() => {});
  await supabase.auth.signOut({ scope: "local" }).catch(() => {});
}
