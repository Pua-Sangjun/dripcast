# 동작 흐름과 구조

## 동작 흐름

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
   ├─ 고정 일정(마이 탭: 평일 수업·주말 약속 등) + 체형(키·체격·어깨·다리, 남녀별 설명) 반영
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

## 파일 구조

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
  migrations/016_item_update_lock.sql  앱이 옷 행에서 고칠 수 있는 칸을 제한 (남의 사진 경로로 바꾸는 것 방지)
  migrations/017_morning_push_timeout.sql  아침 알림 예약 호출 대기 시간을 2분으로
  migrations/018_morning_push_grants.sql   morning-push(service_role)의 추천 저장·푸시 토큰 삭제 권한
  migrations/019_outfit_lock_ai_usage_grant.sql  앱이 코디 행에서 accepted만 고치게, ai_usage 권한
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
  modules/app-settings/                iOS 알림 설정 화면 열기
  src/app/_layout.tsx                  로그인 → 실루엣 고르기 → 탭
  src/app/today.tsx                    오늘의 추천
  src/app/closet.tsx                   옷장 (목록·여러 장 등록·사진 전환·수정·삭제)
  src/app/my.tsx                       마이
  src/app/+native-intent.tsx           카카오 로그인 복귀 주소는 화면 이동 안 함
  src/lib/                             로그인, 옷장, 등록 대기열, 추천, 권한, 피드백
  src/ui/                              디자인 기준값 + 공통 컴포넌트
site/                                  홈페이지 (소개·개인정보처리방침·이용약관, Vercel)
```

## 다음 단계

- 출시: 유료 앱 계약(App Store Connect → 비즈니스) 동의 → TestFlight
- 옷 안쪽에 겹친 옷걸이 철사 지우기: 온디바이스 세그멘테이션 모델
- 체형 판정 기준값(`classifyBody`)을 실제 사용자 사진·고친 기록으로 다시 맞추기
- 누끼 검증 결과(`tags.cutout_check`)로 실패율 측정
- 태깅 일부를 온디바이스 분류 모델로 (확신 낮을 때만 Gemini)
- 아침 알림에 그날 코디 넣기: 밤에 `expo-background-task`로 다음 날 추천 미리 계산
- 홈 화면 위젯 (SwiftUI 위젯 타깃)
- `outfits.accepted` 데이터로 취향 반영 (자주 거절되는 조합 피하기)
