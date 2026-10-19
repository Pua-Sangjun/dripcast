-- 추천 기록 (재추천 시 중복 방지, 나중에 취향 학습용)
create table if not exists public.outfits (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  date        date not null default current_date,
  item_ids    uuid[] not null,
  reason      text,
  weather     jsonb,
  accepted    boolean not null default false,   -- "이거 입었어" 눌렀는지
  created_at  timestamptz not null default now()
);

create index if not exists outfits_user_date_idx on public.outfits (user_id, date desc);

alter table public.outfits enable row level security;

create policy "own outfits - select" on public.outfits
  for select using (auth.uid() = user_id);
create policy "own outfits - update" on public.outfits
  for update using (auth.uid() = user_id);
-- insert는 recommend-outfit 함수(service role)에서만
