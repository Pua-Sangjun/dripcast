import { File, Paths } from "expo-file-system";
import { supabase } from "./supabase";
import { AppError } from "./errors";
import { thumbOf, uploadCutout, uploadCutoutThumb, uploadOriginalThumb } from "./registerGarment";

export type ClosetItem = {
  id: string;
  category: "top" | "bottom" | "outer" | "shoes" | "accessory";
  color: string;
  warmth: number;
  formality: number;
  display: "product" | "original";
  original_path: string;
  product_path: string | null;
  cutout_path: string | null;
  has_thumbs: boolean;
  tags: { name_ko?: string; brand?: string | null; type?: string; hex?: string; cutout_check?: unknown };
  /** 목록용(썸네일) 이미지 — 서명 URL은 매번 바뀌므로 캐시는 imageKey(저장 경로)로 */
  imageUrl: string | null;
  imageKey: string;
};

// 서버(register-garment) 일일 한도 기본값과 맞춤
export const DAILY_REGISTER_LIMIT = 50;

type PathFields = Pick<ClosetItem, "display" | "original_path" | "product_path" | "cutout_path" | "has_thumbs">;

export const shownPath = (i: Pick<ClosetItem, "display" | "original_path" | "product_path" | "cutout_path">) =>
  i.display === "product" ? i.cutout_path ?? i.product_path ?? i.original_path : i.original_path;

const listPath = (i: PathFields) => {
  const p = shownPath(i);
  return i.has_thumbs && p !== i.product_path ? thumbOf(p) : p;
};

const COLUMNS = "id, category, color, warmth, formality, display, original_path, product_path, cutout_path, has_thumbs, tags";

async function sign(paths: string[]) {
  const { data } = await supabase.storage.from("garments").createSignedUrls(paths, 60 * 60);
  return paths.map((_, n) => data?.[n]?.signedUrl ?? null);
}

export async function fetchCloset(): Promise<ClosetItem[]> {
  const { data, error } = await supabase.from("items").select(COLUMNS).order("created_at", { ascending: false });
  if (error) throw new AppError("network", "옷장을 불러오지 못했어요");
  return withListImages((data ?? []) as Omit<ClosetItem, "imageUrl" | "imageKey">[]);
}

export async function fetchItems(ids: string[]): Promise<ClosetItem[]> {
  if (!ids.length) return [];
  const { data } = await supabase.from("items").select(COLUMNS).in("id", ids);
  const rows = (data ?? []) as Omit<ClosetItem, "imageUrl" | "imageKey">[];
  rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  return withListImages(rows);
}

async function withListImages(rows: Omit<ClosetItem, "imageUrl" | "imageKey">[]): Promise<ClosetItem[]> {
  if (!rows.length) return [];
  const keys = rows.map(listPath);
  const urls = await sign(keys);
  return rows.map((r, n) => ({ ...r, imageUrl: urls[n], imageKey: keys[n] }));
}

export async function fullImage(item: ClosetItem) {
  const key = shownPath(item);
  const [uri] = await sign([key]);
  return uri ? { uri, cacheKey: key } : null;
}

export async function remainingToday(): Promise<number> {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const { count } = await supabase
    .from("items")
    .select("id", { count: "exact", head: true })
    .gte("created_at", midnight.toISOString());
  return Math.max(0, DAILY_REGISTER_LIMIT - (count ?? 0));
}

export async function deleteItem(item: ClosetItem) {
  const { error } = await supabase.from("items").delete().eq("id", item.id);
  if (error) throw new AppError("unknown", "삭제하지 못했어요. 다시 시도해주세요");
  const files = [item.original_path, item.product_path, item.cutout_path].filter(Boolean) as string[];
  const thumbs = item.has_thumbs
    ? ([item.original_path, item.cutout_path].filter(Boolean) as string[]).map(thumbOf)
    : [];
  await supabase.storage.from("garments").remove([...files, ...thumbs]);
}

export type ItemEdit = Pick<ClosetItem, "category" | "warmth" | "formality"> & { name: string; brand?: string | null; fabric?: string };

export async function updateItem(item: ClosetItem, edit: ItemEdit): Promise<ClosetItem> {
  const name = edit.name.trim();
  const tags = {
    ...item.tags,
    name_ko: name || item.tags.name_ko,
    ...(edit.brand !== undefined && { brand: edit.brand }),
    ...(edit.fabric && { fabric: edit.fabric }),
  };
  const patch = { category: edit.category, warmth: edit.warmth, formality: edit.formality, tags };
  const { error } = await supabase.from("items").update(patch).eq("id", item.id);
  if (error) throw new AppError("unknown", "저장하지 못했어요. 다시 시도해주세요");
  // 링크로 소재를 알게 됐으면 그 옷 두께를 다시 판단 (사진만으론 린넨·면을 못 가림). 실패해도 저장은 됨
  if (edit.fabric) {
    const { data } = await supabase.functions.invoke<{ changed: { id: string; to: number; colorTo: string; hex: string | null }[] }>("register-garment", { body: { rewarm: true, itemId: item.id } });
    const c = data?.changed.find((x) => x.id === item.id);
    if (c) return { ...item, ...patch, warmth: c.to, color: c.colorTo, tags: { ...tags, ...(c.hex && { hex: c.hex }) } };
  }
  return { ...item, ...patch };
}

async function withListImage(item: ClosetItem): Promise<ClosetItem> {
  const key = listPath(item);
  const [url] = await sign([key]);
  return { ...item, imageKey: key, imageUrl: url ?? item.imageUrl };
}

async function download(path: string, name: string) {
  const [url] = await sign([path]);
  if (!url) return null;
  return File.downloadFileAsync(url, new File(Paths.cache, name), { idempotent: true });
}

let backfilling = false;
export async function backfillCutouts(items: ClosetItem[], onUpdated: (item: ClosetItem) => void) {
  if (backfilling) return;
  backfilling = true;
  try {
    await backfill(items, onUpdated);
  } finally {
    backfilling = false;
  }
}

let cutoutUnsupported = false;

async function backfill(items: ClosetItem[], onUpdated: (item: ClosetItem) => void) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return;
  // 컷 다시 만들기는 컷도 AI 상품컷도 없는 옷만. 검증에서 상품컷으로 바뀐 옷은 컷 기록이 비어 있어서,
  // 이 조건이 없으면 새로고침할 때마다 기기 배경 제거 → 업로드 → 서버 검증이 끝없이 반복됨 (실기기 CPU 측정으로 발견)
  const needsCutout = (i: ClosetItem) => !i.cutout_path && !i.product_path && !cutoutUnsupported;
  // AI 상품컷은 회색 배경이 붙어 나와서, 다른 옷처럼 투명하게 한 번 더 오림 (컷이 생기면 다시 안 함)
  // shortcut: 오리기에 실패한 옷은 앱을 다시 켤 때마다 한 번씩 다시 시도함, 자주 실패하면 tags에 실패 표시를 남길 것
  const needsProductCut = (i: ClosetItem) => !!i.product_path && !i.cutout_path && !cutoutUnsupported;
  const todo = items.filter((i) => !i.has_thumbs || needsCutout(i) || needsProductCut(i));

  for (const item of todo) {
    try {
      const original = await download(item.original_path, `${item.id}.jpg`);
      if (!original) continue;
      const patch: Partial<ClosetItem> = {};
      let recheck: { path: string; altPath: string | null } | null = null;

      if (needsCutout(item)) {
        recheck = await uploadCutout(session.user.id, item.id, original.uri);
        if (recheck) Object.assign(patch, { cutout_path: recheck.path, display: "product" as const });
        else cutoutUnsupported = true;
      }
      if (needsProductCut(item)) {
        const shot = await download(item.product_path!, `${item.id}.product.png`);
        const cut = shot && (await uploadCutout(session.user.id, item.id, shot.uri));
        if (cut) {
          patch.cutout_path = cut.altPath ?? cut.path;
          if (cut.altPath) supabase.storage.from("garments").remove([cut.path, thumbOf(cut.path)]).catch(() => {});
        } else if (shot) cutoutUnsupported = true;
      }
      if (!item.has_thumbs) {
        const oldCutout = !patch.cutout_path ? item.cutout_path : null;
        const cutThumbOk = oldCutout
          ? await download(oldCutout, `${item.id}.cutout.png`).then((f) => (f ? uploadCutoutThumb(oldCutout, f.uri) : false))
          : true;
        if ((await uploadOriginalThumb(item.original_path, original.uri)) && cutThumbOk) patch.has_thumbs = true;
      }
      if (!Object.keys(patch).length) continue;

      const { error } = await supabase.from("items").update(patch).eq("id", item.id);
      if (!error) onUpdated(await withListImage({ ...item, ...patch }));
      if (!error && recheck) {
        supabase.functions.invoke("register-garment", {
          body: { recheck: true, itemId: item.id, cutoutPath: recheck.path, cutoutAltPath: recheck.altPath },
        }).catch(() => {});
      }
    } catch {
    }
  }
}
