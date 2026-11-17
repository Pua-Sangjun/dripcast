-- pg_net 기본 대기 5초면 추천(날씨 + AI)이 끝나기 전에 끊겨서 저장·푸시가 안 됨 → 2분까지 기다림
-- 같은 이름으로 다시 등록하면 기존 예약을 덮어씀
select cron.schedule('morning-push', '*/5 * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/morning-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
$$);
