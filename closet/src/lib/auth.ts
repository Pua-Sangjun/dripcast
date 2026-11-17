// 소셜 로그인 (로그인 필수)
// 카카오·Google: 네이티브 로그인(카카오톡 앱 / iOS Google 창) → ID 토큰, 네이티브를 못 쓰면 웹 로그인
// Apple: iOS 기본 Apple 로그인 창 → ID 토큰 (다른 소셜 로그인이 있으면 앱스토어 심사상 필수)
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import * as AppleAuthentication from "expo-apple-authentication";
import { supabase } from "./supabase";
import { AppError } from "./errors";
import { nativeIdToken } from "./nativeLogin";

export type Provider = "kakao" | "google" | "apple";

// Apple 로그인은 유료 Apple Developer 계정이 있어야 동작 (유료 팀으로 서명하면서 켬)
export const APPLE_LOGIN_ENABLED = true;

// Supabase 대시보드 Auth → URL Configuration의 Redirect URLs에 closet://** 등록 필요
const redirectTo = Linking.createURL("auth-callback");

export type SignInResult = "signed_in" | "cancelled";

const failed = (detail?: string) => {
  if (__DEV__ && detail) console.warn("[auth] 로그인 실패:", detail);
  // 개발 중에는 실제 원인을 보여줌 (토큰 값은 남기지 않음)
  return new AppError("unknown", __DEV__ && detail ? `로그인 실패 — ${detail}` : "로그인하지 못했어요. 다시 시도해주세요");
};

/** 웹 로그인 창에서 돌아온 주소의 #access_token=… 또는 ?error=… 읽기 */
function parseCallback(url: string) {
  const params = new URLSearchParams();
  for (const part of url.split(/[?#]/).slice(1)) {
    new URLSearchParams(part).forEach((v, k) => params.set(k, v));
  }
  return params;
}

/** 웹 로그인 (네이티브를 못 쓸 때) — 임시 세션이라 iOS "…을(를) 사용하여 로그인" 확인창 없음 */
async function webSignIn(provider: "kakao" | "google"): Promise<SignInResult> {
  const { data, error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo, skipBrowserRedirect: true } });
  if (error || !data?.url) throw new AppError("unknown", "로그인 창을 열지 못했어요");

  const res = await WebBrowser.openAuthSessionAsync(data.url, redirectTo, { preferEphemeralSession: true });
  if (res.type !== "success") return "cancelled";

  const p = parseCallback(res.url);
  const access_token = p.get("access_token");
  const refresh_token = p.get("refresh_token");
  if (!access_token || !refresh_token) {
    throw failed([p.get("error_code") ?? p.get("error"), p.get("error_description")].filter(Boolean).join(": ") || "토큰 없음");
  }
  const { error: e2 } = await supabase.auth.setSession({ access_token, refresh_token });
  if (e2) throw failed(e2.message);
  return "signed_in";
}

async function idTokenSignIn(provider: "kakao" | "google" | "apple", token: string): Promise<SignInResult> {
  const { error } = await supabase.auth.signInWithIdToken({ provider, token });
  if (error) throw failed(`${error.code ?? ""} ${error.message}`);
  return "signed_in";
}

export async function signInWith(provider: Provider): Promise<SignInResult> {
  if (provider === "apple") return signInWithApple();

  // 1) 네이티브 로그인 (카카오톡 앱 / iOS Google 창)
  const native = await nativeIdToken(provider);
  if (native === "cancelled") return "cancelled";
  if (native) return idTokenSignIn(provider, native.token);

  // 2) 네이티브를 못 쓰면(빌드에 없음·키 미설정) 웹 로그인
  return webSignIn(provider);
}

async function signInWithApple(): Promise<SignInResult> {
  if (!APPLE_LOGIN_ENABLED || !(await AppleAuthentication.isAvailableAsync())) {
    throw new AppError("unknown", "Apple 로그인은 준비 중이에요");
  }
  try {
    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
    });
    if (!credential.identityToken) throw failed("identityToken 없음");
    const result = await idTokenSignIn("apple", credential.identityToken);
    // Apple은 이름을 ID 토큰에 넣지 않고 처음 로그인할 때 한 번만 따로 줌 → 계정 정보에 저장해 둬야 마이페이지에 이름이 보임
    const { familyName, givenName } = credential.fullName ?? {};
    const name = /[가-힣]/.test(`${familyName ?? ""}${givenName ?? ""}`)
      ? `${familyName ?? ""}${givenName ?? ""}` // 한국 이름은 성+이름 붙여서
      : [givenName, familyName].filter(Boolean).join(" ");
    if (name) await supabase.auth.updateUser({ data: { full_name: name } }).catch(() => {});
    return result;
  } catch (e: any) {
    if (e?.code === "ERR_REQUEST_CANCELED") return "cancelled";
    throw e instanceof AppError ? e : failed(String(e));
  }
}

/**
 * 탈퇴 전에 Apple 연결 끊기용 일회용 코드 받기 (Apple 로그인 사용자만, 심사 필수).
 * 저장해 둔 토큰이 없어서 탈퇴할 때 Apple 창으로 한 번 더 확인받고, 서버가 이 코드로 토큰을 받아 바로 철회함
 * null = 사용자가 취소
 */
export async function appleRevokeCode(): Promise<string | null> {
  try {
    const credential = await AppleAuthentication.signInAsync({ requestedScopes: [] });
    if (!credential.authorizationCode) throw failed("authorizationCode 없음");
    return credential.authorizationCode;
  } catch (e: any) {
    if (e?.code === "ERR_REQUEST_CANCELED") return null;
    throw e instanceof AppError ? e : failed(String(e));
  }
}

/** 로그아웃 → 로그인 화면으로 */
export async function signOut() {
  await supabase.auth.signOut();
}
