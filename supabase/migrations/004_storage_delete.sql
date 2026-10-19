-- 옷 삭제 시 앱에서 자기 사진(원본·상품컷)도 지울 수 있게
create policy "delete own garments" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'garments'
    and (storage.foldername(name))[2] = auth.uid()::text
  );
