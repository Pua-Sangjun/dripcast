-- morning-push(서비스 키)가 추천을 저장하고, 푸시가 410이면 토큰을 지울 수 있게
-- 이 프로젝트는 service_role에도 표마다 권한을 따로 줌 (003_grants.sql, 007_profiles.sql)
grant select, insert, update on public.morning_recs to service_role;
grant update (push_token) on public.profiles to service_role;
