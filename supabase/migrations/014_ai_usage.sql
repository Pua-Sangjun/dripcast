-- AI 호출 비용 측정: Gemini 호출마다 누가·어느 단계에서·어떤 모델로·토큰을 얼마나 썼는지 (수익 모델·무료 한도 정하기용)
-- 서버 함수(service role)만 쓰고 읽음. 앱(사용자)에서는 읽기·쓰기 모두 막힘 (RLS 켜고 정책 없음)
create table if not exists public.ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete cascade,
  fn text not null,          -- 서버 함수: register-garment / recommend-outfit / dress-outfit
  step text not null,        -- 단계: tag, check, product_shot, pick, style, dress
  model text not null,
  input_tokens int,          -- usageMetadata.promptTokenCount (사진 포함)
  output_tokens int,         -- usageMetadata.candidatesTokenCount (이미지 생성이면 이미지 토큰 포함)
  usage jsonb,               -- usageMetadata 원본 (모달리티별 세부)
  created_at timestamptz not null default now()
);
create index if not exists ai_usage_created_at on public.ai_usage (created_at);
create index if not exists ai_usage_user on public.ai_usage (user_id, created_at);
alter table public.ai_usage enable row level security;
