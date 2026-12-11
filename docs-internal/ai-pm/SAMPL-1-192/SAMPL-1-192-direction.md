# SAMPL-1-192 방향 — 농가 ID 1단계 릴리스 (v1.18.0)

> Discovery Q&A는 새로 하지 않았다. 소유자가 2026-12-11 에 이 브랜치의 push·PR·릴리스 절차 진행을 승인했다.
> 대상: SAMPL-1-189·190·191 (모두 done — 리뷰 봇 APPROVED, 테스트 봇 검증 통과).

| 항목 | 내용 |
| --- | --- |
| 목표 | 농가 ID 1단계(연결 서비스·5개 폼 저장 연결)를 v1.18.0 으로 PR 에 올려 필수 CI 를 통과시킨다 |
| 수락 기준 | 버전 5곳 동기화, 릴리스 노트 v1.18.0, 실제 network-config 로 빌드한 docs/, 단위·tsc·check:docs 통과, PR 필수 CI(check-docs-assets, typecheck) 통과 |
| 범위 밖 | 머지, 태그, 릴리스 생성(릴리스 봇이 CI 통과 뒤 진행), 새 기능, 이전부터 있던 package-lock.json `peer` 변경·`.omc` 변경 커밋 |
| 주의 | example 설정으로 빌드하면 ALLOWED_GATEWAY 가 0.0.0.0 으로 구워져 웹 동기화가 막힌다 — 실제 설정으로만 빌드한다 |
