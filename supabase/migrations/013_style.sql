-- 사용자가 직접 적는 자기 스타일 (예: "무채색 미니멀, 와이드 팬츠 좋아함, 큰 로고 싫어함")
-- 추천할 때 체형 규칙보다 우선해서 지킴
alter table public.profiles
  add column if not exists style text check (char_length(style) <= 200);
