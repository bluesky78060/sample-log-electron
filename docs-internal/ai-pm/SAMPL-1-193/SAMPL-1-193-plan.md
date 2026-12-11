# SAMPL-1-193 계획 — 후보 선택 UI + 별칭 (잔류농약부터 폼 하나씩)

방향: `SAMPL-1-193-direction.md`. 결과 상태·사유 코드·레코드 필드는 T1 계약(`../SAMPL-1-189/SAMPL-1-189-plan.md`), 저장 접착층은 T2(`../SAMPL-1-190/SAMPL-1-190-plan.md`)를 따른다.
코드 근거는 `0366f2c`(v1.18.0)에서 다시 읽었다. 줄 번호는 구현 때 다시 확인한다.

## 0. 모달을 띄우는 조건 — 「판정이 새 농가인데 후보가 있을 때」만

T1 registry가 내는 확인 필요 결과는 두 종류다.

| 사유 | T1 판정(폼) | 후보 | 모달 | 이유 |
| --- | --- | --- | --- | --- |
| `name-only` | new + 확인 | 이름 같은 농가 | **띄움** | §3.6.3 표 「후보로 보여주고 기본값은 새 ID」 |
| `producer-name` | new + 확인 | 같은 이름 생산자 | **띄움** | §3.6.2 「직원이 고르거나 새 농가」 |
| `applicant-type-mismatch` | new + 확인 | 키 같고 구분 다른 농가 | **띄움** | §3.6.3 표 「후보로만 표시」 |
| `applicant-type-unknown` | **reuse** + 확인 | 재사용한 농가 | 띄우지 않음(기본안, 미결정 M1) | 소유자 결정 2(잇되 확인 필요). 모달 기본값 「새 농가」가 자동 재사용을 뒤집어 토양과 다른 4개 타입 ID를 다시 가른다 |
| `exact-multiple` | **reuse**(가장 이른 것), 폼은 확인 없음 | 정확 일치 여럿 | 띄우지 않음(기본안, 미결정 M1) | 기본값 「새 농가」를 누르면 중복 농가가 셋째로 늘어난다. 정리는 §3.6.5대로 T5 보고 |
| `no-match` | new, 확인 없음 | 없음 | 없음 | 정상 |
| 정확 일치 1건 | reuse | — | 없음 | 정상 |

규칙 한 줄: **모달은 T1 판정이 `new`이고 현재 마스터에 있는 후보가 1건 이상일 때만 뜬다.** 그러면 모달의 기본값(새 농가)은 언제나 자동 판정과 같고, 모달이 자동 재사용을 뒤집는 일이 없다.
목업 ③④는 정확 일치 여럿·구분 모름에도 모달을 보였다 — 소유자 확인 대상(M1)이다.

추가로 띄우지 않는 경우: 경계 전(`before`)·skipped·excluded·unlinked·held, **기존 ID가 있는 수정(keep)**, 키 불변 수정(T2가 FarmerLink를 부르지 않음). 수정 때 기존 ID를 다른 농가로 바꾸는 것은 범위 밖이다(미결정 m1).

## 1. 저장 파이프라인 — 어디에 끼우나

### 1.1 비교

| | (a) 저장 전에 선택을 받아 넘긴다 | (b) 지금처럼 새 ID로 저장한 뒤 재링크 |
| --- | --- | --- |
| 마스터 | 선택이 끝난 뒤 한 번 쓴다. 후보를 고르면 새 농가를 만들지 않는다 | 새 농가를 먼저 만든다 → 후보를 고르면 **참조 없는 농가가 남는다.** T2 병합 저장소는 추가 전용이라 지울 수 없다 |
| 시료 저장 | 한 번 | 두 번(로컬 `saveLogs` + 토양은 레코드별 Firebase, 나머지는 `batchSave`). 둘째 저장이 실패하면 레코드는 새 ID, 직원은 후보에 묶었다고 안다 |
| 그룹 저장 | 그룹 전체가 한 번의 `linkGroup` 결과로 같은 ID를 받는다(T1 계약) | 그룹 멤버를 다시 바꾸는 경로가 하나 더 생긴다 — 잔류농약·수질·토양 그룹 수정의 멤버 재생성과 겹친다 |
| 「접수 화면으로 돌아가기」 | 아무것도 쓰지 않았으므로 가능 | 이미 저장했으므로 불가 |
| 비용 | 제출 경로에 `await`가 생긴다 — 중복 제출 방지, `sampleLogs` 변경 전에 기다려야 함 | 저장 뒤 비동기라 제출 경로는 그대로 |

**고른 것: (a).** 고아 농가와 이중 저장이 생기지 않고, 그룹 전체가 한 번의 판정으로 같은 ID를 받는다는 T1·T2 불변식을 그대로 쓴다. 비용(비동기 제출)은 토양이 이미 치르고 있다(`soil-script.js` `submitForm`의 `_submitting` 가드).

### 1.2 흐름 — `FarmerFormLink.prepareForSaveInteractive(newLogs, oldLogs, ctx)` (새, async)

1. 키 불변 수정 → T2 `prepareForSave`와 같다(모달 없음).
2. **미리보기**: `FarmerLink.linkGroup(newLogs, { ...opts, store: dryStore })`. `dryStore.read`는 실제 마스터를 읽고 `write`는 아무것도 하지 않는다. T1 코드는 바꾸지 않는다. 버려지는 ID 하나를 만드는 비용뿐이다.
3. 미리보기 결과가 §0 조건(`status === 'linked'`, `created === true`, 이번 판정 사유가 `name-only`·`producer-name`·`applicant-type-mismatch` 중 하나, 후보 ≥ 1)이 아니면 2를 버리고 T2 `prepareForSave` 그대로.
4. 조건이면 `FarmerCandidatePicker.pick(...)`(§2)으로 선택을 받는다. 이 함수는 reject하지 않는다.
5. 선택이 `cancelled`(「접수 화면으로 돌아가기」)면 `null`을 돌려준다 — 호출자는 저장하지 않고 폼을 그대로 둔다. 마스터·시료 모두 무변경.
6. **확정**: `FarmerLink.linkGroup(newLogs, { ...opts, store: mergingStore, choice })` — 판정을 **다시** 한다(모달 동안 다른 창이 마스터를 바꿨을 수 있다).

### 1.3 T1 확장 — `opts.choice` (없으면 지금과 같다)

`choice`: `{ kind: 'new', confirmed: boolean }` | `{ kind: 'farmer', farmerId, confirmed: true }`. 기존 ID가 없는 그룹(§0)에만 적용한다. 기존 ID가 있으면 무시한다.

| 확정 시 판정 | choice | 결과 |
| --- | --- | --- |
| new + 후보 | `new`, confirmed | 새 ID. 이번 판정의 연결 확인 사유와 후보를 `farmerReview`에서 뺀다(직원이 확인함). 이전 사유는 남는다 |
| new + 후보 | `new`, 미확인(Esc·바깥·실패) | T2와 같다 — 새 ID + `farmerReview`(사유·후보) |
| new + 후보, 고른 ID가 **이번 판정의 후보이고 마스터에 같은 basis로 있음** | `farmer` | `farmerId` = 고른 ID, `farmerBasis` = 레코드 연결 근거. 확인 사유 제거. 별칭 추가(아래). `GroupResult.reason = 'chosen'` |
| new + 후보, 고른 ID가 후보에서 사라짐 | `farmer` | **새 ID + 확인 필요(원래 사유 유지)**, `reason = 'candidate-missing'` → 경고 토스트. 새 사유 코드는 만들지 않는다(`farmerReview` 허용 목록 불변) |
| 그 사이 reuse로 바뀜(다른 창이 정확 일치를 만듦) | 무엇이든 | 자동 판정을 따른다(정확 일치 재사용). choice 무시 |

별칭(`registry.addAlias`): 신청인 기준은 입력한 이름·전화, 생산자 기준은 생산자 이름. 이미 같은 키면 그대로(`name-only`만 실제로 별칭이 생긴다 — 생산자·구분 불일치는 키가 같다). 바뀐 농가는 `updatedAt = now`로 `store.write`. 별칭 쓰기가 실패하면 **연결은 유지**하고 경고(`alias-write-failed`, 사유·레코드 id만)만 남긴다 — 별칭은 다음 조회를 돕는 것뿐이다. 마스터의 현재 이름·전화·구분은 바꾸지 않는다(§3.6.3 5항, T1 결정 2).

### 1.4 병합 저장소 확장 — 별칭 갱신

T2 `createMergingStore.write`는 같은 ID가 다른 내용이면 던진다(T2 계획 (b)가 「별칭이 생기면 다시 정한다」고 남긴 곳).
T3 규칙: 같은 ID라도 **`aliases`와 `updatedAt`만 다르면** 다시 읽은 쪽과 합친다 — 별칭은 키 기준 합집합, `updatedAt`은 큰 값. 그 밖의 필드가 다르면 지금처럼 던진다.
별칭은 추가만 하므로 합집합이면 다른 창이 더한 별칭을 잃지 않는다. 남는 창은 T2와 같다(재읽기와 `setItem` 사이).

### 1.5 호출 지점 — 5개 폼 공통

- `BaseSampleManager.linkFarmerRecordsInteractive(newLogs, oldLogs = [])` (새, async): `prepareForSaveInteractive` 호출, 알림 토스트, `null`(취소) 전달. T2 `linkFarmerRecords`는 남긴다 — 아직 전환하지 않은 타입이 쓴다.
- 중복 제출: `BaseSampleManager`에 토양과 같은 `_submitting` 가드를 공통화한다. 폼 `submit` 핸들러는 `Promise.resolve(this.submitForm()).catch(...)`(토양 `:504` 패턴). 모달이 열린 동안 제출 버튼은 `disabled`, 모달의 「저장」은 한 번 누르면 비활성.
- **`await`는 `sampleLogs`를 바꾸기 전, 되돌릴 수 있는 확인(`confirm`) 뒤**에 둔다. 잔류농약 수정 경로는 지금 `this.sampleLogs = filter(...)` 뒤에 레코드를 만든다 → 레코드 생성을 앞으로 옮기고, `await` 뒤에 제거·추가·`persistRecords`를 한 번에 한다(사이에 다른 이벤트가 끼어 반쯤 바뀐 목록을 보지 않게).
- 타입 전환은 마일스톤마다 그 타입의 `linkFarmerRecords` 호출을 `await this.linkFarmerRecordsInteractive(...)`로 바꾸는 것뿐이다.

## 2. 공용 후보 표시 모듈 — `src/shared/farmer-candidate-picker.js` (새, `// @ts-check` IIFE, `window.FarmerCandidatePicker`)

### 2.1 공개 API

| 함수 | 입력 | 출력 |
| --- | --- | --- |
| `pick(review, ctx)` | `review`: `{ reasons, candidateIds }`(미리보기 레코드의 `farmerReview`), `ctx`: `{ basis, sampleType, input: { name, phoneNumber, producerName }, readMaster, readRecords?, document? }` | `Promise<{ choice: 'new' \| farmerId, confirmed: boolean, failed?: true } \| { cancelled: true }>`. **reject하지 않는다** — 내부 예외는 `{ choice: 'new', confirmed: false, failed: true }` |
| `buildCandidateViews(candidateIds, master, records, basis)` | 순수 함수 | `[{ id, name, phoneMasked, area, lastDate, coApplicant, counts }]` — 마스터에 없는 ID는 뺀다 |
| `maskPhone(digits)` | 숫자 문자열 | 빈 값 `(전화번호 없음)`, 4자리 이상 `***-****-` + 뒤 4자리, 1~3자리 `***` |
| `maskName(name)` | 이름 | 계획서 §5 규칙(첫 글자 + 나머지 `*`) |
| `open(model, document)` | 화면 모델 | 위 `pick`과 같은 Promise. DOM만 다룬다 |

`pick`은 `buildCandidateViews` → 후보 0건이면 모달 없이 `{ choice: 'new', confirmed: false }` → `open`.

### 2.2 후보 상세 — 출처와 노출 범위

| 항목 | 출처 | 표시 |
| --- | --- | --- |
| 이름 | 마스터 `name` | 원문(같은 이름을 고르는 화면이다) |
| 전화(신청인 기준) | 마스터 `phoneDigits` | 뒤 4자리(기본안). 별칭 번호는 보이지 않는다 |
| 지역 | 최근 레코드 주소(신청인 `address`, 생산자 `producerAddress`), 없으면 마스터 `address` | 앞 4토막(시·도 시·군·구 읍·면·동 리)까지 — 지번·상세주소는 뺀다(미결정 m2) |
| 최근 접수일 | 그 ID 레코드의 `date`(없으면 `createdAt`) 최댓값 | `YYYY-MM-DD` |
| 함께 접수한 신청인(생산자 기준만) | 가장 최근 레코드의 `name`, 생산자와 다를 때만 | `maskName` (목업 「박○○」와 같은 뜻) |
| 접수 건수(신청인 기준) | 타입별 개수 | 「접수 3건 · 토양 2, 수질 1」 |
| 농가 ID | 마스터 `id` | 원문 |

- 레코드 출처(`readRecords` 기본 구현): localStorage `^(soil|water|pesticide|compost|heavyMetal)SampleLogs_\d{4}$` 중 연도 ≥ 2026 버킷(§3.6.4 (다) — 2026 버킷에도 ID 있는 레코드가 있을 수 있다)을 `safeParseArray`와 같은 방식으로 읽고, `farmerId`가 후보 ID인 레코드만 쓴다. **`farmerId`가 있는 레코드만 쓰므로 2026 이전 기록은 후보에 나타날 수 없다**(Q13).
- 캐시 정리로 레코드가 없으면 마스터 값으로 채우고 「최근 접수 정보 없음」.
- 로그·토스트·`farmerReview`에 이름·전화·주소를 쓰지 않는다(ID·사유만). 모달은 닫힐 때 DOM에서 **제거**한다(숨기지 않는다).

### 2.3 화면·접근성 (Electron·웹 공통, 같은 DOM 코드)

- 구조: `role="dialog"`, `aria-modal="true"`, `aria-labelledby`(제목)·`aria-describedby`(「왜 물어보나요」). 후보는 `role="radiogroup"` 안의 라디오. 첫 항목은 「새 농가로 등록 (기본)」이고 처음부터 선택돼 있다.
- 클래스: 5개 타입 CSS가 이미 가진 `.modal`·`.modal-overlay`·`.modal-content`를 쓴다(5개 `*-style.css`에 있음 — 구현 때 모양 확인). 필요하면 공용 규칙만 `src/styles/`에 더한다. 모듈이 `document.body`에 만들므로 `index.html`은 바꾸지 않는 것이 목표다.
- 문자열은 **모두 `textContent`로 넣는다.** `innerHTML`을 써야 하면 본문은 `escapeHTML`, 속성은 `escapeAttr`(`escapeHTML`은 따옴표를 통과시킨다 — `sanitize.js` 주석). 후보 ID도 같은 규칙.
- 키보드: 열리면 「새 농가」 라디오에 포커스. Tab/Shift+Tab은 모달 안에서 돈다(포커스 트랩 — 첫·끝 요소에서 감기). 화살표는 라디오 기본 동작. Enter = 「저장」(현재 선택, confirmed). Esc = 새 농가 미확인으로 저장. 닫히면 포커스를 제출 버튼으로 돌린다.
- 버튼: 「접수 화면으로 돌아가기」(cancelled), 「새 농가로 저장」/「선택한 농가에 묶어서 저장」(선택에 따라 문구 변경). 바깥 클릭 = Esc와 같다(기본안).
- 저장 버튼은 한 번 누르면 비활성 — 연속 Enter로 두 번 확정되지 않게 Promise는 한 번만 resolve.
- 결과 안내(토스트, 개인정보 없음): 후보 선택 「선택한 농가(FM-…)에 묶어 저장했습니다」, 새 농가 확정 「새 농가로 저장했습니다」, 미확인 닫힘·실패 「새 농가로 저장했습니다 — 확인 필요 표시가 남습니다」.
- 목업과 다른 점: 목업은 Esc·바깥 닫힘을 「새 농가 확정(표시 없음)」으로 처리했다. 확정 규칙(작업 지시)은 「새 농가 + 확인 필요」다 — 계획은 확정 규칙을 따른다.

## 3. 장애 범위 — 어떤 경우에도 시료는 저장된다

| 경우 | 동작 | 화면 |
| --- | --- | --- |
| 미리보기·후보 조회 예외(모듈 미로드, 레코드 JSON 깨짐 등) | `failed` → 새 농가 미확인 → T2 경로와 같은 저장 | 「확인 필요 표시가 남습니다」 토스트 |
| 마스터 손상·읽기 실패 | 미리보기가 `unlinked`/`held` → 모달 없음 → T2(미연결 + 경고 1회) | T2 경고 |
| 확인 필요인데 후보 0건(후보 ID가 마스터에 없음, 손으로 지운 마스터 등) | 모달 없음, 새 농가 + 확인 필요 | 없음 |
| 모달이 그리지 못함(DOM 예외) | `failed` | 위와 같음 |
| 모달 동안 고른 후보가 사라짐 | 확정 판정이 감지 → 새 ID + 확인 필요(`candidate-missing`) | 경고 토스트 |
| 모달 동안 다른 창이 정확 일치 농가를 만듦 | 확정 판정이 재사용(자동 규칙 우선) | 없음 |
| 확정 `linkGroup` 예외 | T2와 같이 원래 레코드 저장 + 경고 | T2 경고 |
| 별칭 쓰기 실패 | 고른 ID로 연결 유지, 별칭 없음 | 없음(로그만) |
| 앱이 모달 중 닫힘 | 아무것도 쓰지 않았다 — 접수는 저장되지 않음. 직원이 다시 입력해야 한다(현재 폼 중 종료와 같다) | — |
| 경계 전 | 미리보기 `before` → 모달 없음, 마스터 미접근(T1 3행) | 없음 |

미리보기 예외와 확정 예외는 각각 `try`로 감싼다. `prepareForSaveInteractive` 자체가 던지면 `linkFarmerRecordsInteractive`가 원래 레코드를 돌려준다(T2 「예외 차단」과 같은 자리).

## 4. 마일스톤과 파일

| # | 범위 | 파일 | 완료 기준 |
| --- | --- | --- | --- |
| M0 공용 | `choice` 확장, 병합 저장소 별칭 합치기, 후보 모듈, 대화형 연결·중복 제출 가드, 타입 선언 | `farmer-link.js`, `farmer-form-link.js`, `farmer-candidate-picker.js`(새), `BaseSampleManager.js`, `types/globals.d.ts`, 5개 `*-entry.js`(import 1줄 — 쓰지 않는 타입에도 미리 넣어 번들 변경을 한 번에), 단위시험 | 단위·`tsc`·`check:docs` 통과, 변이 검증 |
| M1 잔류농약 | 신규·그룹 수정 전환, 수정 경로 `await` 위치 재배치 | `pesticide-script.js`, `tests/unit/farmer-form-wiring.test.js`, `tests/e2e/farmer-candidate-pesticide.spec.js`(새) | 아래 시험 + 변이 + 리뷰 봇·테스트 봇 통과 후 다음 타입 |
| M2 토양 | 신규·단건·그룹 수정(삭제 `confirm` 뒤). 구분 입력이 없어 `applicant-type-mismatch`는 나오지 않는다 | `soil-script.js`, 시험 | 같음 |
| M3 수질 | 신규·`updateSample` | `water-script.js`, 시험 | 같음 |
| M4 퇴비 | 신규·제자리 수정 | `compost-script.js`, 시험 | 같음 |
| M5 중금속 | 신규·수정 | `heavy-metal-script.js`, 시험 | 같음 |

- 각 마일스톤은 따로 커밋하고 리뷰·테스트 봇을 거친다. 다음 타입은 앞 타입이 통과한 뒤 시작한다.
- `docs/` 재빌드·e2e 실행은 테스트 봇 몫(실제 `network-config.js` 필요). M0이 엔트리 import를 바꾸므로 그때부터 빌드가 필요하다.
- `index.html`은 바꾸지 않는 것이 목표다. 모달 컨테이너가 필요하다고 판명되면 그 타입 마일스톤에서 추가한다.

## 5. 시험 계획

### 단위 (vitest, jsdom)

- `farmer-candidate-picker.test.js`(새): `maskPhone`(빈 값·3자리·4자리·11자리·`+82`), `maskName`(1·2·3자·영문), `buildCandidateViews`(마스터에 없는 ID 제외, 최근 레코드 고르기, 2026 버킷 포함·`farmerId` 없는 레코드 제외, 생산자 함께 신청인 마스킹, 주소 4토막), **이스케이프** — 이름·주소·ID에 `<img src=x onerror=…>`·`"><script>`를 넣고 `innerHTML`에 태그가 생기지 않음, 키보드(초기 포커스, Tab 감기, Enter 확정, Esc 미확인, 바깥 클릭), 두 번 Enter에 한 번 resolve, 닫힌 뒤 DOM 제거, 내부 예외 → `failed`(reject 없음).
- `farmer-link.test.js` 확장: `choice` 없음 = 기존 결과 동일(회귀), `new` 확정 → 이번 사유 제거·이전 사유 유지, `new` 미확인 → T2와 동일, `farmer` → 고른 ID·별칭 추가·`updatedAt`, 이미 같은 키면 별칭 무변경, 후보 아님/사라짐 → 새 ID + 사유 유지, 그 사이 reuse → choice 무시, 기존 ID 그룹에서 choice 무시, 별칭 쓰기 실패 → 연결 유지, 경고에 개인정보 없음.
- `farmer-form-link.test.js` 확장: 병합 저장소 — 별칭만 다르면 합집합·`updatedAt` 최대, 다른 창 별칭 보존, 다른 필드 다르면 던짐(T2 시험 유지). `prepareForSaveInteractive` — 모달 조건 표(§0) 각 행, 미리보기가 마스터를 쓰지 않음, 취소 → `null`·마스터 무변경, 예외 차단.
- `farmer-form-wiring.test.js` 확장(타입별 마일스톤마다): 실제 `submitForm`을 picker 스텁으로 실행 — 새 농가·후보·취소·실패 4경로, 그룹 전체 같은 ID, 취소 때 `sampleLogs`·localStorage 무변경, 중복 제출 1회만 저장, 2026 경계(`2026-12-31T14:59:59.999Z` 모달 없음·필드 없음 / `15:00:00Z` 모달).

### e2e (Playwright, `docs/` 대상, `page.clock`으로 2027년)

잔류농약(M1):
1. 생산자 없음 → 신청인 기준, 모달 없음, 다른 타입 같은 신청인과 같은 ID.
2. 생산자 = 신청인 → 같음.
3. 생산자 다름, 같은 이름 생산자 없음 → 모달 없음, 새 ID.
4. 생산자 다름, 같은 이름 생산자 있음 → 모달, 후보에 지역·최근 접수일·마스킹된 함께 신청인. 「새 농가」 확정 → 새 ID·표시 없음 / 후보 선택 → 그 ID.
5. 신청인 이름만 일치(전화 다름) → 모달 → 후보 선택 → 다음 접수에서 **새 번호로 모달 없이 정확 일치**(별칭).
6. 이름만 일치 → 「새 농가」 → 새 ID.
7. 후보 화면 실패(조회 함수를 깨뜨림) → 저장됨 + 확인 필요 표시.
8. Esc → 저장됨, 새 ID + 확인 필요. 바깥 클릭 같음. 「돌아가기」 → 저장 안 됨, 폼 값 유지.
9. 키보드만으로 Tab 순환·Enter 저장.
10. 시계 `2026-12-31T23:59 KST` → 같은 입력에도 모달 없음·`farmerId` 없음.
11. 후보 이름에 HTML 조각 → 글자 그대로 보임.

토양~중금속: 각 타입에서 4·5·8·10번에 해당하는 것(토양은 구분 없음, 수질·퇴비·중금속은 구분 불일치 1건 추가).

### 변이 검증 (마일스톤마다 단독 치환 → 새 시험이 죽어야 한다)

모달 조건에서 후보 수 검사 제거, reuse 판정에도 모달, 미리보기에 실제 저장소 사용, 취소를 새 농가로 처리, Esc를 확정으로 처리, `textContent` → `innerHTML`, 마스킹 제거, `choice.farmer`의 후보 검사 제거, 별칭 미추가, 병합 저장소 별칭 합집합 → 덮어쓰기, `await`를 `sampleLogs` 변경 뒤로, 중복 제출 가드 제거, 타입별 대화형 호출을 T2 호출로 되돌림.

명령: `npm run test:unit`, `npm run typecheck`, `npm run check:docs`, `npm run lint`(스텁).

## 6. 미결정·위험

### 소유자 결정 필요

| # | 심각도 | 내용 | 기본안(계획이 따르는 것) |
| --- | --- | --- | --- |
| D1 | — | 후보 전화 표시 | 뒤 4자리(소유자 기본안) |
| D2 | — | 적용 범위 | 5개 폼 전부, 잔류농약부터 순서대로(소유자 기본안) |
| D3 | — | 모달 닫기(Esc·바깥) | 새 농가로 저장 + **확인 필요 유지**(소유자 기본안 + 확정 규칙). 목업 문구(「표시가 남지 않습니다」)와 다르다 |
| M1 | MAJOR | 구분 모름(`applicant-type-unknown`)·정확 일치 여럿(`exact-multiple`)에도 모달을 띄울지 — 목업은 띄웠다 | **띄우지 않는다.** 띄우면 기본값 「새 농가」가 자동 재사용을 뒤집는다: 토양(구분 없음)이 다른 타입 농가와 갈리고(결정 2의 목적과 반대), 매 토양 접수마다 같은 모달이 반복된다. 여럿 일치는 중복 농가가 늘어난다 |
| m1 | MINOR | 기존 ID가 있는 수정에서 키가 바뀐 경우(keep + 확인 표시)에도 모달로 ID를 바꾸게 할지 | 범위 밖 — T2대로 keep + 표시, 정리는 T5 |
| m2 | MINOR | 후보 지역 표시 범위 | 시·도~리/동 4토막, 지번·상세 제외 |
| m3 | MINOR | 「확인함」 기록 필드(T1 미결정 6) | 새 필드 없이 `farmerReview`에서 이번 사유를 지우는 것으로 확인을 표현 |
| m4 | MINOR | 「접수 화면으로 돌아가기」 버튼 유지 | 유지(목업에 있음). 아무것도 쓰지 않는다 |
| m5 | MINOR | 구분 불일치 후보(법인 농가)를 개인 접수에 묶는 것 허용 | 허용 — 직원 판단. 마스터 구분은 바꾸지 않는다 |

### 위험

| 심각도 | 위험 | 대응 |
| --- | --- | --- |
| MAJOR | 비동기 제출로 반쯤 바뀐 `sampleLogs`가 보이거나 두 번 저장 | `await`를 변경 전에, 공통 `_submitting` 가드, wiring·e2e·변이로 고정 |
| MAJOR | 모달 실패가 접수를 막음 | `pick`은 reject하지 않음, 미리보기·확정 각각 예외 차단, 실패 e2e |
| MINOR | 미리보기와 확정 사이 마스터 변화 | 확정이 다시 판정, 후보 사라짐 → 새 ID + 표시 |
| MINOR | 별칭 동시 쓰기 유실(재읽기~쓰기 사이) | 합집합 병합, 남는 창은 T2와 같음. Firestore 별칭 병합은 T6 |
| MINOR | 대리 접수(생산자 기준)는 자동 재사용이 없어 같은 생산자가 올 때마다 모달 | §3.6.2 설계대로. 빈도는 운영 뒤 확인 |
| MINOR | 후보 화면이 동명이인의 지역·번호 뒤 4자리를 보여 줌 | 직원 전용 화면, 마스킹·DOM 제거·로그 금지 |
| MINOR | 레코드 전체 스캔 비용(모달 열 때만) | 2026 이후 버킷만, 모달 조건일 때만 |

## 7. 이번 턴에 하지 않은 것

코드·시험 작성, `docs/` 재빌드, e2e 실행, 실제 두 창 동시 쓰기 측정. 줄 번호는 `0366f2c` 기준 대략이며 구현 때 다시 읽는다.
