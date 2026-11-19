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

// 옷장 목록용 썸네일 (옷장 칸 92pt × 3배 ≒ 280px)
const THUMB_WIDTH = 320;

/** 썸네일 경로 규칙: 확장자 앞에 .thumb — originals/u/x.jpg → originals/u/x.thumb.jpg */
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

/** 원본 썸네일 업로드 */
export function uploadOriginalThumb(originalPath: string, localUri: string) {
  return upload(thumbOf(originalPath), localUri, SaveFormat.JPEG, THUMB_WIDTH);
}

/** 배경 지운 컷의 썸네일만 업로드 (컷은 이미 있을 때) */
export function uploadCutoutThumb(cutoutPath: string, localUri: string) {
  return upload(thumbOf(cutoutPath), localUri, SaveFormat.PNG, THUMB_WIDTH);
}

/**
 * 기기에서 배경을 지운 PNG 후보(+썸네일)를 올리고 경로 반환. path = 바로 보여줄 컷, altPath = 그림자까지 지운 후보
 * 지원하지 않는 기기거나 실패하면 null — 원본으로 진행
 */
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

/** 사진 URI → 리사이즈 → (원본 + 배경 지운 컷 + 썸네일) 업로드 → Edge Function(태깅+상품컷) */
export async function registerGarment(photoUri: string, title?: string, fabric?: string): Promise<RegisterResult> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new AppError("auth", "로그인이 풀렸어요. 앱을 다시 열어주세요");

  // 1) 1024px로 줄여서 업로드 비용·생성 시간 절약
  const resized = await ImageManipulator.manipulateAsync(photoUri, [{ resize: { width: 1024 } }], {
    compress: 0.85,
    format: SaveFormat.JPEG,
  });

  // 2) 원본·원본 썸네일 업로드와 배경 제거(기기 안, 1초 내외)를 동시에
  const itemId = Crypto.randomUUID();
  const originalPath = `originals/${user.id}/${itemId}.jpg`;
  const [originalOk, thumbOk, cutout] = await Promise.all([
    upload(originalPath, resized.uri, SaveFormat.JPEG),
    uploadOriginalThumb(originalPath, resized.uri),
    uploadCutout(user.id, itemId, resized.uri),
  ]);
  if (!originalOk) throw new AppError("network", "사진을 올리지 못했어요. 인터넷 연결을 확인해주세요");

  // 3) 태깅 후 바로 옷장에 걸림. 컷 검증(그림자·옷걸이 등)과 다시 처리는 서버가 뒤에서 하고 사진을 바꿔둠
  const { data, error } = await supabase.functions.invoke<RegisterResult>("register-garment", {
    body: { itemId, originalPath, cutoutPath: cutout?.path ?? null, cutoutAltPath: cutout?.altPath ?? null, title, fabric },
  });
  if (error) throw await toAppError(error);
  if (!data) throw new AppError("unknown", "옷을 등록하지 못했어요. 다시 시도해주세요");

  // 4) 썸네일 준비 완료 표시 (실패해도 옷장에서는 원본 크기로 보임)
  if (thumbOk) await supabase.from("items").update({ has_thumbs: true }).eq("id", itemId);
  return data;
}

// 앱으로 넘기는 공유용 중간 주소들 (진짜 상품 페이지가 아님)
const BRIDGE = /(^|\.)(onelink\.me|airbridge\.io|app\.link|page\.link|adj\.st|abr\.ge)$/i;
const DESKTOP_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

/** 상품 페이지의 대표 사진 주소와 제목. 쇼핑몰 대부분이 링크 공유용으로 og:image·og:title을 넣어 둠 (막아 둔 곳은 null) */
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

/** 상품 링크 → 대표 사진(기기에 받아 둔 경로)과 페이지 제목 */
export async function fetchProductPage(url: string): Promise<{ uri: string; title: string | undefined; fabric?: string }> {
  const fail = new AppError("unknown", "상품 페이지에서 사진을 가져오지 못했어요. 앨범에서 골라주세요");
  const page = await productPage(url);
  if (!page?.image) throw fail;
  const file = await File.downloadFileAsync(page.image, new File(Paths.cache, `link-${Date.now()}.jpg`)).catch(() => null);
  if (!file) throw fail;
  return { uri: file.uri, title: page.title, fabric: page.fabric };
}

export const NAME_MAX = 40; // 옷 이름 길이 (상품명이 30자를 넘는 경우가 있어서)

/**
 * 페이지 제목에서 상품명만: 앞의 [상품코드], 뒤의 [색상] 같은 옵션 표기, " - 사이즈 & 후기 | 무신사" 같은 뒷부분을 뗌
 * 예) "[ JP94301E ] Age of Longing 301EXX Denim : Semi Basement" → "Age of Longing 301EXX Denim"
 *     "드로우핏(DRAW FIT) [젠플록스X드로우핏] 린넨 데님 롤업 셔츠 [블루] - 사이즈 & 후기 | 무신사" → "드로우핏(DRAW FIT) [젠플록스X드로우핏] 린넨 데님 롤업 셔츠"
 */
/** 상품 페이지 제목 → 상품명·브랜드. 쇼핑몰마다 형식이 달라 규칙으로 추측하지 않고 서버 AI(새 등록 태깅과 같은 기준)로 */
export async function splitProductTitle(title: string): Promise<{ name: string; brand: string | null }> {
  const { data, error } = await supabase.functions.invoke<{ name: string; brand: string | null }>("register-garment", { body: { splitTitle: title } });
  if (error || !data?.name) return { name: productName(title), brand: null }; // 실패하면 쇼핑몰 이름·코드만 뗀 제목
  return { name: data.name.slice(0, NAME_MAX), brand: data.brand };
}

export const productName = (title: string) =>
  title
    .replace(/^\s*\[[^\]]*\]\s*/, "")
    .split(/\s+[|:]\s+|\s+-\s+/)[0]
    .replace(/(\s*\[[^\]]*\])+\s*$/, "") // 끝의 [블루] 같은 옵션
    .trim()
    .slice(0, NAME_MAX)
    .replace(/\s*[[(][^\])]*$/, "") // 자르다 반쯤 남은 "[블" 같은 괄호
    .trim();
