-- 캘린더에 굳이 안 적는 고정 일정 (예: 평일 SSAFY, 일요일 교회)
-- [{ "days": [1,2,3,4,5], "title": "SSAFY", "mood": "casual" }]
--   days: 요일 (0=일 ~ 6=토, 한국 시간 기준)
--   mood: casual(편하게) / usual(평소대로) / neat(단정하게) → 추천의 포멀함 범위
alter table public.profiles
  add column if not exists routines jsonb not null default '[]'
  check (jsonb_typeof(routines) = 'array' and jsonb_array_length(routines) <= 20);
