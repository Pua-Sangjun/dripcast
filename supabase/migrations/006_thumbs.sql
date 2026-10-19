-- 옷장 목록용 썸네일(320px)이 올라가 있는지
-- 경로 규칙: {원본 경로에서 확장자 앞에 .thumb} 예) originals/{uid}/{id}.thumb.jpg, {id}.cutout.thumb.png
alter table public.items add column if not exists has_thumbs boolean not null default false;
