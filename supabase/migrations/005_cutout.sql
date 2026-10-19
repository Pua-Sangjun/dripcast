-- 기기에서 배경을 지운 투명 PNG (옷장에 걸어 보여주는 용도)
-- storage: garments/originals/{uid}/{id}.cutout.png (앱이 직접 업로드)
alter table public.items add column if not exists cutout_path text;
