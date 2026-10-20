// 소셜 로그인 (카카오·Google: 네이티브 로그인 → 없으면 Supabase 웹 로그인 창 / Apple: iOS 기본 창)
// 익명으로 쓰던 계정에 소셜 계정을 "연결"해서 옷장·기록을 그대로 유지한다.
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import * as AppleAuthentication from "expo-apple-authentication";
import { supabase } from "./supabase";
import { AppError } from "./errors";
import { nativeIdToken } from "./nativeLogin";

export type Provider = "kakao" | "google" | "apple";

// Apple 로그인은 유료 Apple Developer 계정 + app.json의 expo-apple-authentication 플러그인이 있어야 동작
export const APPLE_LOGIN_ENABLED = false;

// Supabase 대시보드 Auth → URL Configuration의 Redirect URLs에 closet://** 등록 필요
const redirectTo = Linking.createURL("auth-callback");

export type SignInResult =
  | { status: "linked" }            // 익명 계정에 연결됨 (데이터 유지)
  | { status: "signed_in" }         // 기존 계정으로 로그인됨
  | { status: "already_exists" }    // 이 소셜 계정은 이미 다른 계정에 연결돼 있음 → 사용자 확인 필요
  | { status: "cancelled" };

/** 로그인 창에서 돌아온 주소의 #access_token=… 또는 ?error_code=… 읽기 */
function parseCallback(url: string) {
  const params = new URLSearchParams();
  const [, query = ""] = url.split("?");
  const [q, hash = ""] = query.split("#");
  for (const part of [q, hash, url.split("#")[1] ?? ""]) {
    new URLSearchParams(part).forEach((v, k) => params.set(k, v));
  }
  return params;
}

async function openAndFinish(authUrl: string): Promise<"ok" | "already_exists" | "cancelled"> {
  // 임시 세션: iOS의 "…을(를) 사용하여 로그인" 확인창 없이 열림 (Safari 로그인 상태는 공유 안 함)
  const res = await WebBrowser.openAuthSessionAsync(authUrl, redirectTo, { preferEphemeralSession: true });
  if (res.type !== "success") return "cancelled";

  const p = parseCallback(res.url);
  const code = p.get("error_code");
  if (code === "identity_already_exists") return "already_exists";

  const access_token = p.get("access_token");
  const refresh_token = p.get("refresh_token");
  if (code || p.get("error") || !access_token || !refresh_token) {
    // 개발 중에는 실제 원인을 보여줌 (토큰 값은 남기지 않음)
    const detail = [code ?? p.get("error"), p.get("error_description")].filter(Boolean).join(": ")
      || `토큰 없음 (${[...p.keys()].join(", ") || res.url.split(/[?#]/)[0]})`;
    if (__DEV__) console.warn("[auth] callback 실패:", detail);
    throw new AppError("unknown", __DEV__ ? `로그인 실패 — ${detail}` : "로그인하지 못했어요. 다시 시도해주세요");
  }
  const { error } = await supabase.auth.setSession({ access_token, refresh_token });
  if (error) throw new AppError("unknown", "로그인하지 못했어요. 다시 시도해주세요");
  return "ok";
}

/** 지금 계정이 익명(아직 로그인 안 함)인지 */
export async function isAnonymous() {
  const { data: { session } } = await supabase.auth.getSession();
  return !session || session.user.is_anonymous === true;
}

/**
 * 소셜 로그인.
 * - 익명 사용자면 지금 계정에 연결 (옷장 유지)
 * - 이미 다른 계정에 연결된 소셜 계정이면 "already_exists" → 화면에서 확인 후 switchToExisting 호출
 */
export async function signInWith(provider: Provider): Promise<SignInResult> {
  if (provider === "apple") return signInWithApple();

  // 게스트로 쌓은 게 있으면 지금 계정에 연결(데이터 유지), 없으면 바로 로그인(로그인 창 한 번)
  const link = (await isAnonymous()) && (await hasGuestData());

  // 1) 네이티브 로그인 (카카오톡 앱 / iOS Google 창)
  const native = await nativeIdToken(provider);
  if (native === "cancelled") return { status: "cancelled" };
  if (native) return idTokenSignIn(provider, native.token, link);

  // 2) 네이티브를 못 쓰면(빌드에 없음·키 미설정) 웹 로그인
  const { data, error } = link
    ? await supabase.auth.linkIdentity({ provider, options: { redirectTo, skipBrowserRedirect: true } })
    : await supabase.auth.signInWithOAuth({ provider, options: { redirectTo, skipBrowserRedirect: true } });
  if (error || !data?.url) throw new AppError("unknown", "로그인 창을 열지 못했어요");

  const result = await openAndFinish(data.url);
  if (result === "cancelled") return { status: "cancelled" };
  if (result === "already_exists") return { status: "already_exists" };
  return { status: link ? "linked" : "signed_in" };
}

/** 게스트로 쌓은 데이터(옷·실루엣 설정)가 있는지 — 있을 때만 지금 계정에 연결해서 이어감 */
export async function hasGuestData() {
  const [items, profile] = await Promise.all([
    supabase.from("items").select("id", { count: "exact", head: true }),
    supabase.from("profiles").select("user_id", { count: "exact", head: true }),
  ]);
  return (items.count ?? 0) > 0 || (profile.count ?? 0) > 0;
}

// 네이티브로 받은 토큰이 이미 다른 계정에 연결돼 있을 때, 다시 로그인 창을 띄우지 않고 그 토큰으로 전환
let pendingToken: { provider: "kakao" | "google"; token: string } | null = null;

async function idTokenSignIn(provider: "kakao" | "google", token: string, link: boolean): Promise<SignInResult> {
  const { error } = link
    ? await supabase.auth.linkIdentity({ provider, token })
    : await supabase.auth.signInWithIdToken({ provider, token });
  if (error?.code === "identity_already_exists") {
    pendingToken = { provider, token };
    return { status: "already_exists" };
  }
  if (error) {
    if (__DEV__) console.warn("[auth] id token 로그인 실패:", error.code, error.message);
    throw new AppError("unknown", __DEV__ ? `로그인 실패 — ${error.code ?? ""} ${error.message}` : "로그인하지 못했어요. 다시 시도해주세요");
  }
  return { status: link ? "linked" : "signed_in" };
}

/** 이미 가입된 소셜 계정으로 전환 (지금 기기의 익명 옷장은 옮겨지지 않음) */
export async function switchToExisting(provider: Exclude<Provider, "apple">): Promise<SignInResult> {
  if (pendingToken?.provider === provider) {
    const { token } = pendingToken;
    pendingToken = null;
    const { error: e } = await supabase.auth.signInWithIdToken({ provider, token });
    if (e) throw new AppError("unknown", "로그인하지 못했어요. 다시 시도해주세요");
    return { status: "signed_in" };
  }
  const { data, error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo, skipBrowserRedirect: true } });
  if (error || !data?.url) throw new AppError("unknown", "로그인 창을 열지 못했어요");
  const result = await openAndFinish(data.url);
  return result === "ok" ? { status: "signed_in" } : { status: "cancelled" };
}

/** Apple: iOS 기본 로그인 창 → ID 토큰으로 연결/로그인 */
async function signInWithApple(): Promise<SignInResult> {
  if (!APPLE_LOGIN_ENABLED || !(await AppleAuthentication.isAvailableAsync())) {
    throw new AppError("unknown", "Apple 로그인은 준비 중이에요");
  }
  let credential: AppleAuthentication.AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL],
    });
  } catch (e: any) {
    if (e?.code === "ERR_REQUEST_CANCELED") return { status: "cancelled" };
    throw new AppError("unknown", "로그인하지 못했어요. 다시 시도해주세요");
  }
  if (!credential.identityToken) throw new AppError("unknown", "로그인하지 못했어요. 다시 시도해주세요");

  const anonymous = await isAnonymous();
  const token = { provider: "apple" as const, token: credential.identityToken };
  const { error } = anonymous ? await supabase.auth.linkIdentity(token) : await supabase.auth.signInWithIdToken(token);
  if (error?.code === "identity_already_exists") {
    // 이미 가입된 Apple 계정 → 그 계정으로 로그인 (같은 토큰 재사용)
    const { error: e2 } = await supabase.auth.signInWithIdToken(token);
    if (e2) throw new AppError("unknown", "로그인하지 못했어요. 다시 시도해주세요");
    return { status: "signed_in" };
  }
  if (error) throw new AppError("unknown", "로그인하지 못했어요. 다시 시도해주세요");
  return { status: anonymous ? "linked" : "signed_in" };
}

/** 로그아웃 → 새 익명 계정으로 시작 */
export async function signOut() {
  await supabase.auth.signOut();
  const { error } = await supabase.auth.signInAnonymously();
  if (error) throw new AppError("network", "인터넷 연결을 확인해주세요");
}

