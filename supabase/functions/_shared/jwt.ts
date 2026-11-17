// Apple(.p8 키)용 ES256 JWT 서명: Apple 로그인 client_secret, APNs 푸시 인증 토큰에 씀
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** header·payload를 .p8 개인키(PEM)로 서명한 JWT */
export async function signES256(header: Record<string, unknown>, payload: Record<string, unknown>, pem: string) {
  // 시크릿에 줄바꿈이 \n 글자로 들어가는 경우도 있어서 머리·꼬리 줄과 공백을 모두 떼고 본문만
  const body = pem.replace(/\\n/g, "\n").replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const enc = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = `${enc({ alg: "ES256", ...header })}.${enc(payload)}`;
  // WebCrypto ECDSA 서명은 r||s 64바이트(JWT가 요구하는 형식 그대로)
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(unsigned)));
  return `${unsigned}.${b64url(sig)}`;
}
