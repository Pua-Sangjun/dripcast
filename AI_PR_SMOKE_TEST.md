# AI PR Smoke Test

## 목적

AI Dev Orchestrator가 `ai/*` 브랜치를 만들고, 변경을 커밋하고, PR을 여는 GitHub 자동화 흐름을 앱 코드 변경 없이 통합 테스트한다.

## 검증 항목

- [ ] 오케스트레이터가 worktree 브랜치에서 이 파일 하나만 추가한 diff를 만든다. 다른 파일 변경은 없다.
- [ ] 커밋이 원격 브랜치로 push되고 `main`을 base로 PR이 열린다. PR 제목과 본문이 정상이다.
- [ ] `orchestrator.json`의 checks(lint, tsc)가 통과하고 PR에 결과가 반영된다.
