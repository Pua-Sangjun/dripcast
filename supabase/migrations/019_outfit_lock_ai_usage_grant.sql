-- 1) 앱이 코디 행에서 "입었어요"(accepted)만 고치게. 서버 함수가 dressed_path를 서명해 주기 때문에
--    아무 칸이나 열려 있으면 남의 파일 경로를 넣어 받아볼 수 있고, dressed_at·created_at을 바꿔 하루 한도도 풀 수 있었음
revoke update on public.outfits from authenticated;
grant update (accepted) on public.outfits to authenticated;
drop policy "own outfits - update" on public.outfits;
create policy "own outfits - update" on public.outfits
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 2) 서버(service_role)가 AI 사용량을 기록하고, 하루 AI 호출 상한을 셀 수 있게 (014에서 빠져 기록이 0행이었음)
grant select, insert on public.ai_usage to service_role;
