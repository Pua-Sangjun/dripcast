# dripcast — 내 옷장 기반 아침 옷차림 추천

1. **옷 등록**: 사진 → 기기에서 배경 제거 → Gemini 태깅 → 옷장 저장
2. **오늘의 추천**: 날씨 + 오늘 일정 + 최근 착용 기록 → 내 옷장 안에서 조합 추천
3. **코디 입히기**: 고른 실루엣에 오늘의 코디를 AI 그림으로

```
[로그인]  카카오·Google·Apple 필수
   └─ 카카오톡 앱 / iOS Google 창 / Apple 창 → ID 토큰 → signInWithIdToken, 안 되면 웹 로그인
   처음이면 → 실루엣 고르기 → 앱

[옷 등록]  closet.tsx (여러 장 선택 → 대기열에서 2장씩) → register-garment
   ├─ 기기: iOS Vision으로 배경 제거 + 옷걸이 고리 잘라내기, 후보 A(그대로)·B(그림자까지 지움) (modules/background-remover)
   ├─ A로 바로 옷장에 걸림 → 서버가 응답 뒤 백그라운드에서 Gemini로 검증해 B로 바꾸거나, 둘 다 별로면 AI 상품컷
   ├─ gemini-3.5-flash-lite : 구조화 JSON 태깅 (카테고리, 색, 두께, 포멀함, 디테일)
   └─ AI 상품컷(gemini-nano-banana-2.1)은 기본 꺼짐, 시크릿 PRODUCT_SHOT=on 으로 켬

[오늘의 추천]  today.tsx → recommend-outfit
   ├─ 앱: 위치(expo-location) + 오늘 캘린더 일정 제목(expo-calendar) 전송
   ├─ 고정 일정(마이 탭: 평일 학교·일요일 교회 등) + 체형(키·체격·어깨·다리, 남녀별 설명) 반영
   ├─ 기상청 단기예보: 오늘 최저/최고, 강수확률
   ├─ 규칙으로 후보 추리기
   │    · 기온 → 카테고리별 두께 범위
   │    · 일정 키워드(면접·발표 / 헬스·운동) → 포멀함 범위
   │    · 로테이션: 상의 3일, 하의 2일 안에 입은 옷 제외
   │    · 아침 17도 이하 or 일교차 8도 이상 → 아우터 필수
   │    · 후보가 비면 조건을 단계적으로 완화
   ├─ gemini-3.5-flash : 후보 옷 사진을 보고 조합 선택 + 이유 + 팁, 직접 적은 스타일 우선 (실패 시 lite → 규칙 기반 랜덤)
   └─ outfits 테이블에 기록
   "다른 거" → 직전 조합 피해서 재추천 / "이거 입었어" → wear_logs 기록

[코디 입히기]  DressedLook.tsx → dress-outfit
   └─ 실루엣 + 옷 사진 → AI 그림, 같은 조합이면 예전 그림 재사용

[마이페이지]  my.tsx: 닉네임·실루엣·내 스타일·고정 일정, 아침 알림(기기 안 로컬 알림), 로그아웃, 회원 탈퇴(delete-account: 카카오·Apple 연결도 끊음)
```

## 구조

```
supabase/
  migrations/001_items.sql             items, wear_logs, garments 버킷 + RLS
  migrations/002_outfits.sql           추천 기록
  migrations/003_grants.sql            테이블 권한
  migrations/004_storage_delete.sql    자기 사진 삭제 권한
  migrations/005_cutout.sql            배경 지운 컷 경로
  migrations/006_thumbs.sql            목록용 썸네일 여부
  migrations/007_profiles.sql          실루엣·선호
  migrations/008_dressed.sql           코디 입힌 그림
  migrations/009_nickname.sql          닉네임
  migrations/010_identity_lookup.sql   소셜 계정 번호로 사용자 찾기 (카카오 웹훅용)
  migrations/011_routines.sql          고정 일정
  migrations/012_body.sql              키·체격·어깨·다리
  migrations/013_style.sql             직접 적은 스타일
  migrations/014_ai_usage.sql          AI 호출 비용 기록 (함수·단계·모델·토큰)
  migrations/015_morning_push.sql      아침 알림: 알림 시각·푸시 토큰·대략적 위치, 미리 계산한 추천, 5분마다 예약 실행
  functions/_shared/                   기상청(kma), 일일 쿼터(quota), 계정 삭제(deleteUser), AI 비용 기록(usage)
  functions/register-garment/          태깅 (+ 선택: 상품컷)
  functions/recommend-outfit/          오늘의 추천
  functions/dress-outfit/              실루엣에 코디 입히기
  functions/delete-account/            회원 탈퇴
  functions/kakao-unlink/              카카오 연결 해제 웹훅 (verify_jwt = false)
  functions/morning-push/              아침 알림: 알림 시각에 추천 계산 → 저장 → Apple 푸시 (pg_cron이 부름, verify_jwt = false)
closet/                                Expo 앱 (SDK 58, expo-router)
  modules/background-remover/          iOS Vision 배경 제거 네이티브 모듈 (후보 2장)
  modules/body-analyzer/               전신 사진 관절 비율 (어깨/골반, 다리/몸통), 사진은 기기 밖으로 안 나감
  src/app/_layout.tsx                  로그인 → 실루엣 고르기 → 탭
  src/app/today.tsx                    오늘의 추천
  src/app/closet.tsx                   옷장 (목록·여러 장 등록·사진 전환·수정·삭제)
  src/app/my.tsx                       마이
  src/app/+native-intent.tsx           카카오 로그인 복귀 주소는 화면 이동 안 함
  src/lib/                             로그인, 옷장, 등록 대기열, 추천, 권한, 피드백
  src/ui/                              디자인 기준값 + 공통 컴포넌트
site/                                  홈페이지 (소개·개인정보처리방침·이용약관, Vercel)
```

## 직접 준비할 것
- Supabase 프로젝트 + `supabase login`
- Gemini API 키 (Google AI Studio)
- 기상청 단기예보 API 키: 공공데이터포털에서 "기상청_단기예보 조회서비스" 활용 신청 → **일반 인증키(Decoding)** 사용
- Apple Developer(유료 팀, 번들 ID com.dripcast.ios): Sign in with Apple 키(.p8)
- 카카오 개발자 앱: 네이티브 앱 키(iOS 번들 ID 등록), 어드민 키, OpenID Connect 켜기
- Google Cloud OAuth 클라이언트: 웹용 + iOS용

## 세팅

### 1. Supabase
```bash
supabase link --project-ref <ref>
supabase db push
supabase secrets set GEMINI_API_KEY=... KMA_SERVICE_KEY=... KAKAO_ADMIN_KEY=...
supabase secrets set APPLE_TEAM_ID=... APPLE_KEY_ID=... APPLE_CLIENT_ID=com.dripcast.ios APPLE_PRIVATE_KEY="$(cat AuthKey_<KEY_ID>.p8)"  # 탈퇴 시 Apple 토큰 철회
supabase functions deploy register-garment
supabase functions deploy recommend-outfit
supabase functions deploy dress-outfit
supabase functions deploy delete-account
supabase functions deploy kakao-unlink
supabase functions deploy morning-push
supabase secrets set CRON_SECRET=<임의 긴 문자열> APNS_KEY_ID=... APNS_PRIVATE_KEY="$(cat AuthKey_<KEY_ID>.p8)"  # 아침 알림 푸시
```
대시보드에서 할 것
- Authentication → Providers: **Kakao**, **Google**, **Apple** 켜기 (Google Client IDs에 웹·iOS 둘 다, Apple Client IDs에 번들 ID)
- Authentication → URL Configuration → Redirect URLs에 `closet://**`
- 카카오 콘솔 → 웹훅 → 연결 해제 웹훅에 `kakao-unlink` 함수 주소
- SQL 편집기에서 Vault 비밀 2개 (아침 알림 예약 실행용): `select vault.create_secret('https://<ref>.supabase.co', 'project_url'); select vault.create_secret('<CRON_SECRET 값>', 'cron_secret');`

선택 시크릿
- 모델 교체: `TAG_MODEL`, `PICK_MODEL`, `IMAGE_MODEL`, `DRESS_MODEL`
- AI 상품컷 켜기: `PRODUCT_SHOT=on`
- 일일 쿼터: `DAILY_REGISTER_LIMIT`(기본 50벌), `DAILY_RECOMMEND_LIMIT`(기본 30회), `DAILY_DRESS_LIMIT`(기본 10회)
- 추천 후보 상한: `MAX_CANDIDATES`(기본 8, 종류별. 후보마다 사진이 같이 감)

무료 플랜은 일주일 동안 안 쓰면 프로젝트가 일시정지됨. 앱 로그에 `hostname could not be found`가 뜨면 대시보드에서 Restore.

### 2. Expo 앱 (dev build)
`closet/.env` (git에는 올라가지 않음):
```
EXPO_PUBLIC_SUPABASE_URL=...
EXPO_PUBLIC_SUPABASE_ANON_KEY=...
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=...
EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=...
EXPO_PUBLIC_KAKAO_NATIVE_APP_KEY=...
```

```bash
cd closet
npm install
npx expo run:ios                                  # 시뮬레이터
npx expo run:ios --device <UDID>                  # 실기기 (케이블 연결, 개발자 모드 켜기)
npx expo start --dev-client                       # 이미 설치된 앱용 개발 서버만
```
- 서명 프로필이 없으면 `expo run:ios`가 멈춤 → `cd ios && xcodebuild -workspace dripcast.xcworkspace -scheme dripcast -destination id=<UDID> -allowProvisioningUpdates build`
- 실기기는 Mac과 같은 와이파이여야 개발 서버에 붙음 (안 보이면 `http://<Mac IP>:8081` 직접 입력)
- 핫스팟처럼 같은 네트워크가 아니면 `npx expo start --dev-client --tunnel ngrok`
- 네이티브 모듈을 새로 추가하면 `cd ios && pod install` 후 다시 빌드 (`expo run:ios`가 건너뛸 때가 있음)
- 배경 제거는 iOS 17 이상 기기에서만, 시뮬레이터는 카메라가 없으니 앨범으로 테스트
- 추천은 상의·하의가 최소 1벌씩 있어야 동작

## 로컬 검증
앱을 실행하지 않고 저장소 루트에서 확인. 앱 의존성(`cd closet && npm install`)이 먼저 설치되어 있어야 함.
```bash
npm --prefix closet run lint        # expo lint
npm --prefix closet run typecheck   # tsc --noEmit
```

## AI 비용 보기
Gemini 호출마다 `ai_usage`에 토큰이 쌓임 (`_shared/usage.ts`). 단계별 평균·합계:
```sql
select fn, step, model, count(*) as calls,
       round(avg(input_tokens)) as avg_in, round(avg(output_tokens)) as avg_out,
       sum(input_tokens) as sum_in, sum(output_tokens) as sum_out
from ai_usage where created_at > now() - interval '14 days'
group by 1, 2, 3 order by sum_out desc;
```
사용자 한 명이 한 달에 쓰는 비용 = (사용자별 토큰 합 × 모델별 단가). 단가는 Gemini 가격표에서 모델별로 (이미지 출력 토큰은 따로 비쌈)

## 다음 단계
- 출시: 유료 앱 계약(App Store Connect → 비즈니스) 동의 → TestFlight
- 옷 안쪽에 겹친 옷걸이 철사 지우기: 온디바이스 세그멘테이션 모델
- 체형 판정 기준값(`classifyBody`)을 실제 사용자 사진·고친 기록으로 다시 맞추기
- 누끼 검증 결과(`tags.cutout_check`)로 실패율 측정
- 태깅 일부를 온디바이스 분류 모델로 (확신 낮을 때만 Gemini)
- 아침 알림에 그날 코디 넣기: 밤에 `expo-background-task`로 다음 날 추천 미리 계산
- 홈 화면 위젯 (SwiftUI 위젯 타깃)
- `outfits.accepted` 데이터로 취향 반영 (자주 거절되는 조합 피하기)
