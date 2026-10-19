import { supabase } from "./supabase";
import { AppError } from "./errors";

export type ClosetItem = {
  id: string;
  category: "top" | "bottom" | "outer" | "shoes" | "accessory";
  color: string;
  warmth: number;
  formality: number;
  display: "product" | "original";
  original_path: string;
  product_path: string | null;
  tags: { name_ko?: string };
  imageUrl: string | null;
};

// 서버(register-garment) 일일 한도 기본값과 맞춤
export const DAILY_REGISTER_LIMIT = 20;

const shownPath = (i: Pick<ClosetItem, "display" | "original_path" | "product_path">) =>
  i.display === "product" && i.product_path ? i.product_path : i.original_path;

/** 내 옷 전체 (최신순) + 화면에 보여줄 이미지 서명 URL */
export async function fetchCloset(): Promise<ClosetItem[]> {
  const { data, error } = await supabase
    .from("items")
    .select("id, category, color, warmth, formality, display, original_path, product_path, tags")
    .order("created_at", { ascending: false });
  if (error) throw new AppError("network", "옷장을 불러오지 못했어요");
  const items = (data ?? []) as Omit<ClosetItem, "imageUrl">[];
  if (!items.length) return [];

  const { data: signed } = await supabase.storage
    .from("garments")
    .createSignedUrls(items.map(shownPath), 60 * 60);
  return items.map((i, n) => ({ ...i, imageUrl: signed?.[n]?.signedUrl ?? null }));
}

/** 오늘(기기 시간 0시 이후) 더 등록할 수 있는 수 */
export async function remainingToday(): Promise<number> {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const { count } = await supabase
    .from("items")
    .select("id", { count: "exact", head: true })
    .gte("created_at", midnight.toISOString());
  return Math.max(0, DAILY_REGISTER_LIMIT - (count ?? 0));
}

/** 옷 삭제 (사진 파일도 같이) */
export async function deleteItem(item: ClosetItem) {
  const { error } = await supabase.from("items").delete().eq("id", item.id);
  if (error) throw new AppError("unknown", "삭제하지 못했어요. 다시 시도해주세요");
  const paths = [item.original_path, item.product_path].filter(Boolean) as string[];
  await supabase.storage.from("garments").remove(paths); // 실패해도 옷장에서는 이미 빠짐
}

/** 원본 ↔ 정리된 사진 전환 후 새 이미지 URL */
export async function switchDisplay(item: ClosetItem, display: "product" | "original"): Promise<ClosetItem> {
  const { error } = await supabase.from("items").update({ display }).eq("id", item.id);
  if (error) throw new AppError("unknown", "저장하지 못했어요. 다시 시도해주세요");
  const next = { ...item, display };
  const { data } = await supabase.storage.from("garments").createSignedUrl(shownPath(next), 60 * 60);
  return { ...next, imageUrl: data?.signedUrl ?? item.imageUrl };
}
