-- 실루엣에 오늘의 코디를 입힌 AI 그림
-- storage: garments/dressed/{uid}/{dressed_key}.png
-- dressed_key = 실루엣 + 옷 조합 → 같은 조합이면 다시 만들지 않고 재사용
alter table public.outfits add column if not exists dressed_path text;
alter table public.outfits add column if not exists dressed_key text;
alter table public.outfits add column if not exists dressed_at timestamptz;

create index if not exists outfits_user_dressed_key_idx on public.outfits (user_id, dressed_key) where dressed_path is not null;
