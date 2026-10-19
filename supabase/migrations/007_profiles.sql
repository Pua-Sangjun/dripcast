-- 사용자 실루엣·선호 (처음 시작 화면에서 고르고, 언제든 변경)
create table if not exists public.profiles (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  body_set    text not null check (body_set in ('female', 'male')),
  silhouette  text check (silhouette in ('straight', 'wave', 'natural')), -- null = 잘 모르겠어요
  fit         text not null default 'regular' check (fit in ('slim', 'regular', 'over')),
  concerns    text[] not null default '{}',
  updated_at  timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "own profile" on public.profiles
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

grant select, insert, update on public.profiles to authenticated;
grant select on public.profiles to service_role;
