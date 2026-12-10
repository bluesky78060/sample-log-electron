# SAMPL-1-188 방향 — 농가 ID 재사용 규칙: farmer-registry 순수 모듈

> Discovery Q&A는 이 티켓에서 새로 하지 않았다. 방향은 소유자 결정을 옮긴 것이다.
> 근거: `docs-internal/plans/2026-11-25-farmer-id-report-qr-plan.md` §3.6.2·§3.6.3·§8·§10.1.

| 항목 | 내용 | 근거 |
| --- | --- | --- |
| 목표 | 접수 저장 때 기존 농가 ID를 재사용할지 새로 만들지를 UI 없는 순수 함수로 고정한다 | 계획서 §3.6.3 |
| 분리 결정 | `farmer-registry.js`는 1a에도 1b에도 넣지 않고 별도 티켓 | 소유자 2026-12-10, 계획서 §8·§10.1 |
| 전제 | 1a `farmer-id.js`(SAMPL-1-187)의 정규화·`resolveFarmerLink` 결과를 입력으로 쓴다 | 계획서 §3.6.2 |
| 기존 결정 | Q7 4타입 신청인·잔류농약 생산자, 새 입력란 없음 / Q13 2027 신규만 / Q16 메인만 / Q17 `createdAt` KST 자정 | 계획서 §10.1 |
| 범위 | `src/shared/farmer-registry.js` + 단위 테스트 + `types/globals.d.ts` | 작업 지시 |
| 범위 밖 | 마스터 저장·Firestore·동기화(1c), 폼·후보 선택 UI·가져오기 연결(1b), `mergedInto` 해석(병합 기능) | 계획서 §8, §3.6.5 |
| 원칙 | 모호한 곳은 정하지 않고 자동 재사용하지 않는 쪽으로 구현, 소유자 확인 목록으로 남긴다 | 작업 지시 |
