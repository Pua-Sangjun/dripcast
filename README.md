# dripcast — 내 옷장 기반 아침 옷차림 추천

두 가지 기능이 들어 있습니다.

1. **옷 등록**: 사진 → Gemini 태깅 → AI 상품컷(#F4F4F4 배경, 정면, 1:1) → 옷장 저장
2. **오늘의 추천**: 날씨 + 오늘 일정 + 최근 착용 기록 → 내 옷장 안에서 조합 추천

```
[옷 등록]  add-garment.tsx → register-garment
   ├─ gemini-3.5-flash-lite  : 구조화 JSON 태깅 (카테고리, 색, 두께, 포멀함, 디테일)
   └─ gemini-nano-banana-2.1 : 상품컷 생성 (실패 시 원본 폴백)

[오늘의 추천]  today.tsx → recommend-outfit
   ├─ 앱: 위치(expo-location) + 오늘 캘린더 일정 제목(expo-calendar) 전송
   ├─ 기상청 단기예보: 오늘 최저/최고, 강수확률
   ├─ 규칙으로 후보 추리기
   │    · 기온 → 카테고리별 두께 범위
   │    · 일정 키워드(면접·발표 / 헬스·운동) → 포멀함 범위
   │    · 로테이션: 상의 3일, 하의 2일 안에 입은 옷 제외
   │    · 아침 17도 이하 or 일교차 8도 이상 → 아우터 필수
   │    · 후보가 비면 조건을 단계적으로 완화
   ├─ gemini-3.5-flash-lite : 후보 중 색·핏 조합 선택 + 이유 + 팁 (실패 시 규칙 기반 랜덤)
   └─ outfits 테이블에 기록
   "다른 거" → 직전 조합 피해서 재추천 / "이거 입었어" → wear_logs 기록
```

## 구조

```
supabase/
  migrations/001_items.sql             items, wear_logs, garments 버킷 + RLS
  migrations/002_outfits.sql           추천 기록
  functions/_shared/kma.ts             기상청 격자 변환 + 오늘 날씨
  functions/register-garment/index.ts  태깅 + 상품컷
  functions/recommend-outfit/index.ts  오늘의 추천
app/
  lib/supabase.ts
  lib/registerGarment.ts
  lib/recommend.ts                     위치·캘린더 수집, 추천 호출, 착용 기록
  app/add-garment.tsx                  옷 등록 화면
  app/today.tsx                        오늘의 추천 화면
```

## 직접 준비할 것
- Supabase 프로젝트 + `supabase login`
- Gemini API 키 (Google AI Studio)
- 기상청 단기예보 API 키: 공공데이터포털에서 "기상청_단기예보 조회서비스" 활용 신청 → **일반 인증키(Decoding)** 사용

## 세팅

### 1. Supabase
```bash
supabase init
supabase link --project-ref <ref>
supabase db push
supabase secrets set GEMINI_API_KEY=... KMA_SERVICE_KEY=...
supabase functions deploy register-garment
supabase functions deploy recommend-outfit
```
모델 교체는 시크릿으로: `TAG_MODEL`, `IMAGE_MODEL`, `PICK_MODEL`

### 2. Expo 앱 (dev build)
```bash
npx create-expo-app@latest closet
cd closet
npx expo install expo-dev-client expo-image-picker expo-image-manipulator \
  expo-location expo-calendar \
  @react-native-async-storage/async-storage react-native-url-polyfill
npm i @supabase/supabase-js base64-arraybuffer
```
`app/lib/*`, `app/app/*.tsx`를 프로젝트로 복사하고 `.env`:
```
EXPO_PUBLIC_SUPABASE_URL=...
EXPO_PUBLIC_SUPABASE_ANON_KEY=...
```
`app.json`의 iOS 권한 문구(`NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription`,
`NSLocationWhenInUseUsageDescription`, `NSCalendarsFullAccessUsageDescription`)를 config plugin으로 추가하세요.

로그인은 아직 없으니 Supabase 대시보드에서 익명 로그인을 켜고
`_layout.tsx`에서 앱 시작 시 `supabase.auth.signInAnonymously()`를 호출하면 됩니다.

```bash
npx expo run:ios
```
시뮬레이터는 카메라가 없으니 앨범 선택으로 테스트하세요.
추천은 상의·하의가 최소 1벌씩 등록돼야 동작합니다.

## 다음 단계
- 아침 알림: 밤에 `expo-background-task`로 다음 날 추천 미리 계산 → 로컬 알림
- 홈 화면 위젯 (SwiftUI 위젯 타깃)
- 배경 제거 전처리: iOS Vision `VNGenerateForegroundInstanceMaskRequest` 네이티브 모듈
- `outfits.accepted` 데이터로 취향 반영 (자주 거절되는 조합 피하기)
