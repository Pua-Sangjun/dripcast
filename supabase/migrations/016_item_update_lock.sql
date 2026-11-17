-- 앱이 옷 행의 사진 경로를 남의 파일로 바꾸지 못하게 (서버 함수는 서비스 키로 모든 파일을 열기 때문)
-- 앱이 고치는 칸만 허용: 정보 수정(category/warmth/formality/tags), 컷·썸네일 채우기(cutout_path/display/has_thumbs)
revoke update on public.items from authenticated;
grant update (category, warmth, formality, tags, cutout_path, display, has_thumbs) on public.items to authenticated;

-- 컷은 기기에서 만들어 올리므로 열어 두되, 내 폴더 경로만
drop policy "own items - update" on public.items;
create policy "own items - update" on public.items
  for update using (auth.uid() = user_id)
  with check (auth.uid() = user_id and (cutout_path is null or cutout_path like 'originals/' || auth.uid() || '/%'));
