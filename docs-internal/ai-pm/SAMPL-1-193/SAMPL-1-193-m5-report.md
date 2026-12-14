# SAMPL-1-193 M5 결과 보고 — 중금속 신규·수정을 T3 후보 선택으로 (마지막 폼)

작성 2026-12-14 · 워크스페이스 burrfish · 브랜치 `bluesky78060/feature-farmer-id-next` · 로컬 커밋만(push·PR·태그 없음)

## 1. 커밋

| 커밋 | 내용 |
| --- | --- |
| `3431e86` | 중금속 T3 전환(`heavy-metal-script.js` +38/−8) + 시험 21건 + 계획서 「M5 중금속 — 구현 전 판단」 |
| `d7cf3e2` | 이 보고서 초판 |
| `bae7a09` | **테스트 봇 재현 결함 수정** — `this.navSubmitBtn` 대입(+5/−1) + 실제 DOM 시험 3건(§12) |
| (이 정정) | §12 추가, §3·§4·§9·§10·§11 시험 수·e2e 문구 정정 |

다른 4개 폼(토양·수질·퇴비·잔류농약)과 공용 모듈(`BaseSampleManager.js`·`farmer-form-link.js`·`farmer-link.js`·picker)은 건드리지 않았다.

시험 파일은 세 곳을 바꿨다.
- 공용 도우미 `T.heavyMetal.submit`이 `submitForm()`을 `await`하도록 했다(수질·퇴비와 같은 한 줄).
- `prepare()`에서 중금속 `autoSaveToFile`을 빈 함수로 막았다. 이유는 §4에 있다.
- 「중금속 T3」 describe를 새로 추가했다.

`docs/`는 재빌드하지 않았다.

> §2~§9의 `heavy-metal-script.js` 줄 번호는 `3431e86` 기준이다. `bae7a09`가 `:27`·`:48-49`에 3줄을 넣어 그 뒤 줄은 +3 밀렸다(§12 줄 번호는 `bae7a09` 기준).

## 2. 중금속 흐름을 읽고 정한 것 (계획서 반영: plan.md 「M5 중금속 — 구현 전 판단」)

- **단건만 있다.**
  - 한 접수가 한 레코드이고 `groupId`가 없다.
  - 그래서 스냅샷 `groupId`는 null이고, 집합 검사는 쓰지 않는다.
- **수정·신규를 한 진입점이 처리한다.**
  - 별도 수정 진입점이 없다. 그래서 직접 진입 가드는 `submitForm` 하나로 충분하다(수질 `updateSample` 같은 얇은 wrapper가 필요 없다).
  - 모달 뒤에는 `this.editingId`가 아니라 `snap.mode`로 수정과 신규를 가른다(승인 계획 §4.2 M5 행).
- **원본 사본.**
  - 옛 코드도 `{ ...existing, … }`로 새 객체를 만들었다.
  - 다만 캡처한 `editIdx`로 자리를 바꿨다. await를 넘기면 앞 행이 삭제되거나 같은 내용의 새 객체로 교체됐을 때 엉뚱한 행을 덮는다.
  - 지금은 commit 안에서 원본 `id`로 다시 찾는다.
- **번호 재검사(§1.6.1)는 넣지 않았다.**
  - 접수번호는 입력값을 그대로 쓰고, 비어 있으면 `generateNextReceptionNumber`(최댓값+1, `:582`)로 채운다. 중복 검사는 없다.
  - 수질·퇴비와 같은 판단이다. 다시 적용할 기존 규칙이 없다.
- **저장 오버라이드는 없다.**
  - `saveLogs`·`persistRecords`·`onBeforeSave`·`afterLocalSave` 모두 Base를 그대로 쓴다.
  - `onAfterSave`(`:481`)만 오버라이드돼 있고 자동 파일 저장을 부른다. Base `afterLocalSave`가 이것을 호출하므로 commit 성공 뒤 그대로 돈다.
- **입력 검증은 그대로 둔다.**
  - JS 검증(성명·연락처·장소·작물·채취일·분석항목·목적, `:308-323`)은 첫 await 앞에서 기존과 같이 돈다.
- **nav 제출 버튼(`:1038`).**
  - 오류 경계(`Promise.resolve(...).catch` → logger + 오류 토스트)만 더했다.
  - 퇴비처럼 `checkValidity()`를 넣으면 nav 경로의 검증 규칙이 바뀐다. 그래서 넣지 않았다(§8 P2).
- **`listViewStale = true` 줄은 지웠다.**
  - `saveLogsLocal()`이 같은 값을 설정한다(`BaseSampleManager.js:265`).
  - 저장이 실패하면 목록이 바뀌지 않았으므로 설정할 이유가 없다.

### 공개 wrapper·호출자 (Promise 반환)

`rg "heavyMetalManager|\.submitForm\("`로 찾은 결과는 아래가 전부다.

| 위치 | 확인 |
| --- | --- |
| `heavy-metal-script.js:2154-2155` | `window.heavyMetalManager = heavyMetalManager` — 인스턴스만 노출한다. `submitForm`을 감싸는 wrapper는 없다 |
| `BaseSampleManager.js:1075` | 폼 `submit` 리스너. 이미 `Promise.resolve(this.submitForm()).catch(...)` 경계가 있다 |
| `heavy-metal-script.js:1038` | nav 버튼. 이번에 같은 경계를 붙였다 |

반환값을 동기 값으로 쓰는 호출자는 없다.

### await 뒤 동기 구간 (코드로 확인)

- `:367-369`: 스냅샷을 첫 await 전에 잡는다. 수정이면 `'edit'`, `[existing]`, `existing.id`를, 신규면 `'new'`를 쓴다.
- `:371`: `await linkFarmerRecordsInteractive([data], existing ? [existing] : [])`가 유일한 await이다.
- `:372`: 돌아가기를 고르면 return한다. 폼과 편집 상태는 그대로 남는다.
- `:374-382`: `commitFarmerSave`가 재검증 → 적용 → `saveLogsLocal`을 동기로 처리한다.
  - 수정이면 `findIndex(String(l.id) === editId)` 자리를 교체한다.
  - 신규면 push한다.
- `:383`: 저장되지 않았으면 return한다. 안내는 commit이 한 번만 띄운다.
- `:385-394`: 성공 안내, 편집 해제, 결과 모달, `resetForm`, 목록 갱신은 모두 저장 성공 뒤에만 실행한다.

## 3. 실행 (실제 출력)

| 명령 | 결과 | 원본 출력 |
| --- | --- | --- |
| `npm run test:unit` | `Test Files 28 passed (28)` / `Tests 1333 passed \| 1 skipped (1334)` (M4 1309 → +24; 결함 수정 뒤) | scratchpad `m5f-unit.txt` (초판 1330은 `m5-unit.txt`) |
| `npm run typecheck` | `tsc -b tsconfig.json` 종료코드 0, 오류 출력 없음 | scratchpad `m5-tsc.txt` |
| `npm run check:docs` | `HTML 15개, 참조 143건` / `[OK] 누락 0건` | scratchpad `m5-docs.txt` |
| `npm run lint` | 실행하지 않았다. `package.json:19`이 `echo "No linting configured"`라 린트가 없다 | — |
| `npm run build` | 실행하지 않았다(`docs/` 재빌드 금지 — 테스트 봇 몫) | — |

scratchpad는 `/private/tmp/claude-501/-Users-leechanhee-orca-workspaces-sample-log-electron-burrfish/a82e8979-adc5-4561-af43-6e5f86c4be09/scratchpad/`이다.

## 4. 시험 (`farmer-form-wiring.test.js` 「중금속 T3」, 24건 — 초판 21 + 결함 수정 3)

| 묶음 | 건수 | 내용 |
| --- | --- | --- |
| 신규 | 8 | 이름만 일치 → 선택 → ID·별칭·결과 모달 / 돌아가기 / 입력 검증 실패는 picker 전에 끝남 / 대기 중 연도 전환 / 같은 번호 비차단 / **대기 중 다른 접수 편집 시작 → 여전히 신규(snap.mode)** / 용량 초과 / 이중 제출 |
| nav 오류 경계 | 1 | `submitForm` 거부 → 오류 토스트 1회 + logger, 처리되지 않은 거부 없음 |
| Q-c | 2 | 토양에서 만든 농가 → 중금속 접수마다 `applicant-type-unknown` 모달(2회), 기본 = 그 농가 / 중금속끼리는 모달 없음 |
| 수정 | 10 | 원본 객체·목록·저장소 대기 중 불변 + 폼 밖 필드(`mailDate`·`testResult`·`createdAt`) 보존 / **대기 중 편집 해제돼도 수정으로 저장(snap.mode)** / 돌아가기 / 내용 변경 / 대상 삭제 / 연도 / 앞 행 삭제 / 같은 내용 새 객체 → ID 재조회 / 용량 초과 / 키 불변 → 모달 없음 |

시험 환경에서 막은 것과 그 이유:
- **연락처 없는 레코드.** 중금속 폼은 연락처가 필수라 폼으로는 키 없는 레코드를 만들 수 없다. 그래서 수정 시험의 출발점(`farmerUnlinked: no-key`)은 목록에 직접 넣었다. 운영에서는 엑셀 가져오기 등 폼 밖 경로에서 생긴다.
- **자동 파일 저장.** 이제 저장이 진짜 `saveLogsLocal → afterLocalSave → onAfterSave → autoSaveToFile`을 탄다. 그런데 시험 환경에는 `SampleUtils.performAutoSave`가 없어 처리되지 않은 거부가 났다. 그래서 `prepare()`에서 `autoSaveToFile`만 빈 함수로 막았다.
- **nav 시험.** `setupTypeSpecificEvents()`를 부르고, 뒤쪽의 화면 의존 예외(주소 자동완성·엑셀 등)는 `try/catch`로 삼켰다. nav 버튼 배선은 그보다 앞(`:1038`)에 있다.

## 5. 변이 (`heavy-metal-script.js` 단독 치환, `farmer-form-wiring.test.js` 대상) — 13건 전부 KILLED

원자료: scratchpad `mut-m5.json` / `mut-m5-results.json`. 각 변이는 기준 → 변이 → 복원 순서로 돌렸다. 기준과 복원은 모두 `195 passed | 1 skipped`였다.

| 변이 | 결과 (실패 시험 수) |
| --- | --- |
| M5-1 가드 제거(직접 `_submitFormInner`) | KILLED (1) |
| M5-2 commit 갈래를 `this.editingId`로 | KILLED (2) |
| M5-3 성공 안내 갈래를 `this.editingId`로 | KILLED (2) |
| M5-4 수정: 캡처한 `editIdx` 자리로 적용 | KILLED (1) |
| M5-5 수정: 스냅샷을 `'new'`로(대상 재검증 없음) | KILLED (9) |
| M5-6 저장 실패여도 계속(`if (!saved)` 제거) | KILLED (6) |
| M5-7 돌아가기여도 `resetForm` | KILLED (2) |
| M5-8 결과 모달에 연결 전 초안 | KILLED (1) |
| M5-9 원본 필드 미보존(`...existing` 제거) | KILLED (2) |
| M5-10 old 레코드 미전달 | KILLED (1) |
| M5-11 nav 오류 경계 제거 | KILLED (13) — 처리되지 않은 거부가 같은 파일의 뒤 시험까지 실패시켜 넓게 죽는다 |
| M5-12 수정 성공 뒤 편집 해제 누락 | KILLED (1) |
| M5-13 대기 전 신규 push(초안을 목록 안에) | KILLED (13) — 대기 중 목록이 바뀌어 거의 모든 신규 경쟁 시험이 죽는다 |

M5-2와 M5-3은 이번에 새로 넣은 「대기 중 편집 시작/해제」 시험 두 건이 죽였다. 이 시험이 없으면 두 변이는 살아남는다. 퇴비 M4-2처럼 처음부터 살아남은 변이는 없었다.

## 6. Q-c — 중금속의 「구분 모름」 반복 모달: 빈도와 영향

- **언제 뜨나.**
  - 중금속 폼은 구분 선택이 필수다(`index.html:215`, 기본 「개인」). 그래서 폼 쪽 구분은 비지 않는다.
  - 반복은 구분이 빈 마스터, 즉 토양에서 처음 만든 농가가 중금속에 올 때 생긴다.
  - Enter는 별칭을 만들지 않는다. 그래서 그 신청인의 중금속 접수마다 모달이 뜬다(시험: 접수 2회 → 모달 2회).
  - 수질·퇴비·잔류농약·중금속에서 만든 농가는 구분이 채워져 있어 모달이 없다.
- **빈도.** 재지 못했다(운영 데이터 없음).
  - 중금속은 토양과 같은 필지(밭·과원)를 보는 경우가 많다. 그래서 토양 신청인과 겹치는 비율이 수질·퇴비보다 높을 수 있다. 이것은 추측이다.
  - 운영 뒤 `farmerReview.reasons`의 `applicant-type-unknown` 건수로 확인할 것을 제안한다.
- **영향.**
  - M2~M4와 같다. 접수마다 Enter 한 번이면 같은 ID로 저장된다.
  - 비용은 반복 확인 피로와 「새 농가」 오선택 위험이다.
- 모달 표시 규칙은 바꾸지 않았다.

## 7. 직접 시험하지 못한 것 / 리뷰·테스트 봇이 대신 확인할 것

**리뷰가 코드로 확인해 주길 바라는 것**
- 성공 뒤 순서(`:385-394`)는 시험이 stub 호출 여부로만 확인한다.
- `filterAndRenderLogs`가 실패 경로에서 불리지 않는 것은 시험이 보지 않는다.
- `id: this.editingId || this.generateId()`(`:345`)
  - 수정 시 초안 `id`는 `editingId` 문자열이고, 원본 `id`가 숫자이면 타입이 달라진다.
  - 옛 코드와 같은 동작이다. ID 재조회는 `String()` 비교라 영향이 없다.

**테스트 봇이 확인할 것**: §9 목록. 특히 아래 둘이다.
- 모달이 떠 있는 동안 목록의 원본 행이 그대로인지(9번)
- nav 버튼 경로(12번)

**아무도 확인하지 않은 것**
- picker resolve와 실제 `syncWithCloud` resolve의 순서를 주입하는 시험(N2 trace). 같은 내용 새 객체 교체는 목록 주입으로만 흉내 냈다.
- 실제 `autoSaveToFile`(Electron 파일 저장)이 commit 뒤 실행되는지. 시험에서는 막았다.
- 엑셀 가져오기 경로(`:1424` `saveData: () => this.saveLogs()`). T3 대상이 아니어서 바꾸지 않았다.
- 손상 마스터(held), legacy `createdAt` 없음, 2026 경계 시각의 중금속 전용 시험. 공용 경로라 M1 시험에 기댔다.

## 8. 계획 이탈 후보·판단 요청·기존 한계

| # | 내용 | 판단 요청 |
| --- | --- | --- |
| P1 | 중금속에도 접수번호 중복 검사가 원래 없어 재검사를 넣지 않았다(수질·퇴비 P1과 같다) | 중복 차단 신설은 소유자 결정. 이번 티켓에서는 넣지 않는 것을 권한다 |
| P2 | nav 제출 버튼은 기존처럼 `checkValidity` 없이 JS 검증만 탄다. JS 검증 목록에 신청인 구분(`required` select)이 없어 nav 경로에서는 구분이 비어도 통과한다(기본값 「개인」이라 실제로 비기 어렵다). 폼 submit 경로는 브라우저 검증이 먼저 돈다 | 기존 동작. 바꾸려면 별도 티켓을 권한다 |
| D1 | `listViewStale = true` 줄 제거 — `saveLogsLocal`이 설정한다 | — |

**수질·퇴비에서 확인한 기존 한계가 중금속에 있는가**
- **제출 전 일부 삭제된 그룹의 슬롯 당김:** 없다. 중금속은 단건이라 슬롯이나 index 매칭이 없다.
- **번호 중복 검사 부재:** 있다.
  - `:347`이 폼 번호를 그대로 쓰고, 비어 있을 때만 최댓값+1로 채운다(`:582`).
  - 어디서도 중복을 보지 않는다. 수정하지 않았다.
- **그 밖에 관찰한 것(수정 없음):** `onAfterSave`(`:481-483`)가 async `autoSaveToFile()`을 await·catch 없이 부른다.
  - 운영에서 `performAutoSave`가 던지면 처리되지 않은 거부가 된다.
  - T3 이전부터 `saveLogs` 경로에서 같았다.

## 9. 테스트 봇용 중금속 e2e 목록 (`npm run build` 뒤 `docs/`, `page.clock` 2027년)

1. 처음 보는 신청인을 신규 접수한다 → 모달 없음, 새 FM ID, 「접수가 등록되었습니다.」, 결과 모달, 폼 초기화.
2. 같은 이름·다른 전화로 신규 접수한다(이름만 일치) → 모달 → 후보 선택 → 저장. 같은 신청인의 다음 중금속 접수는 모달 없이 같은 ID.
3. 2와 같은 상황에서 「새 농가로 저장」 → 새 ID, 표시 없음.
4. 2와 같은 상황에서 「접수 화면으로 돌아가기」 → 저장 없음. 폼이 그대로다(분석항목 체크·목적·채취일 포함). 결과 모달 없음.
5. 2와 같은 상황에서 Esc → 저장 + 확인 표시(name-only).
6. Q-c: 토양에서 처음 접수한 신청인을 중금속에서 「개인」으로 접수한다.
   - 「구분 모름」 모달이 뜨고, 자동 농가가 기본·포커스다. Enter → 같은 ID, 표시 없음.
   - 한 번 더 중금속 접수 → 모달이 다시 뜬다(현재 설계). 횟수를 기록해 달라.
7. 중금속에서만 두 번 접수한다 → 두 번째는 모달 없음.
8. 연락처 없는 기존 접수(엑셀 가져오기 등)를 수정하며 전화를 채운다.
   - 모달 → 선택 → 그 행만 바뀐다. 우편발송일자·판정이 남아 있다. 편집이 해제된다.
9. 8의 모달이 떠 있는 동안 목록(또는 개발자 도구의 `heavyMetalManager.sampleLogs`)의 그 행이 **옛 값 그대로**인지 본다.
   - 「돌아가기」 → 목록·저장소 그대로, 편집 유지.
10. 수정 대기 중 다른 창에서 그 접수를 바꾼다.
    - 삭제 → 편집 대상 사라짐 안내.
    - 내용 변경 → 「다른 곳에서 이 접수가 바뀌었습니다」. 쓰기 없음.
11. 필수값 누락(연락처·분석항목·목적)으로 제출한다 → 기존 안내 토스트, 모달 없음.
12. 이중 클릭 제출을 상단 nav 제출 버튼과 폼 안 Enter(`requestSubmit`)로 각각 한다. 중금속 폼에는 `button[type=submit]`이 없어 nav가 유일한 제출 버튼이다(초판의 「폼 submit 버튼」은 틀린 표현이었다).
    - 모달 1회·저장 1회.
    - 모달이 떠 있는 동안 nav 제출 버튼이 disabled다(`bae7a09` 이전에는 아니었다 — §12).
    - 모달이 닫힌 뒤(후보 선택·돌아가기·Esc 모두) 포커스가 nav 제출 버튼으로 돌아온다(`document.activeElement` = `#navSubmitBtn`). 키보드만으로 Esc → 다시 Enter 제출이 이어지는지도 봐 달라.
    - 콘솔에 처리되지 않은 거부가 없다.
13. 저장 공간 가득(시료 버킷 `setItem` 실패 주입).
    - 신규: 안내 1회, 폼 그대로.
    - 수정: 목록의 원본 행 그대로, 편집 유지.
14. 키 불변 수정(작물명만 바꿈) → 모달 없음, 작물명 저장.
15. 경계 시각 접수.
    - 2026-12-31T14:59:59.999Z → 모달·farmer 필드 없음.
    - 15:00:00Z → 모달 조건이 동작한다.
16. Electron 자동 파일 저장이 켜진 상태에서 신규·수정 → 저장 뒤 자동 저장 파일이 갱신된다. 돌아가기·중단 시에는 갱신되지 않는다.

## 10. 5개 폼 전환 전체 현황

| 단계 | 대상 | 커밋 | 시험(추가) | 변이 | 리뷰 / 테스트 봇 |
| --- | --- | --- | --- | --- | --- |
| M0 공용 | picker·`prepareInteractive`/`commit`·Base 가드·스냅샷 | `0b69c66`(계획 리뷰 기록), `8338ea2` | picker 32건 + link·form-link·base 확장(m1-report §2) | 25 KILLED | 계획 리뷰 3차 APPROVED (`/private/tmp/sampl193-plan-rereview3-2976674.md`) |
| M1 잔류농약 | 신규·단건·그룹 수정 | `51b4290`, `dee79a7`, `318df2a`(리뷰 F1~F4·S1 수정) | wiring +342줄(m1-report §2) | 14 KILLED | `/private/tmp/sampl193-m1-review-dee79a7.md` |
| M1b | 구분 모름·정확 일치 여럿에도 모달 | `7983e09`, `3effc7d`, `acd8262`, `f8ce5bd` | m1-report 참조 | 14 + 2 KILLED, 1 SURVIVED(동치 변이, #16) | 계획 `/private/tmp/sampl193-plan-review-m1b-7983e09.md`, 코드 `/private/tmp/sampl193-m1b-code-review-f8ce5bd.md` |
| M1b 후속 | 모달 직후 바깥 클릭 무시 | `61b2d41`, `2021ece` | — | D1–D3 KILLED | `/private/tmp/sampl193-dblclick-review-2021ece.md` |
| picker 후속 | 단조 시계·무시 클릭 포커스 | `c343183` | +10 | E1–E5 KILLED | M2 리뷰에 포함 |
| M2 토양 | 신규·단건·그룹 수정, 번호 재검사 §1.6.1 | `f58032d`, `64fe764`, `278b6c1` | 26 | 17 KILLED | `/private/tmp/sampl193-m2-code-review-64fe764.md` APPROVED · e2e 61 |
| M3 수질 | 신규·수정(그룹) | `6c34760`, `341bea8`, `c5c0ea7` | 25 | 14 KILLED | `/private/tmp/sampl193-m3-code-review-341bea8.md` APPROVED · e2e 21 + 회귀 61 |
| M4 퇴비 | 신규·수정(단건) | `c3cdb40`, `94b282e` | 17 | 10 KILLED | `/private/tmp/sampl193-m4-code-review-94b282e.md` APPROVED · e2e 19 + 회귀 82, 결함 0 |
| **M5 중금속** | 신규·수정(단건) | `3431e86`, `d7cf3e2`, `bae7a09`(테스트 봇 결함 수정) | 24 | 13 + 3 KILLED | 테스트 봇 1차: 결함 1건(포커스·disabled) → `bae7a09` 수정, **재시험·리뷰 대기** |

- 단위 시험 총계는 M1 1166 → M5 **1333 passed / 1 skipped**이다.
- M0·M1·M1b의 정확한 추가 시험 수는 각 보고서 표를 따른다. 이 표에서 다시 세지 않았다.

## 11. SAMPL-1-193 전체를 ai-pm에 제출하기 위해 필요한 증거

`smart_workflow submit_test`의 프로젝트 STRICT 모드 여부는 확인하지 않았다. STRICT라면 build·lint·unit이 모두 pass여야 한다.

| 증거 | 상태 | 실제 출력 위치 |
| --- | --- | --- |
| build (`npm run build`) | **미실행** — 작업자는 `docs/` 재빌드 금지. 테스트 봇이 e2e 전에 돌린 출력이 필요하다 | 테스트 봇 산출물(M2~M4 e2e 실행 로그). M5 이후 최신 HEAD 기준 빌드 로그를 새로 받아야 한다 |
| lint (`npm run lint`) | 린트가 없다(`package.json:19` = `echo "No linting configured"`). STRICT라면 이 echo 출력이 제출물이 된다. 「통과」가 아니라 「없음」으로 적어야 한다 | 실행하면 한 줄 출력 |
| unit (`npm run test:unit`) | 1333 passed / 1 skipped (1334) | scratchpad `m5f-unit.txt` |
| typecheck (`npm run typecheck`) | 오류 0 | scratchpad `m5-tsc.txt` |
| check:docs | `[OK] 누락 0건` | scratchpad `m5-docs.txt`. 단, 빌드 뒤 `docs/` 기준으로 다시 돌려야 한다 |
| e2e (`npm test`, Playwright) | M2 61 · M3 21+61 · M4 19+82 통과. M5는 미실행 | 테스트 봇 보고. M5 §9 목록 실행 결과가 필요하다 |
| 변이 | 폼별 표(§10). M5 원자료 `mut-m5-results.json` | scratchpad, `/private/tmp/sampl193-*-ctx_*/` |
| 코드 리뷰 | M1~M4 리뷰 문서(§10). M5 리뷰 대기 | `/private/tmp/sampl193-*-review-*.md` |
| 리뷰 문서 원본 | `docs-internal/ai-pm/SAMPL-1-193/`(direction·plan·plan-review·design·m1~m5 report). `docs/00~03`은 빌드 뒤 `restore-ai-pm-docs`가 복원하는 파생물이다 | 저장소 |

주의할 점:
- scratchpad와 `/private/tmp`는 재부팅이나 정리 때 사라진다. 제출 전에 필요한 원본 출력은 `docs-internal/ai-pm/SAMPL-1-193/`이나 티켓 notes에 옮겨야 한다. 이 작업은 하지 않았다.
- `approve_review`는 작성자인 이 작업자가 호출하면 안 된다(self-approval 금지).

## 12. 테스트 봇 재현 결함 수정 (`bae7a09`)

**결함.**
- 증상: 모달이 닫힌 뒤 포커스가 `BODY`에 남았고, 대기 중 nav 제출 버튼이 disabled 되지 않았다(테스트 봇 e2e 2·4·12·키보드 실패).
- 원인: 중금속만 `navSubmitBtn`을 `setupTypeSpecificEvents`의 지역 const로 잡고 `this.navSubmitBtn`에 넣지 않았다.
  - Base `runGuardedSubmit`·`setSubmitBusy`·`requestSubmitFocus`(`BaseSampleManager.js:1587-1616`)는 `this.navSubmitBtn`만 본다.
  - 폼 안 `button[type=submit]`도 0개라 둘 다 아무것도 하지 않았다.
- 부모(`94b282e`)부터 있던 누락이다. 중복 저장은 `_submitting` 가드가 막고 있었다.
- 초판 §7에서 「포커스 순서는 stub 호출 여부로만 본다」고 적었는데, 실제 DOM에서 매니저 속성을 보는 시험이 없어 놓쳤다.

**수정(중금속만, Base·다른 폼 무변경).**
- 생성자에 `this.navSubmitBtn = null`(`:27`)을 둔다.
- `cacheElements`에서 `this.navSubmitBtn = document.getElementById('navSubmitBtn')`(`:49`)로 대입한다. 다른 4폼과 같은 위치·방식이다.
- nav 클릭 핸들러는 `const navSubmitBtn = this.navSubmitBtn`(`:1039`)로 같은 속성을 쓴다. 같은 DOM 요소이므로 충돌은 없다.
- `initUI`가 `cacheElements`를 먼저 부르고(`BaseSampleManager.js:879`), `setupTypeSpecificEvents`는 그 뒤(`:135`)에 돈다. 순서도 맞다.
- Base에서 편집 모드 UI(`:1827`, `:1864`)는 `this.navSubmitBtn || getElementById`로 원래 동작했다. 이제 속성 쪽을 탄다.
- `setSubmitBusy`는 `[this.navSubmitBtn, ...form 안 submit]`을 disabled로 만든다. 중금속은 nav 하나만 대상이 되고, 그것으로 충분하다(제출 경로는 nav 클릭과 폼 `submit` 이벤트뿐).
- `requestSubmitFocus`는 가드 중이면 해제 뒤로 미루고, `finally`에서 `navSubmitBtn.focus()`를 부른다. disabled 버튼에는 포커스가 가지 않으므로 미루는 설계가 맞다.

**시험(실제 DOM, 3건).**
- 실제 `index.html`처럼 폼 밖에 nav 버튼을 둔다. 폼 안에는 submit 버튼이 0개인지 단언한다.
- `initUI()` 뒤 `manager.navSubmitBtn === #navSubmitBtn`인지 본다.
- nav **클릭**으로 제출한다. 진짜 picker를 쓴다.
- 대기 중 `disabled === true`인지 본다. 두 번째 클릭을 해도 저장은 1회다.
- 후보 선택·돌아가기·Esc 각각에서 닫힌 뒤 `disabled === false`이고 `activeElement === nav`인지 본다.
- 기존 「nav 오류 경계」 시험은 `cacheElements()`를 먼저 부르도록 고쳤다. 수정 뒤에는 핸들러가 속성을 쓰기 때문이다.

**변이(원자료 scratchpad `mut-m5f.json` / `mut-m5f-results.json`, 기준·복원 `198 passed | 1 skipped`)**

| 변이 | 결과 |
| --- | --- |
| M5F-1 부모 코드 복원(속성 미대입 + 핸들러 지역 `getElementById`) — 결함 그대로 | KILLED (3) — 새 DOM 시험 3건 |
| M5F-2 `cacheElements` 대입만 제거 | KILLED (16) — 핸들러가 null을 잡아 nav 시험 전부와 경계 시험이 죽는다 |
| M5F-3 속성에 다른 버튼 대입 | KILLED (16) |

**5폼 전수 확인**: `rg "navSubmitBtn"` + `index.html`의 `type="submit"` 개수를 봤다.

| 폼 | 생성자 null | `cacheElements` 대입 | 폼 안 submit 버튼 | 판정 |
| --- | --- | --- | --- | --- |
| 토양 | `soil-script.js:116` | `:209` | 0 | 정상 |
| 수질 | `water-script.js:64` | `:101` | 0 | 정상 |
| 퇴비 | `compost-script.js:69` | `:134` | 0 | 정상 |
| 잔류농약 | `pesticide-script.js:90` | `:182` | 0 | 정상 |
| 중금속 | `heavy-metal-script.js:27` | `:49` (`bae7a09`로 추가) | 0 | 수정됨 |

다섯 폼 모두 폼 안 submit 버튼이 없다. 그래서 nav 속성이 가드의 유일한 대상이다. 같은 누락은 다른 폼에서 발견되지 않았다.

**실행**

| 명령 | 결과 |
| --- | --- |
| `npm run test:unit` | `Test Files 28 passed (28)` / `Tests 1333 passed \| 1 skipped (1334)` |
| `npm run typecheck` | 종료코드 0 |
| `npm run check:docs` | `[OK] 누락 0건` |

원본 출력은 scratchpad `m5f-unit.txt`·`m5f-tsc.txt`·`m5f-docs.txt`에 있다.

**확인하지 못한 것**
- 실제 브라우저(빌드된 `docs/`)에서의 재시험은 하지 않았다(`docs/` 재빌드 금지). 테스트 봇 e2e 2·4·12·키보드 항 재실행이 필요하다.
- jsdom의 `disabled` 버튼 클릭 억제와 포커스 동작은 실제 브라우저와 다를 수 있다.

