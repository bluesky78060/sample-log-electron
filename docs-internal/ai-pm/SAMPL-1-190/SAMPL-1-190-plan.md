# SAMPL-1-190 계획 — 5개 폼 저장 경로에 farmer-link 연결

방향: `SAMPL-1-190-direction.md`. 연결 규칙·결과 상태·레코드 필드는 T1 계약(`../SAMPL-1-189/SAMPL-1-189-plan.md`)을 그대로 쓴다.

## 산출물

| 파일 | 내용 |
| --- | --- |
| `src/shared/farmer-form-link.js` (새) | `// @ts-check` IIFE, `window.FarmerFormLink`. 폼 저장용 접착층 — 기기 ID, 병합 쓰기 저장소, 「키 불변이면 호출 안 함」 판단, `FarmerLink.linkGroup` 호출·예외 차단, 사용자 알림 문구, Firestore 삭제 필드 계산 |
| `src/shared/BaseSampleManager.js` | `linkFarmerRecords(newLogs, oldLogs)`·`farmerClock()` — 5개 타입이 부르는 한 곳 |
| `src/{soil,water,compost,heavy-metal,pesticide}/*-script.js` | 신규·단건 수정·그룹 수정 경로에서 저장 직전에 `linkFarmerRecords` 호출 |
| 5개 `*-entry.js` | `farmer-id.js` → `farmer-registry.js` → `farmer-link.js` → `farmer-form-link.js`를 `BaseSampleManager.js` 앞에 import |
| `src/shared/firestore-db.js` | `saveDocument`·`batchSave`가 `FarmerFormLink.cloudDeleteFields`가 돌려준 필드를 `FieldValue.delete()`로 지운다 |
| `types/globals.d.ts` | `FarmerFormLink` 전역 |
| 시험 | `tests/unit/farmer-form-link.test.js`(새), `tests/unit/farmer-form-wiring.test.js`(새, 5개 실제 스크립트의 `submitForm`/`updateSample`을 jsdom에서 실행), `tests/unit/heuktoram-soil-form.test.js` 확장 |

## 저장 경로 — 코드를 다시 읽어 확인한 것 (HEAD `6bc224c`)

| 타입 | 경로 | 묶음(그룹) | 옛 레코드(`oldLogs`) | 저장 |
| --- | --- | --- | --- | --- |
| 토양 | `_submitFormInner` 신규 | 필지·작물 분할 레코드(`groupId`) | 없음 | `persistRecords(newLogs)` |
| 토양 | 그룹 수정(`editingGroupIds`) — **그룹을 지우고 `buildSoilLogRecord`로 다시 만든다** | 새 레코드 전체 | `oldGroupLogs` | 삭제 확인 대화상자 **뒤**에 연결, `persistRecords(newLogs, removedIds)` |
| 토양 | 단건 수정(`editingId`) | `[updatedLog]` | `[existingLog]` | `persistRecords([updatedLog])` |
| 수질 | `submitForm` 신규 | 채취장소별 행(`groupId`) | 없음 | `saveLogs()` |
| 수질 | `updateSample` — **그룹 멤버를 지우고 다시 만든다**. 늘어난 행은 `prev`가 없다 | 새 행 전체 | `oldMembers` | `persistRecords([], removedIds)` |
| 퇴비 | `submitForm` 신규 / 수정(`Object.assign`으로 제자리 수정) | 1건 | 수정 전 사본 | `saveLogs()` |
| 중금속 | `submitForm` 신규 / 수정(전체 교체) | 1건 | `existing` | `saveLogs()` |
| 잔류농약 | `submitForm` 신규 | 의뢰 항목별 행(`groupId`) | 없음 | `persistRecords(createdLogs)` |
| 잔류농약 | 수정 — **그룹 멤버를 지우고 다시 만든다**. 늘어난 항목은 `prev`가 없다 | 새 행 전체 | `oldMembers` | `persistRecords([], removedIds)` |

그룹 수정에서 **새로 생긴 멤버**(`prev`·`existingLog`가 없는 행)는 옛 레코드를 펼치지 않으므로 farmer 필드가 없다 — 조사 보고서가 MAJOR로 짚은 곳이다. 아래 「수정 규칙」이 그룹 전체에 같은 상태를 주어 막는다.

## `linkFarmerRecords(newLogs, oldLogs = [])` — 처리

1. `oldLogs`가 있고(수정) **키가 그대로**면 `FarmerLink`를 부르지 않는다.
   - 키 = 레코드마다 `FarmerId.resolveFarmerLink(r, sampleType)`의 `basis`·`key` + 개인/법인 구분(빈 값은 모름). 옛 레코드들과 새 레코드들이 모두 한 값으로 같아야 「그대로」다. 잔류농약은 생산자 기준이면 신청인 이름이 바뀌어도 키가 같다(농가는 생산자).
   - 옛 레코드들의 farmer 필드(`farmerId`·`farmerBasis`·`farmerReview`·`farmerUnlinked`·`farmerExcluded`)가 모두 같으면 그 값을 새 레코드 **전부**에 그대로 준다(새 멤버 포함, 깊은 복사). 2026 그룹은 필드가 없으므로 새 멤버에도 생기지 않는다.
   - 옛 레코드들의 farmer 필드가 서로 다르면(손으로 고친 자료 등) 손대지 않고 경고(`farmer-state-mixed`, 레코드 id만)만 남긴다 — 어느 쪽을 따를지 정할 근거가 없다.
2. 그 밖(신규, 또는 키가 바뀐 수정)은 `FarmerLink.linkGroup(newLogs, { mode: 'form', sampleType, year, device, store, now })`를 부르고 반환 `records`를 저장한다.
   - 키가 바뀐 수정은 T1 표 16행(keep) — 기존 ID·근거는 그대로, 새 판정은 `farmerReview`로만 남는다. 기존 ID가 없는 경계 후 레코드(예: 이전 미연결)는 이때 새로 연결된다.
   - 2026 레코드는 T1 표 3행(before) — 같은 객체가 돌아오고 마스터를 읽지 않는다. 2026 그룹에 2027에 새 멤버를 더하면 `group-era-mixed`(skipped)로 역시 필드가 없다.
3. `FarmerLink`가 던지면(모듈 미로드, `selectedYear`가 연도가 아님 등 설정 오류) 저장은 막지 않는다 — 원래 레코드를 그대로 저장하고 경고(사유만)와 알림 1회.
4. `sampleType`은 각 매니저의 `this.sampleType`(토양 `'토양'`, 수질 `'물'`, 퇴비 `'compost'`, 중금속 `'중금속'`, 잔류농약 `'잔류농약'`). 생산자 기준은 `'잔류농약'`에서만 켜진다(시험으로 고정).
5. 시계: `this.farmerClock()`(기본 `Date.now()`)을 `now`로 넘긴다. 시험은 이 메서드나 가짜 시계로 바꾼다. 판정 자체는 레코드 `createdAt`으로 하므로 `now`는 마스터 `createdAt`에만 쓰인다.

### 연결 시점 — 저장 직전, 되돌릴 수 있는 확인 뒤

- 토양 그룹 수정은 「N건이 삭제됩니다」 `confirm` 뒤에 연결한다. 앞에서 연결하면 취소해도 마스터에 농가가 남는다.
- 접수번호 중복 검사·필수값 검사로 돌아가는 경로는 연결 전에 끝난다.

## T2가 정한 것

### (a) 기기 ID

- 형식 `DV-` + 16바이트 `crypto.getRandomValues` 소문자 hex 32자. 개인정보·기기 정보(호스트명, MAC, UA 등)를 쓰지 않는다.
- 저장: localStorage `farmerDeviceId`(연도 없는 키). 없거나 형식이 틀리면 한 번 만들어 쓴다. 이후 같은 값.
  - 주간 캐시 정리(`cache-manager.js`)는 시료 키 접두어만 지우므로 남는다. 사이트 데이터 삭제·다른 브라우저 프로필·Electron 재설치(사용자 데이터 삭제)에서는 새 값이 된다 — 용도가 `createdBy.device`(1c 충돌 격리·진단)뿐이라 허용한다.
  - localStorage에 쓸 수 없으면 그 창에서만 쓰는 값을 만들어 계속 진행한다(접수를 막지 않는다).
- 난수원이 없으면(`crypto` 없음) `FarmerLink`도 ID를 만들 수 없으므로 같은 경로(3번)로 미연결 저장된다.

### (b) 마스터 동시 창 쓰기 — 추가 전용 병합 쓰기

- 고른 방법: **revision·잠금 대신, 쓰는 순간 다시 읽어 합치는 저장소**(`createMergingStore`). `write(farmers)`는 localStorage의 현재 마스터를 다시 읽어, 거기 없는 ID만 뒤에 붙여 쓴다. 같은 ID가 다른 내용으로 이미 있으면 던진다 → T1 표 13행(`storage-write-failed`, 미연결) — 저장소는 바뀌지 않는다.
- 이유: T2(와 T1)는 마스터에 **농가를 더하기만** 하고 고치거나 지우지 않는다. 추가 전용 집합은 「다시 읽고 합집합」이면 다른 창이 그사이 더한 농가를 지우지 않는다. 잠금(Web Locks)은 Electron·웹 모두 비동기라 동기 계약(T1 저장소)을 깨고, revision은 충돌 시 재시도 흐름이 필요하다 — 이 앱의 실제 사용(Electron 한 창, 웹에서 탭 여럿 가능)에 비해 과하다.
- 지원 범위: 같은 창 안은 `linkGroups`가 동기라 끼어들 수 없다. 다른 탭·창은 **읽기와 쓰기 사이(같은 동기 호출 안, 수 ms)**에 끼어든 쓰기만 잃을 수 있다. 브라우저는 다른 렌더러의 localStorage 변경을 비동기로 전달하므로 그 지연도 창에 포함된다(재 보지 않았다).
- 한계와 결과: 잃는 경우 마스터에 그 농가가 없을 뿐 시료 레코드의 `farmerId`는 남는다. 다음 같은 농가 접수는 새 ID를 만든다(중복 농가 — §3.6.5와 같은 성격, 1c 중복 보고 대상). 마스터는 레코드(`farmerId`·`farmerBasis`·이름·전화 스냅숏)에서 다시 만들 수 있다. 농가 정보를 고치는 기능(별칭 등, T3)이 생기면 이 방법으로는 부족하다 — 그때 revision을 다시 정한다.

### (c) 저장 순서 — 마스터 먼저, 시료 다음. 고아 마스터는 허용

- 순서: `FarmerLink`가 마스터를 쓴 뒤(`store.write`) 레코드를 돌려주고, 호출자가 그 레코드로 시료를 저장한다(`saveLogs`/`persistRecords`). 반대로 하면 시료가 마스터에 없는 ID를 가리킬 수 있다(다음 접수가 그 농가를 못 찾아 중복 ID).
- 시료 저장이 실패하면(localStorage 용량 초과 → 기존 토스트 후 반환, 앱 종료 등) **참조 없는 농가가 마스터에 남는다. 허용한다.** 이유: 해가 「같은 농가가 다음에 오면 그 농가를 재사용한다」뿐이고 잘못된 연결을 만들지 않는다. 지우려면 트랜잭션이 필요한데 localStorage·Firestore에 걸친 트랜잭션은 없다. 남는 이름·전화는 그 직원이 방금 입력한 값이다. 참조 없는 농가 보고는 T5/T6 점검에 넘긴다.
- Firestore(시료)는 기존대로 백그라운드다. 실패해도 로컬에는 있다.

### (d) 결과 상태별 처리 — 저장은 항상, 알림은 최소

| 결과 | 저장 | 화면 |
| --- | --- | --- |
| `linked`(재사용·새 ID·keep) | 반환 records | 없음. 확인 필요(`farmerReview`)도 T3 전까지 표시하지 않는다 |
| `before` | 그대로 | 없음 |
| `excluded` | 그대로(폼에서는 이전 가져오기 표시가 있을 때만) | 없음 |
| `skipped`(createdAt 불가·경계 혼합·ID 충돌·표시 손상) | 그대로 | 없음 — 콘솔 경고(사유·레코드 id)는 T1이 남긴다 |
| `unlinked` — `no-key`·`id-generation-failed`·잘못된 구분·키 혼합 | 반환 records(`farmerUnlinked`) | 없음 — T5 미연결 점검 대상 |
| `unlinked`/`held` — `master-corrupt`·`master-unreadable`·`storage-write-failed` | 반환 records | **경고 토스트 1회**: 「농가 ID를 연결하지 못했습니다 — 접수는 저장됩니다. 농가 목록 점검이 필요합니다.」(소유자 결정: 미연결 + 경고) |
| 예외(설정 오류) | 원래 records | 위와 같은 토스트 |

- 토스트·로그에 이름·전화·연결 키·후보 ID를 쓰지 않는다. 로그는 `{ reason, logIds }`뿐이다.
- 성공 토스트(「접수되었습니다」)는 그대로 뜬다 — 경고는 그 뒤에 따로.

## Firestore `merge: true` — 필드 지우기

`saveDocument`·`batchSave`는 `set(..., { merge: true })`라 로컬에서 지운 필드가 클라우드에 남는다. T2 수정 경로에서 실제로 지워지는 것은 `FarmerLink`가 정리하는 `farmerReview`(상태성 사유만 남았다가 해소)와 `farmerUnlinked`(미연결이 연결됨)다. 남으면 다른 기기가 `smartMerge`로 낡은 확인 표시를 되받는다.

- 규칙: 저장하는 레코드에 `farmerId`가 **있고** `farmerReview`/`farmerUnlinked`가 **없으면** 그 필드를 `FieldValue.delete()`로 보낸다(`FarmerFormLink.cloudDeleteFields`).
- `farmerId`가 없는 레코드는 아무것도 지우지 않는다 — 구버전 기기·경계 전 레코드가 클라우드의 `farmerId`를 지우지 않게 하는 기존 `merge` 보호를 유지한다. `farmerId`·`farmerBasis`·`farmerExcluded`는 이 모듈이 지우지 않으므로(T1 계약) 대상이 아니다.
- 한계: 미연결 레코드의 `farmerReview` 정리(이전 상태성 사유 제거)는 `farmerId`가 없어 클라우드에 남을 수 있다. T5 재시도가 연결하면 위 규칙으로 지워진다.

## 시험 계획

- `farmer-form-link.test.js`(모듈): 기기 ID 생성·안정·형식 오류 재생성·저장 실패 시 창 한정 값·형식에 개인정보 없음 / 병합 저장소(다른 창 추가 보존, 같은 ID 다른 내용 → 던지고 무변경, 깨진 JSON → 던짐) / 「키 불변 → 호출 안 함」(스파이) / 상태 혼합 / 예외 차단 / `cloudDeleteFields`.
- `farmer-form-wiring.test.js`(실제 스크립트 5종의 `submitForm`/`updateSample`을 jsdom에서 실행, 가짜 시계): 타입마다
  신규 → 유효 ID, 같은 신청인 재접수 → 같은 ID, 그룹 전체 같은 ID, 2026 신규 → 필드 없음·마스터 미접근, 2026 레코드 수정(키 변경 포함) → 필드 없음,
  수정 키 불변 → ID·`farmerReview` 그대로·`linkGroup` 미호출, 키 변경 → 같은 ID(keep), 그룹 수정에서 늘어난 멤버도 같은 ID(토양·수질·잔류농약),
  마스터 손상·쓰기 실패 → 저장 계속·미연결·경고 1회, 잔류농약 생산자 기준(생산자≠신청인 → `producer`, 생산자 비었음 → 다른 타입 신청인과 같은 ID), 경고에 개인정보 없음.
- `heuktoram-soil-form.test.js` 확장: `farmerId`·`farmerBasis`·`farmerReview`가 있는 토양 레코드와 없는 레코드로 흙토람(`buildWorksheetData`)·공익직불제(`buildGongikWorksheetData`) 시트를 만들어 셀 값 배열이 같음.
- 변이 검증: 연결 호출 제거(타입별), 키 불변 판단 제거(항상 호출), 새 멤버 상태 복사 제거, 병합 쓰기를 통째 쓰기로, 토양 그룹 수정 연결을 confirm 앞으로, 예외 차단 제거, Firestore 삭제 규칙의 `farmerId` 조건 제거 — 각 단독 치환에서 새 시험이 죽는지.
- 명령: `npm run test:unit`, `npm run typecheck`, `npm run check:docs`, `npm run lint`(스텁). `docs/` 재빌드는 하지 않는다(테스트 봇).

## 소유자 확인 필요 (보수적으로 구현)

1. **키 불변인데 ID가 없는 경계 후 레코드**(이전 미연결·구버전 기기 입력)를 수정할 때 — 호출하지 않으므로 계속 미연결이다. 연결은 T5 「미연결 부여」로 한다. 수정 때 같이 붙이기를 원하면 바꾸기 쉽다(조건 하나).
2. **구분만 바뀐 수정**(개인↔법인, 이름·전화 그대로) — 구분도 키에 넣어 「바뀜」으로 보고 keep 판정(확인 필요 표시)을 받는다.
3. **확인 필요 결과의 화면 표시** — T3 전까지 하지 않는다. 직원은 저장 때 알 수 없다.
4. 고아 마스터(위 (c))와 동시 창 유실(위 (b))의 점검 화면 — T5/T6.

## 남은 한계

- 화면 연도 버킷과 `createdAt` 혼재(§3.6.4 (다))는 그대로 — 판정은 `createdAt`.
- e2e(Playwright, `docs/` 대상)는 `docs/` 재빌드가 필요해 테스트 봇 몫이다.

## 검증 (작성자 실행 — 승인 아님)

- `npm run test:unit`: 27파일 1,030건 통과(새 시험: `farmer-form-link.test.js` 20건, `farmer-form-wiring.test.js` 50건, 흙토람 회귀 2건). `npx tsc -b tsconfig.json` 종료 0(`farmer-form-link.js`가 브라우저·노드 두 설정에 모두 들어감을 `--listFilesOnly`로 확인). `npm run check:docs` 누락 0건. `npm run lint`는 스텁.
- 변이 22종 단독 치환 — 모두 새 시험이 죽음: 타입별 연결 호출 제거 10종(토양 신규·그룹·단건, 수질 신규·수정, 퇴비 신규·수정, 중금속, 잔류농약 신규·수정), 수정에 옛 레코드 미전달, 키 불변 판단 제거, 새 멤버 상태 복사 제거, 키 서명 약화, 병합 쓰기→통째 쓰기, 같은 ID 다른 내용 허용, 예외 차단 제거, 알림 조건 제거, Firestore 삭제의 `farmerId` 조건 제거, `batchSave` 삭제 제거, 기기 ID 미보관, 토양 그룹 수정 연결을 confirm 앞으로.
- 하지 않은 것: `docs/` 재빌드·e2e(테스트 봇), 실제 브라우저 두 탭 동시 쓰기, 실제 Firestore. 흙토람 회귀 시험은 변이 검증을 하지 않았다.
- 알려진 작은 차이: 경계 전 레코드 저장도 기기 ID(`farmerDeviceId`)는 처음 한 번 만든다 — 마스터(`farmers`)는 읽지도 쓰지도 않는다(시험).
