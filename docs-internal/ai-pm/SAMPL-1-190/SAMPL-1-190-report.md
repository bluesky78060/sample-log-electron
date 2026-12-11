# SAMPL-1-190 작업 보고 (구현 에이전트 — 자기 승인 아님)

브랜치 `bluesky78060/farmer-id-qr-plan`, 로컬 커밋만(push·PR 없음). `package-lock.json`·`.omc` 기존 변경은 건드리지 않았다.

## 커밋

| SHA | 내용 |
| --- | --- |
| `e344741` | active-ticket → SAMPL-1-190, direction·plan·plan-review(대기) |
| `7efb8f4` | `farmer-form-link.js`(새), `BaseSampleManager.linkFarmerRecords`, `firestore-db.js` merge 삭제 규칙, `types/globals.d.ts`, 모듈 시험 |
| `f50f49e` | 5개 타입 `*-script.js` 연결, 5개 `*-entry.js` import, 통합 시험, 흙토람·공익직불제 회귀 시험 |
| `5c9a39d` | 계획서에 작성자 검증 결과 |

## 수정 파일

`src/shared/farmer-form-link.js`(새), `src/shared/BaseSampleManager.js`, `src/shared/firestore-db.js`, `types/globals.d.ts`,
`src/{soil,water,compost,heavy-metal,pesticide}/*-script.js`, 같은 5개 `*-entry.js`,
`tests/unit/farmer-form-link.test.js`(새), `tests/unit/farmer-form-wiring.test.js`(새), `tests/unit/heuktoram-soil-form.test.js`,
`docs-internal/ai-pm/SAMPL-1-190/*`, `.claude/active-ticket`. T1(`farmer-link.js`·`farmer-registry.js`·`farmer-id.js`)은 바꾸지 않았다.

## 타입별 처리

| 타입 | 신규 | 수정 | 그룹 수정(멤버 재생성) |
| --- | --- | --- | --- |
| 토양 | `newLogs` 연결 후 push·`persistRecords` | 단건 `[updatedLog]`/`[existingLog]` | `oldGroupLogs` 전달, 삭제 `confirm` **뒤** 연결 후 그룹 교체 |
| 수질 | 채취장소 행 전체 연결 | `updateSample`이 행을 다시 만들어 `oldMembers`와 함께 연결 | 늘어난 행도 같은 ID(시험) |
| 퇴비 | 1건 | 제자리 수정 전 사본을 옛 레코드로 넘기고 결과로 교체 | 해당 없음 |
| 중금속 | 1건 | `existing` 전달, 결과로 교체 | 해당 없음 |
| 잔류농약 | 의뢰 항목 행 전체 | 행을 다시 만들어 `oldMembers`와 함께 연결 | 늘어난 항목도 같은 ID(시험). 생산자 기준은 키 불변이면 호출 안 함 |

공통(`FarmerFormLink.prepareForSave`): 수정이고 키(연결 기준·키·개인/법인 구분)가 그대로면 `FarmerLink`를 부르지 않고 옛 그룹의 farmer 필드를 새 레코드 전부(새 멤버 포함)에 복사한다. 아니면 `linkGroup`(mode `form`)을 부르고 반환 records를 저장한다. 2026 레코드는 `before`/`group-era-mixed`로 필드가 생기지 않는다. 시계는 `BaseSampleManager.farmerClock()`.

## 4번 결정 (자세한 이유: `SAMPL-1-190-plan.md` 「T2가 정한 것」)

- (a) 기기 ID: `DV-` + `crypto.getRandomValues` 16바이트 hex, localStorage `farmerDeviceId`. 없거나 형식이 틀리면 한 번 만들어 보관. 저장 불가 시 창 한정 값. 개인·기기 정보 없음.
- (b) 동시 창: **추가 전용 병합 쓰기** — `write` 때 다시 읽어 없는 ID만 붙이고, 같은 ID가 다른 내용이면 던져 미연결. 잠금·revision은 동기 저장소 계약과 맞지 않고 과하다. 한계: 다른 탭이 같은 동기 호출의 읽기~쓰기 사이(수 ms + 렌더러 간 전달 지연)에 쓴 것만 잃을 수 있고, 잃어도 레코드 ID는 남아 중복 농가가 될 뿐이다. 농가 수정 기능(T3 별칭)이 생기면 다시 정해야 한다.
- (c) 순서: 마스터(FarmerLink 안) → 시료 저장. 시료 저장 실패 시 고아 마스터 허용 — 잘못된 연결을 만들지 않고 재사용에 쓰일 뿐이며, 트랜잭션 수단이 없다. 토양 그룹 수정은 취소 가능한 confirm 뒤에 연결한다.
- (d) 저장은 항상 진행. 경고 토스트는 `master-corrupt`·`master-unreadable`·`storage-write-failed`·설정 예외에서만 1회. 확인 필요·미연결(no-key 등)·skipped는 화면 표시 없음(T3/T5). 로그는 `{ reason, logIds }`만.
- Firestore `merge: true`: `farmerId`가 있는 레코드에서 사라진 `farmerReview`·`farmerUnlinked`를 `FieldValue.delete()`로 보낸다. `farmerId` 없는 레코드는 아무것도 지우지 않는다(구버전 보호 유지).

## 실행한 명령과 결과

- `npm run test:unit` → 27파일 1,030건 통과
- `npx tsc -b tsconfig.json`(= `npm run typecheck`) → 종료 0
- `npm run check:docs` → `[OK] 누락 0건`
- `npm run lint` → 스텁(`No linting configured`)
- 변이 22종 단독 치환 → 모두 새 시험 실패(목록은 계획서 「검증」)
- 못 돌린 것: `docs/` 재빌드·Playwright e2e(테스트 봇 몫, 실제 `network-config.js` 필요), 실제 다중 탭·실제 Firestore. 흙토람 회귀 시험의 변이 검증은 하지 않았다.

## 소유자 결정이 필요한 새 항목

1. 키는 그대로인데 ID가 없는 경계 후 레코드(이전 미연결, 구버전 기기 입력)를 수정할 때 — 지금은 연결하지 않고 T5에 맡긴다. 수정 때 같이 연결할지.
2. 구분(개인↔법인)만 바꾼 수정을 「키 변경」으로 보아 keep 판정(확인 필요 표시)을 받게 했다 — 이대로 둘지.
3. 확인 필요 결과를 T3 전까지 저장 화면에 전혀 표시하지 않는다 — 괜찮은지.
4. 경계 전 레코드 저장에서도 기기 ID 키(`farmerDeviceId`)는 처음 한 번 생긴다(마스터는 미접근). 문제 삼을지.

T1 계약 변경 제안은 없다.
