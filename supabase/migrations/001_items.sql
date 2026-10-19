-- 옷장 아이템 테이블
create table if not exists public.items (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,

  original_path text not null,          -- storage: garments/originals/{uid}/{id}.jpg
  product_path  text,                   -- storage: garments/products/{uid}/{id}.png (생성 실패 시 null)
  display       text not null default 'product' check (display in ('product', 'original')),

  -- 추천 로직에서 바로 필터링할 핵심 태그는 컬럼으로
  category      text not null check (category in ('top', 'bottom', 'outer', 'shoes', 'accessory')),
  type          text not null,          -- short_sleeve_tshirt, denim_jacket ...
  color         text not null,
  warmth        smallint not null check (warmth between 1 and 5),
  formality     smallint not null check (formality between 1 and 5),

  -- 나머지 세부 태그(패턴, 넥라인, 핏, 디테일...)는 jsonb로
  tags          jsonb not null default '{}'::jsonb,

  created_at    timestamptz not null default now()
);

create index if not exists items_user_category_idx on public.items (user_id, category);

alter table public.items enable row level security;

create policy "own items - select" on public.items
  for select using (auth.uid() = user_id);
create policy "own items - update" on public.items
  for update using (auth.uid() = user_id);
create policy "own items - delete" on public.items
  for delete using (auth.uid() = user_id);
-- insert는 Edge Function(service role)에서만 수행

-- 착용 기록 (로테이션용)
create table if not exists public.wear_logs (
  id       uuid primary key default gen_random_uuid(),
  user_id  uuid not null references auth.users(id) on delete cascade,
  item_id  uuid not null references public.items(id) on delete cascade,
  worn_on  date not null default current_date
);

create index if not exists wear_logs_user_date_idx on public.wear_logs (user_id, worn_on desc);

alter table public.wear_logs enable row level security;

create policy "own wear logs" on public.wear_logs
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 이미지 버킷 (private)
insert into storage.buckets (id, name, public)
values ('garments', 'garments', false)
on conflict (id) do nothing;

-- 앱은 자기 폴더의 originals에만 업로드 가능
create policy "upload own originals" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'garments'
    and (storage.foldername(name))[1] = 'originals'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

create policy "read own garments" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'garments'
    and (storage.foldername(name))[2] = auth.uid()::text
  );
