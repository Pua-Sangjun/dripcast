// 화면에는 항상 사람이 읽을 수 있는 한국어 메시지만 보여주기

export type AppErrorCode = "need_more_items" | "daily_limit" | "network" | "auth" | "unknown";

export class AppError extends Error {
  constructor(public code: AppErrorCode, message: string) {
    super(message);
  }
}

const FALLBACK: Record<AppErrorCode, string> = {
  need_more_items: "상의와 하의를 한 벌씩 등록하면 추천해드릴게요",
  daily_limit: "오늘 사용량을 다 썼어요. 내일 다시 시도해주세요",
  network: "인터넷 연결을 확인하고 다시 시도해주세요",
  auth: "로그인이 풀렸어요. 앱을 다시 열어주세요",
  unknown: "잠시 문제가 생겼어요. 다시 시도해주세요",
};

/** supabase.functions.invoke 에러 → AppError (서버가 준 한국어 message가 있으면 그대로 사용) */
export async function toAppError(error: any): Promise<AppError> {
  const res: Response | undefined = error?.context;
  const status = typeof res?.status === "number" ? res.status : undefined;
  const body = await res?.json?.().catch(() => null);

  const code: AppErrorCode =
    body?.error === "need_more_items" ? "need_more_items"
    : body?.error === "daily_limit" || status === 429 ? "daily_limit"
    : status === 401 ? "auth"
    : status === undefined ? "network"
    : "unknown";

  // 500 같은 내부 에러 메시지는 사용자에게 보여주지 않음
  const serverMsg = code === "unknown" ? null : body?.message;
  return new AppError(code, serverMsg ?? FALLBACK[code]);
}

export function messageOf(e: unknown) {
  return e instanceof AppError ? e.message : FALLBACK.unknown;
}

export function codeOf(e: unknown): AppErrorCode {
  return e instanceof AppError ? e.code : "unknown";
}
