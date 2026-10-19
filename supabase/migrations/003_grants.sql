-- 테이블 권한 (새 프로젝트는 public 테이블에 기본 GRANT가 없음)
-- RLS 정책과 같은 범위로만 부여. anon에는 부여하지 않음.

-- Edge Function (service role): 전체
grant select, insert, update, delete on public.items, public.wear_logs, public.outfits to service_role;

-- 앱 (authenticated, 익명 로그인 포함)
grant select, update, delete on public.items to authenticated;            -- insert는 register-garment만
grant select, insert, update, delete on public.wear_logs to authenticated;
grant select, update on public.outfits to authenticated;                   -- insert는 recommend-outfit만
