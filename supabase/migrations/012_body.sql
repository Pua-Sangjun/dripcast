-- 구체적인 체형 (모두 선택, null = 모름)
--   어깨·다리는 전신 사진을 기기에서 분석해 채우고(사진은 안 올림) 사용자가 고칠 수 있음
alter table public.profiles
  add column if not exists height_cm smallint check (height_cm between 120 and 220),
  add column if not exists build text check (build in ('slim', 'average', 'muscular', 'heavy')),
  add column if not exists shoulders text check (shoulders in ('narrow', 'average', 'broad')),
  add column if not exists legs text check (legs in ('short', 'average', 'long'));
