-- 소셜 계정 번호(예: 카카오 회원번호)로 우리 사용자 찾기
-- auth 스키마는 API로 노출되지 않아서 서버(service_role) 전용 함수로 제공 (카카오 연결 해제 웹훅용)
create or replace function public.user_id_by_identity(p_provider text, p_provider_id text)
returns uuid
language sql
stable
security definer
set search_path = auth, public
as $$
  select user_id from auth.identities where provider = p_provider and provider_id = p_provider_id limit 1;
$$;

revoke all on function public.user_id_by_identity(text, text) from public, anon, authenticated;
grant execute on function public.user_id_by_identity(text, text) to service_role;
