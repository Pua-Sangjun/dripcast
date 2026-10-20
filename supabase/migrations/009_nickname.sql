-- 마이페이지에서 바꾸는 닉네임 (없으면 소셜 계정 이름을 보여줌)
alter table public.profiles add column if not exists nickname text check (char_length(nickname) between 1 and 20);
