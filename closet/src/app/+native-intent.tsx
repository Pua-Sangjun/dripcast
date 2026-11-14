// 카카오톡 로그인에서 돌아올 때 오는 closet:///oauth?code=… 는 카카오 SDK가 처리하는 주소라 화면 이동하지 않음
// (그대로 두면 Expo Router가 /oauth 화면을 찾다가 "Unmatched Route")
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  if (/^([a-z0-9+.-]+:)?\/*oauth\b/i.test(path)) return initial ? "/" : null;
  return path;
}
