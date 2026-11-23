# AI Dev Orchestrator 통합 테스트

## 목적

AI Dev Orchestrator가 작업을 받아 변경을 만들고, GitHub PR까지 자동으로 올리는 흐름이 끝까지 동작하는지 확인합니다.

## 검증 항목

1. **작업 결과 반영**: 지정한 파일 하나만 추가되고, 기존 파일은 바뀌지 않는다.
2. **PR 생성**: 변경이 GitHub PR로 자동 생성되고, 제목과 본문이 작업 내용을 반영한다.
3. **체크 통과**: `orchestrator.json`의 `checks`(lint, tsc)가 문서 추가 후에도 통과한다.
