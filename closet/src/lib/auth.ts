// 소셜 로그인 (로그인 필수)
// 카카오·Google: 네이티브 로그인(카카오톡 앱 / iOS Google 창) → ID 토큰, 네이티브를 못 쓰면 웹 로그인
// Apple: 준비 중 (켜는 방법은 signInWithApple 주석)
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { supabase } from "./supabase";
import { AppError } from "./errors";
import { nativeIdToken } from "./nativeLogin";

export type Provider = "kakao" | "google" | "apple";

// Apple 로그인은 유료 Apple Developer 계정이 있어야 동작
export const APPLE_LOGIN_ENABLED = false;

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

// expo-apple-authentication은 설치만 돼 있어도 Expo가 Apple 로그인 권한을 넣어서 무료 팀 실기기 빌드가 막힘 → 유료 계정 전까지 뺌
// 켜는 법: npx expo install expo-apple-authentication → 이 함수를 git 3932549 버전으로 복구 → APPLE_LOGIN_ENABLED = true
async function signInWithApple(): Promise<SignInResult> {
  throw new AppError("unknown", "Apple 로그인은 준비 중이에요");
}

/** 로그아웃 → 로그인 화면으로 */
export async function signOut() {
  await supabase.auth.signOut();
}
