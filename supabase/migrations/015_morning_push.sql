-- 아침 알림에 그날 코디: 서버가 알림 시각에 추천을 계산해 저장하고 Apple 푸시로 보냄 (functions/morning-push)
-- 앱이 알림 시각·푸시 토큰·대략적 위치(소수 둘째 자리, 약 1km)를 프로필에 저장

alter table public.profiles
  add column if not exists alarm_minutes smallint check (alarm_minutes between 0 and 1439), -- 한국 시간 하루 중 분 (7:30 = 450), null = 꺼짐
  add column if not exists push_token text,                                                 -- APNs 기기 토큰
  add column if not exists push_env text check (push_env in ('sandbox', 'production')),     -- 개발 빌드 = sandbox
  add column if not exists last_lat double precision,                                       -- 아침에 날씨를 볼 대략적 위치
  add column if not exists last_lon double precision,
  add column if not exists location_at timestamptz;

-- 아침에 미리 계산한 추천 (앱은 알림을 누르면 기다림 없이 이걸 보여줌). 하루 한 줄
create table if not exists public.morning_recs (
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null,          -- 한국 날짜
  rec jsonb not null,          -- recommend-outfit 응답 그대로
  created_at timestamptz not null default now(),
  primary key (user_id, date)
);
alter table public.morning_recs enable row level security;
create policy "own morning recs" on public.morning_recs for select using (auth.uid() = user_id);
grant select on public.morning_recs to authenticated;

-- 5분마다 morning-push 호출. 주소와 비밀값은 Vault에 (마이그레이션 파일에 비밀을 남기지 않게):
--   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
--   select vault.create_secret('<CRON_SECRET과 같은 값>', 'cron_secret');
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('morning-push', '*/5 * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/morning-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb
  );
$$);
