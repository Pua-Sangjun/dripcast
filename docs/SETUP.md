# 세팅과 실행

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
