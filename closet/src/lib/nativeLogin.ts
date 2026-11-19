
const KAKAO_NATIVE_APP_KEY = process.env.EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY;
const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const GOOGLE_IOS_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;

export type NativeResult = { token: string } | "cancelled" | null;

const isCancel = (e: unknown) => /cancel/i.test(String((e as { code?: string })?.code ?? "") + String(e));

let kakaoReady = false;
function kakao() {
  if (!KAKAO_NATIVE_APP_KEY) return null;
  try {
    // 모듈 없는 빌드에서 앱이 죽지 않게 필요할 때만 불러옴
    /* eslint-disable @typescript-eslint/no-require-imports */
    const core = require("@react-native-kakao/core");
    const user = require("@react-native-kakao/user");
    /* eslint-enable @typescript-eslint/no-require-imports */
    if (!kakaoReady) {
      core.initializeKakaoSDK(KAKAO_NATIVE_APP_KEY);
      kakaoReady = true;
    }
    return user as { login: (o?: object) => Promise<{ idToken?: string }> };
  } catch {
    return null;
  }
}

let googleReady = false;
function google() {
  if (!GOOGLE_WEB_CLIENT_ID || !GOOGLE_IOS_CLIENT_ID) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- 모듈 없는 빌드에서 앱이 죽지 않게
    const { GoogleSignin } = require("@react-native-google-signin/google-signin");
    if (!googleReady) {
      // webClientId로 발급된 ID 토큰을 Supabase가 검증 (Supabase Google의 Client IDs에 웹·iOS 둘 다 등록)
      GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID, iosClientId: GOOGLE_IOS_CLIENT_ID });
      googleReady = true;
    }
    return GoogleSignin as {
      signIn: () => Promise<{ type: "success" | "cancelled" | string; data: { idToken: string | null } | null }>;
    };
  } catch {
    return null;
  }
}

async function kakaoIdToken(): Promise<NativeResult> {
  const sdk = kakao();
  if (!sdk) return null;
  try {
    const res = await sdk.login();
    // 카카오 콘솔에서 OpenID Connect를 켜야 idToken이 옴
    return res.idToken ? { token: res.idToken } : null;
  } catch (e) {
    if (isCancel(e)) return "cancelled";
    throw e;
  }
}

async function googleIdToken(): Promise<NativeResult> {
  const sdk = google();
  if (!sdk) return null;
  try {
    const res = await sdk.signIn();
    if (res.type === "cancelled") return "cancelled";
    return res.data?.idToken ? { token: res.data.idToken } : null;
  } catch (e) {
    if (isCancel(e)) return "cancelled";
    throw e;
  }
}

export function nativeIdToken(provider: "kakao" | "google"): Promise<NativeResult> {
  return provider === "kakao" ? kakaoIdToken() : googleIdToken();
}
