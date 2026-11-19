import * as ImageManipulator from "expo-image-manipulator";
import * as Crypto from "expo-crypto";
import { decode } from "base64-arraybuffer";
import { File, Paths } from "expo-file-system";
import { supabase } from "./supabase";
import { AppError, toAppError } from "./errors";
import { recordCutoutMs } from "./metrics";
import { cutoutCandidates } from "../../modules/background-remover/src";

export type RegisterResult = {
  item: {
    id: string;
    category: string;
    type: string;
    color: string;
    warmth: number;
    formality: number;
    display: "product" | "original";
    tags: { name_ko: string; details: string[] } & Record<string, unknown>;
  };
  originalUrl: string | null;
  productUrl: string | null;
};

const THUMB_WIDTH = 320;

export const thumbOf = (path: string) => path.replace(/(\.[a-z]+)$/, ".thumb$1");

const { SaveFormat } = ImageManipulator;

async function upload(path: string, uri: string, format: ImageManipulator.SaveFormat, width?: number) {
  const img = await ImageManipulator.manipulateAsync(uri, width ? [{ resize: { width } }] : [], {
    compress: 0.85,
    format,
    base64: true,
  });
  const contentType = format === SaveFormat.PNG ? "image/png" : "image/jpeg";
  const { error } = await supabase.storage
    .from("garments")
    .upload(path, decode(img.base64!), { contentType, upsert: true });
  return !error;
}

export function uploadOriginalThumb(originalPath: string, localUri: string) {
  return upload(thumbOf(originalPath), localUri, SaveFormat.JPEG, THUMB_WIDTH);
}

export function uploadCutoutThumb(cutoutPath: string, localUri: string) {
  return upload(thumbOf(cutoutPath), localUri, SaveFormat.PNG, THUMB_WIDTH);
}

export async function uploadCutout(userId: string, itemId: string, sourceUri: string): Promise<{ path: string; altPath: string | null } | null> {
  const started = performance.now();
  const cut = await cutoutCandidates(sourceUri);
  if (!cut) return null;
  recordCutoutMs(Math.round(performance.now() - started));
  // 다시 만들 때마다 새 경로: 이미지 캐시 키가 저장 경로라 같은 경로면 기기에 예전 컷이 계속 보임
  const stamp = Date.now();
  const put = async (path: string, uri: string) =>
    (await Promise.all([upload(path, uri, SaveFormat.PNG), uploadCutoutThumb(path, uri)]))[0] ? path : null;
  const [path, altPath] = await Promise.all([
    put(`originals/${userId}/${itemId}.cutout.${stamp}.png`, cut.plain),
    cut.noShadow ? put(`originals/${userId}/${itemId}.cutout-ns.${stamp}.png`, cut.noShadow) : null,
  ]);
  return path ? { path, altPath } : null;
}

export async function registerGarment(photoUri: string, title?: string, fabric?: string): Promise<RegisterResult> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new AppError("auth", "로그인이 풀렸어요. 앱을 다시 열어주세요");

  const resized = await ImageManipulator.manipulateAsync(photoUri, [{ resize: { width: 1024 } }], {
    compress: 0.85,
    format: SaveFormat.JPEG,
  });

  const itemId = Crypto.randomUUID();
  const originalPath = `originals/${user.id}/${itemId}.jpg`;
  const [originalOk, thumbOk, cutout] = await Promise.all([
    upload(originalPath, resized.uri, SaveFormat.JPEG),
    uploadOriginalThumb(originalPath, resized.uri),
    uploadCutout(user.id, itemId, resized.uri),
  ]);
  if (!originalOk) throw new AppError("network", "사진을 올리지 못했어요. 인터넷 연결을 확인해주세요");

  const { data, error } = await supabase.functions.invoke<RegisterResult>("register-garment", {
    body: { itemId, originalPath, cutoutPath: cutout?.path ?? null, cutoutAltPath: cutout?.altPath ?? null, title, fabric },
  });
  if (error) throw await toAppError(error);
  if (!data) throw new AppError("unknown", "옷을 등록하지 못했어요. 다시 시도해주세요");

  if (thumbOk) await supabase.from("items").update({ has_thumbs: true }).eq("id", itemId);
  return data;
}

const BRIDGE = /(^|\.)(onelink\.me|airbridge\.io|app\.link|page\.link|adj\.st|abr\.ge)$/i;
const DESKTOP_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

/**
 * 상품 페이지 글에서 소재 혼용률 ("린넨 55% 면 45%"). 사진만으론 린넨·면을 못 가려서 두께 판단에 같이 넘김
 * shortcut: 페이지 아래 추천 상품의 소재가 섞일 수 있어 앞에서 나온 4개만, 정확도가 문제면 소재 표 위치를 쇼핑몰별로 찾을 것
 */
export function fabricOf(html: string): string | undefined {
  const text = html.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ");
  const re = /(린넨|리넨|마|면|코튼|폴리에스터|폴리에스테르|폴리|울|캐시미어|나일론|레이온|아크릴|스판덱스|폴리우레탄|모달|텐셀|linen|cotton|wool|polyester|nylon|cashmere|rayon|acrylic|spandex|elastane|viscose)\s*:?\s*(\d{1,3})\s*%/gi;
  const seen = new Set<string>();
  for (const m of text.matchAll(re)) {
    seen.add(`${m[1].toLowerCase()} ${m[2]}%`);
    if (seen.size >= 4) break;
  }
  return seen.size ? [...seen].join(", ") : undefined;
}

export async function productPage(url: string): Promise<{ image?: string; title?: string; fabric?: string } | null> {
  // 쇼핑몰 공유 링크(지그재그 등)는 iPhone이 열면 "앱으로 열기" 중간 페이지를 줘서 상품 사진이 없음 → PC 브라우저로 요청
  const res = await fetch(url, { headers: { "User-Agent": DESKTOP_UA } }).catch(() => null);
  if (!res?.ok) return null;
  let html = await res.text();
  // 쇼핑몰 앱 공유 링크(무신사 onelink 등)는 "앱으로 열기" 중간 페이지라 제목이 "온라인 패션 스토어 무신사" 같은 가게 이름뿐 →
  // 페이지 안에 적힌 실제 상품 주소를 찾아 한 번 더 읽고, 못 읽으면(무신사는 막아 둠) 가게 이름을 상품명으로 쓰지 않게 실패로
  if (BRIDGE.test(new URL(res.url || url).host)) {
    const real = html.replace(/\\u002F|\\\//g, "/").match(/https?:\/\/[^"'\s<>\\]*\/(?:products?|goods|item)s?\/[0-9A-Za-z-]+/i)?.[0];
    const page = real ? await fetch(real, { headers: { "User-Agent": DESKTOP_UA } }).catch(() => null) : null;
    if (!page?.ok) return null;
    html = await page.text();
    url = page.url || real!;
  }
  // <meta property="og:image" content="..."> (속성 순서는 쇼핑몰마다 달라서 태그를 찾고 content만 뽑음)
  const meta = (name: string) =>
    html.match(new RegExp(`<meta[^>]*og:${name}["'][^>]*>`, "i"))?.[0].match(/content=["']([^"']*)/i)?.[1]?.replace(/&amp;/g, "&");
  const image = meta("image");
  const title = (meta("title") ?? html.match(/<title[^>]*>([^<]*)/i)?.[1])?.trim();
  return { image: image && new URL(image, url).href, title: title || undefined, fabric: fabricOf(html) };
}

export async function fetchProductPage(url: string): Promise<{ uri: string; title: string | undefined; fabric?: string }> {
  const fail = new AppError("unknown", "상품 페이지에서 사진을 가져오지 못했어요. 앨범에서 골라주세요");
  const page = await productPage(url);
  if (!page?.image) throw fail;
  const file = await File.downloadFileAsync(page.image, new File(Paths.cache, `link-${Date.now()}.jpg`)).catch(() => null);
  if (!file) throw fail;
  return { uri: file.uri, title: page.title, fabric: page.fabric };
}

export const NAME_MAX = 40;

export async function splitProductTitle(title: string): Promise<{ name: string; brand: string | null }> {
  const { data, error } = await supabase.functions.invoke<{ name: string; brand: string | null }>("register-garment", { body: { splitTitle: title } });
  if (error || !data?.name) return { name: productName(title), brand: null };
  return { name: data.name.slice(0, NAME_MAX), brand: data.brand };
}

export const productName = (title: string) =>
  title
    .replace(/^\s*\[[^\]]*\]\s*/, "")
    .split(/\s+[|:]\s+|\s+-\s+/)[0]
    .replace(/(\s*\[[^\]]*\])+\s*$/, "")
    .trim()
    .slice(0, NAME_MAX)
    .replace(/\s*[[(][^\])]*$/, "")
    .trim();
