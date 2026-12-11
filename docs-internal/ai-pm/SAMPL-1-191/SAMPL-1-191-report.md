# SAMPL-1-191 작업 보고 (구현 에이전트 — 자기 승인 아님)

로컬 커밋만(push·PR 없음). `package-lock.json`·`.omc` 기존 변경은 건드리지 않았다. T1 파일 무변경. 테스트 봇·리뷰 봇이 재확인한다.

## 수정 파일

`src/shared/farmer-form-link.js`, `tests/unit/farmer-form-link.test.js`, `tests/unit/farmer-form-wiring.test.js`, `tests/unit/heuktoram-soil-form.test.js`, `.claude/active-ticket`, `docs-internal/ai-pm/SAMPL-1-191/*`.

## 지적별 처리

| 지적 | 처리 |
| --- | --- |
| N1 (MINOR) | `createMergingStore().write`가 재읽은 `latest`에 `FarmerRegistry.findDuplicateFarmers`(T1 `loadMaster`와 같은 비변이 검증)를 적용한다. 손상이면 `setItem` 없이 TypeError → T1이 `storage-write-failed` 미연결+경고로 처리. 같은 ID·동일 내용 성공, 같은 ID·다른 내용 무변경 실패는 유지(기존 시험 통과 + 동일 내용 성공 시험 추가) |
| (a) 구분만 바꾼 수정 | 「현재 동작 고정(소유자 확인 필요)」으로 이름에 명시. 개인→법인 수정이 기존 ID 유지 + `existing-id-differs` 확인 표시를 받는 것을 고정. 토양 폼에는 구분 필드가 없어 토양은 `skipIf` |
| (b) 연도 | selectedYear `'2028'`·가짜 시계 2027에서 마스터 `createdBy.year === 2028`, 5개 타입 |
| (c) 토양 그룹 oldGroupLogs | 확인 표시 붙은 그룹을 키 불변으로 수정 → `linkGroup` 미호출, 표시 보존 |
| (d) 공익직불제 fallback | 이름이 빈 토양 레코드(필지+하위필지)를 실제 `buildGongikWorksheetData` 경로로 만들어 farmer 필드 유무에 따른 셀이 같고 `FM-`/`applicant`/`reasons`가 없음을 확인 |

## 변이 검증 (각각 되돌린 뒤 소스 무변경 확인)

| 변이 | 결과 |
| --- | --- |
| N1: 검증을 `Array.isArray`로 되돌림 | N1 시험 1건 실패 |
| (b): `selectedYear` 대신 현재 연도 전달 | 5건 실패 |
| (c): `linkFarmerRecords(newLogs, [])` | 1건 실패 |
| (d): 채취자명 fallback에 farmerReview 유출 | 1건 실패 |
| (a): `linkSignature`에서 구분 제외 | 4건 실패 |

## 명령과 결과

- `npm run test:unit`: Test Files 27 passed, Tests 1043 passed / 1 skipped(토양 (a) `skipIf`).
- `npx tsc -b`: exit 0, 출력 없음.
- `npm run check:docs`: `[OK] 누락 0건`.
- 못 돌린 것: `docs/` 재빌드·E2E(범위 밖, 테스트 봇 몫).

## 한계

최종 재읽기와 `setItem` 사이 경쟁은 그대로다(T2 계획서의 공개 한계, 잠금/CAS 미도입). (a)의 의도 여부는 소유자 확인이 필요하다.

## 커밋

`2dfc576` — 위 파일 전부(보고서 포함은 후속 커밋).
