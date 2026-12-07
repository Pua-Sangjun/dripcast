# dripcast

내 옷장 기반 아침 옷차림 추천 iOS 앱. 혼자 기획하고 개발하는 개인 프로젝트이고, 개발 중이라 TestFlight 출시 전입니다.

<!-- TODO: 앱 화면 스크린샷 2~3장 -->

## 기능

- 옷 등록: 사진을 올리면 기기에서 배경을 지우고, Gemini가 카테고리·색·두께를 태깅
- 오늘의 추천: 날씨, 오늘 일정, 최근 착용 기록으로 내 옷장 안에서 조합 추천
- 코디 입히기: 고른 조합을 AI 그림으로
- 아침 알림, 카카오·Google·Apple 로그인, 회원 탈퇴

## 기술

- 앱: Expo SDK 58, expo-router, TypeScript, iOS 네이티브 모듈(Swift)
- 서버: Supabase (Postgres + RLS, Storage, Edge Functions, pg_cron)
- AI: Gemini

## 구조

```
closet/     Expo 앱
supabase/   마이그레이션, Edge Functions
site/       소개 페이지 (Vercel)
docs/       동작 흐름, 세팅
```

## 문서

- [동작 흐름과 파일 구조](docs/ARCHITECTURE.md)
- [세팅과 실행](docs/SETUP.md)
