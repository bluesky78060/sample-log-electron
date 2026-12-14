# SAMPL-1-193 농가 ID T3 — M0(공용) + M1(잔류농약) 구현 보고

- 작업 범위: 계획(`SAMPL-1-193-plan.md`, 3차 리뷰 APPROVED)의 **M0 + M1만**. M2(토양) 이후·T4~T6은 손대지 않았다.
- 브랜치: `bluesky78060/feature-farmer-id-next`, 시작 HEAD `2976674`. **로컬 커밋만** — push·PR·태그·`docs/` 재빌드 없음.
- 손대지 않은 것: `package-lock.json`·`.omc/`의 기존 변경, `network-config.js`(없음, 만들지 않음).
- **자기 승인 없음.** 코드 리뷰·e2e는 리뷰 봇·테스트 봇 몫이다.

## 1. 커밋

| 순서 | SHA | 내용 |
| --- | --- | --- |
| 문서 | `0b69c66` | `SAMPL-1-193-plan-review.md` 기록(3라운드·3차 APPROVED) + 계획에 N1(§1.7·§5)·N2(§4.2·§5)·S2(§1.2·§5) 반영 |
| M0 | `8338ea2` | 후보 선택 모듈, 준비(async)/확정(동기) 분리, `decision`·`choice`, 별칭 병합 저장소, 저장·가드 헬퍼 |
| M1 | `51b4290` | 잔류농약 신규·단건 수정·그룹 수정을 `Prepared`/`commit`으로 전환 |
| 보고 | (이 파일 커밋) | 이 보고서 |

## 2. 수정 파일 (`git diff --stat 2976674..51b4290`, docs-internal 제외)

| 파일 | 변경 | 마일스톤 |
| --- | --- | --- |
| `src/shared/farmer-candidate-picker.js` | +273 (새, `// @ts-check` IIFE) | M0 |
| `src/shared/farmer-form-link.js` | +246/− | M0 |
| `src/shared/farmer-link.js` | +142/− | M0 |
| `src/shared/BaseSampleManager.js` | +190/− | M0 |
| `src/style.css` | +37 (`.farmer-candidate-*`) | M0 |
| `src/{soil,water,compost,heavy-metal,pesticide}/*-entry.js` | 각 +1 (picker import) | M0 |
| `types/globals.d.ts` | +4 (`FarmerCandidatePicker`) | M0 |
| `src/pesticide/pesticide-script.js` | +40/− | M1 |
| `tests/unit/farmer-candidate-picker.test.js` | +229 (새, 32건) | M0 |
| `tests/unit/farmer-link.test.js` | +182 | M0 |
| `tests/unit/farmer-form-link.test.js` | +297 | M0 |
| `tests/unit/base-manager.test.js` | +101 | M0 |
| `tests/unit/farmer-form-wiring.test.js` | +342 | M1 |

합계 17 파일, +2031 / −57.

### 구현 요지

- **`farmer-link.js`** — `opts.choice`(§1.4 표: chosen / confirmed / missing / inherit), `decision`(현재 후보만), 증거 승계, `writeAlias`(실패해도 연결 유지 + `alias: 'failed'`), `MASTER_CONFLICT` 이름의 충돌 오류.
- **`farmer-form-link.js`** — `prepareInteractive`(미리보기는 건조 저장소, 마스터·시료 무쓰기, 취소 → `null`), `Prepared.commit({validate, apply})`(동기, 진입 즉시 소비 — S2), `createMergingStore`(§1.8 별칭 합집합·updatedAt 규칙·합친 결과 검증), `noticeFor`, `saveFailureNotice`(영수증 기반, 재시도 자동 연결을 약속하지 않음 — N1).
- **`farmer-candidate-picker.js`** — `textContent`만 사용, 이름·전화 마스킹, `regionOf`(읍면동까지, 번지·도로명 숫자 미노출), Tab 가두기·Enter·Esc·바깥·돌아가기, 한 번만 resolve, DOM 제거·포커스 복귀, `pick`은 reject하지 않음(실패 → `failed`).
- **`BaseSampleManager.js`** — `saveLogs`를 동기 `saveLogsLocal`(boolean 영수증) + `afterLocalSave`로 분리, `captureSaveSnapshot`/`validateSnapshot`(year-changed·target-missing·target-changed), `commitFarmerSave`(로컬 실패 시 목록 복원·안내 1회), `runGuardedSubmit`(가드 + `finally` 해제·버튼 비활성), 제출 오류 경계.
- **`pesticide-script.js`** — `submitForm`이 `runGuardedSubmit`을 거친다. 수정 경로의 `filter`를 `await` 뒤 `apply` 안으로 옮겼고(초안은 목록 밖), 대상은 캡처 인덱스가 아니라 ID로 다시 찾는다.

## 3. 실행 명령과 결과 (M1 커밋 시점, 실제 출력)

| 명령 | 결과 |
| --- | --- |
| `npm run test:unit` | **1166 passed, 1 skipped** (skip은 기존 토양 `skipIf`) |
| `npx tsc -b` (= `npm run typecheck`) | exit 0 |
| `npm run check:docs` | `[OK]` 누락 0건 |
| `npm run lint` | 스텁("No linting configured") — 검사 없음 |
| 변이 검증 스크립트(scratchpad `mutate.py`, 단독 치환 → 관련 시험 실행 → 원복) | M0 25/25 KILLED, M1 14/14 KILLED (아래 표) |
| picker 단독 스모크(Chromium, Playwright MCP — `picker-smoke.cjs` 하네스 페이지) | 통과 (§5) |

## 4. 변이 검증 표

### M0 (25건, 전부 KILLED)

| 변이 | 결과 | 죽인 시험(대표) |
| --- | --- | --- |
| 모달 조건: 화면 후보 수 검사 제거 | KILLED | 화면 후보 0건이면 모달 없이 새 농가 미확인 |
| reuse 판정에도 모달 | KILLED | applicant-type-unknown / exact-multiple → 모달 없음 |
| 미리보기에 실제 저장소 | KILLED | name-only·applicant-type-mismatch → 모달(12건 실패) |
| 취소를 새 농가로 | KILLED | 돌아가기 → null, 마스터·시료 쓰기 0회 |
| Esc를 확정으로 | KILLED | Esc·바깥 = 새 농가 미확인 |
| `textContent` → `innerHTML` | KILLED | HTML 조각은 글자 그대로 |
| 마스킹 제거 | KILLED | 전화 마스킹 경계 / 함께 신청인 마스킹 |
| `regionOf`를 앞 4토막 절단으로 | KILLED | 번지·도로명 건물번호 미노출(9건) |
| 현재·과거 후보 분리 제거(T1 decision에 합집합) | KILLED | decision은 이번 판정의 후보만 |
| 현재·과거 후보 분리 제거(증거에 prior 합침) | KILLED | 현재 후보만 화면으로, 과거는 prior |
| 증거 승계 제거 | KILLED | 마지막 후보 사라짐 → 승계 + candidate-missing |
| 최신 후보 검사 제거 | KILLED | 고른 후보가 확정 전에 사라짐 |
| 별칭 미추가 | KILLED | 후보 선택 → 별칭 추가·updatedAt |
| 별칭 합집합 → 덮어쓰기 | KILLED | 두 창이 서로 다른 별칭 추가 → 둘 다 남음 |
| 합친 결과 검증 제거 | KILLED | 합친 결과가 검증 실패 → 던짐·무변경 |
| updatedAt NaN 처리 없이 직접 `>` | KILLED | updatedAt 없음·불량(S1) |
| 검증을 확정 뒤로 | KILLED | validate 실패 → 무쓰기 중단 |
| consumed를 훅 뒤에 설정(S2) | KILLED | validate 예외 뒤 재호출 / 훅 안 동기 재진입이 던짐 |
| 선택 종류만 보고 기록됨(영수증) | KILLED | 별칭 쓰기 실패 → aliasFailed |
| `noticeFor`가 실패 종류 무시 | KILLED | UI 실패 → 「후보 화면을 열지 못해」 |
| 중복 제출 가드 제거 | KILLED | runGuardedSubmit 재호출 무시 |
| `finally` 해제 제거 | KILLED | 예외에도 가드·버튼 해제 |
| 저장 실패에서 메모리 목록 미복원 | KILLED | 로컬 저장 실패 → 목록 복원 |
| `saveLogsLocal` 대신 async `saveLogs` 반환을 동기 검사 | KILLED | 로컬 저장 실패 → 목록 복원·안내 1회 |
| 스냅샷 검증 제거 | KILLED | 재검증 실패 → 쓰기 없음 + 안내 |

### M1 (14건, 전부 KILLED)

| 변이 | 결과 | 죽인 시험(대표) |
| --- | --- | --- |
| 타입별 대화형 호출을 T2 호출로 되돌림(신규) | KILLED | 같은 이름 생산자 있음 → 모달 |
| 타입별 대화형 호출을 T2 호출로 되돌림(수정) | KILLED | 그룹 멤버 삭제 / 같은 ID 내용 변경 |
| `await`를 목록 변경 뒤로(filter를 대기 전에) | KILLED | 수정 키 불변 → linkGroup 미호출 등 11건 |
| 인덱스 ID 재조회 제거(캡처 인덱스 사용) | KILLED | 앞쪽 다른 행이 지워져도 대상을 ID로 재조회 |
| 확정과 적용 사이 Promise(준비 단계에서 확정) | KILLED | R1 경쟁 무쓰기 중단 |
| 검증을 확정 뒤로(배선) | KILLED | R1 경쟁 무쓰기 중단 |
| 스냅샷 검증 제거(배선) | KILLED | R1 경쟁 무쓰기 중단 |
| 잔류농약 가드 제거 | KILLED | 이중 제출 — picker 1회·저장 1회 |
| 저장 실패에서 성공 토스트·폼 초기화(신규) | KILLED | N1 same/unknown — 폼 보존 |
| 저장 실패에서 메모리 목록 미복원(배선) | KILLED | N1 — 시료 없음 |
| `saveLogsLocal` 대신 async `saveLogs`(배선) | KILLED | 이중 제출 / N1 |
| 선택 종류만 보고 기록됨(배선) | KILLED | 별칭 실패 × 용량 초과 → 「모두 기록되지 않았습니다」 |
| N1: aliasAdded면 재시도 자동 연결 약속 | KILLED | aliasAdded라도 자동 연결을 약속하지 않는다 |
| 저장 후 훅 실패를 저장 실패로 | KILLED* | 저장 후 훅(sessionStorage) 실패는 저장 성공 |

\* 처음엔 **SURVIVED**. jsdom의 `Storage` 인스턴스에 `vi.spyOn(sessionStorage, 'setItem')`이 걸리지 않아 훅이 실제로 실패하지 않았다. `Storage.prototype`에 걸고 「훅이 실제로 던졌다」를 단언하도록 시험을 고친 뒤 KILLED.

계획 §5 변이 목록 중 **「토양 번호 재검사 제거·신규에만 남김」은 M2 몫**이라 이번에 없다.

## 5. e2e

**전체 앱 e2e는 실행하지 못했다.** `docs/` 대상인데 `docs/` 재빌드가 금지이고, 실행에 필요한 `network-config.js`는 없으며 만들지 않는다.

대신 실행한 것: **picker 단독 스모크** — 빌드 없이 `src/style.css` + `farmer-candidate-picker.js`만 올린 하네스 페이지를 Chromium(Playwright MCP)에서 확인.
- 초기 포커스는 「새 농가」. Tab 순환은 돌아가기 → 확인 → 새 농가.
- 방향키로 후보를 고르면 확인 버튼 라벨이 바뀐다. Enter로 확정한다.
- 확정 뒤 DOM이 제거되고 포커스가 돌아온다.
- Esc·바깥 클릭은 새 농가 미확인으로 끝난다(M1 시점. M1b부터는 `auto` 미확인 — §8).
- 후보 이름의 `<b>` 조각은 글자 그대로 표시된다.
- 스크린샷: scratchpad의 `picker-smoke.png`. 첫 캡처는 `modalIn` 애니메이션 중이라 흐려서 600ms 뒤에 다시 찍었다.

### 테스트 봇에 맡길 목록 (`npm run build` 뒤 `docs/` 대상, `page.clock`으로 2027년) — M1b·M1 리뷰 수정 반영(acd8262 기준)

(a) 이름만 일치·생산자 이름·구분 다름 — 기본 새 농가:
1. 생산자 없음 → 신청인 기준, 모달 없음, 다른 타입의 같은 신청인과 같은 ID.
2. 생산자 = 신청인 → 같음.
3. 생산자가 다르고 같은 이름의 생산자가 없음 → 모달 없음, 새 ID.
4. 생산자가 다르고 같은 이름의 생산자가 있음 → 모달, 처음 선택 「새 농가로 등록 (기본)」.
   - 후보 화면: 지역(숫자 없음), 최근 접수일, 마스킹된 함께 신청인. 「자동 연결」 태그·구분 관계 표시 없음.
   - 「새 농가」 → 새 ID, 이번 표시 없음. 후보 선택 → 그 ID.
5. 신청인 이름만 일치 → 모달 → 후보 선택 → 다음 접수에서 새 번호로 모달 없이 정확 일치(별칭).
6. 이름만 일치 → 「새 농가」 → 새 ID.
7. 후보 화면 실패(picker를 깨뜨림): 이름만 일치 → 새 ID + 확인 표시 + 「…새 농가로 저장했습니다」 / 구분 모름 → **자동 농가** + 확인 표시 + 「…자동 연결된 농가로 저장했습니다」.
8. Esc·바깥: (a)는 새 ID + 확인 표시, (b)(c)는 **자동 농가** + 확인 표시. 「돌아가기」 → 저장 안 됨, 폼 값 유지. 어느 경우든 닫힌 뒤 **포커스가 활성화된 제출 버튼**에 있다(M1 리뷰 F2).
9. 키보드만으로 Tab 순환·Enter 저장. 처음 포커스는 처음 선택된 항목((a) 새 농가, (b)(c) 자동 농가).
10. 시계 KST 2026-12-31 23:59 → 모달 없음, `farmerId` 없음, 마스터 무접근(구분 모름 농가가 있어도).
11. 후보 이름에 HTML 조각 → 글자 그대로.
12. 모달 대기 중 그룹 수정 대상 멤버를 다른 경로로 삭제(동기화) → 저장 중단 안내, 목록·마스터 불변.

M1b (b) 구분 모름·(c) 정확 일치 여럿 — 기본 자동 연결 농가:
13. 신청인 구분 모름(같은 이름·전화 농가의 구분이 비어 있음, 폼은 개인) → 모달, 그 농가가 맨 위·처음 선택, 「자동 연결 · 가장 먼저 등록 (기본)」 태그와 「구분 모름」. Enter → 같은 ID, 확인 표시 없음.
14. 같은 상황에서 Esc·바깥 → 같은 ID + 「applicant-type-unknown」 표시. 「새 농가」 → 새 ID(마스터 2건).
15. 정확 일치 여럿(같은 이름·전화·구분 2건) → 모달, 가장 먼저 등록된 농가가 처음 선택. 다른 후보 선택 → 그 ID. Esc → 가장 이른 농가 + 「exact-multiple」 표시.
16. 같은 신청인을 다시 접수 → 모달이 다시 뜬다(Q-c, 의도된 동작, 별칭 없음).
17. 구분 다른 농가가 먼저 등록된 구분 모름(법인 X가 먼저, 구분 없음 B가 뒤) → 자동 농가는 B(목록 맨 위), X에는 「구분 다름」.

단위에서만 검증된 것(실제 앱 확인 필요):
18. 이름만 일치 후보 선택 × localStorage 용량 초과 → 재시도 자동 연결을 약속하지 않음. 재시도 때 같은 구분은 모달 없이 재사용, 구분 없음은 **(M1b) 모달 재표시**, 다른 구분은 다시 고른다.
19. 별칭 쓰기 실패 × 용량 초과 → 「모두 기록되지 않았습니다」, 별칭 경고는 따로 내지 않는다.
20. 용량 초과가 아닌 저장 실패(접근 차단) → 「접수를 저장하지 못했습니다… 저장소 접근 상태를 확인한 뒤…」, 「공간」 문구 없음(F4).
21. 1행 그룹 수정 대기 중 동기화로 같은 groupId 행이 추가됨 → 저장 중단, 별칭·마스터·시료 쓰기 없음, 폼·편집 상태 유지(F1).
22. 수정 대기 중 다른 창에서 연도 전환·대상 삭제 → 해당 중단 안내, 폼 보존.
23. 이중 클릭 제출 → 모달 1회, 저장 1회. **61b2d41부터**: 둘째 클릭이 열린 지 450ms 안에 오버레이에 닿으면 무시되어 모달이 남는다(직원이 후보를 보고 고른다). 450ms 뒤 바깥 클릭은 Esc와 같다. **후속 2부터**: 무시된 클릭 뒤에도 `document.activeElement`가 모달 안에 있고 Esc로 닫힌다(60·150·300ms).
24. 실제 Electron(`npm start`)에서 모달 표시·다크모드 대비(스타일은 `src/style.css` 공용 규칙만 확인됨).

## 6. 계획 이탈 후보·미결

| # | 내용 | 처리 |
| --- | --- | --- |
| 1 | 모달 CSS를 타입별 CSS가 아니라 공용 `src/style.css`에 두었다(`.farmer-candidate-*` 5규칙, 기존 `.modal` 계열 재사용). 과제 문구의 「pesticide index markup」은 만들지 않았다 — picker가 DOM을 스스로 만들기 때문(계획 §2.4 목표와 일치). | 최소. 리뷰 판단 요청 |
| 2 | 서명이 맞지 않는 `choice`를 「쓰지 않음」 대신 `candidate-missing`(승계 + 안내)으로 처리했다. | **318df2a에서 `choice-stale`로 분리**(§8) |
| 3 | 별칭 쓰기 실패 토스트 문구를 새로 만들었다. §3 표에 이 행이 없다. 새 사유 코드는 만들지 않았다. | 문구만 추가 |
| 4 | 사유가 바뀐 상태에서 고른 후보는 증거를 승계한다(§1.4 전이 행의 해석). | 확인 요청 |
| 5 | `passThroughPrepared`의 안내 문구가 Base에 따로 있다(`FARMER_LINK_FAILED_NOTICE`). 같은 사실이 두 곳에 있다. | 후속 정리 후보 |
| 6 | 토양의 `saveLogsLocal` override(토양 고유 저장 경로)는 M2로 미뤘다. M1 시점의 토양은 기존 동작 그대로다. | M2 |
| 7 | `notifyEditTargetMissing`은 기존 동작을 유지한다(편집 모드를 풀지 않음). | 변경 안 함 |
| 8 | 용량 초과가 아닌 `saveLogsLocal` 예외도 용량 초과와 같은 저장 실패 문구를 쓴다. | **318df2a에서 수정**(F4, §8) |
| 9 | 기존 T2 시험 「마스터 손상 → 경고 토스트 1회」가 전체 실행 약 17회 중 1회 실패했고 재현되지 않았다. 추정 원인은 무작위 UUID가 개인정보 정규식 `/1234\|5678/`에 걸리는 것이다(이번 변경 이전부터 있던 시험). | **318df2a에서 수정** — 1234 포함 UUID로 결정적 재현(§8) |
| 10 | `docs/` 미재빌드. M0부터 엔트리 import가 바뀌었으므로 배포 전 빌드가 필요하다. | 테스트 봇 몫 |
| 11 | 코드 리뷰(code-reviewer·codex 독립 레인·적대적 검증)는 하지 않았다. 자기 승인 금지. | 리뷰 봇 몫 |

## 7. M1b 결정 반영으로 바뀌는 것 (2026-12-14, 문서만 — 코드 전)

소유자 결정(item 27 「띄움(목업대로)」)으로 계획서 §0이 개정됐다. 이 보고서의 M0·M1 결과(커밋·명령·변이)는 그 시점 사실로 남기고, 아래는 **M1b 코드 뒤 다시 쓴다**.

- §4 M0 변이 「reuse 판정에도 모달」(KILLED)은 뜻이 뒤집혀 무효. M1b 변이 목록은 계획서 §5 「M1b 변이」.
- §5 e2e 목록: 4·5·7·8·9는 (a) 사유라 기대값 불변. 계획서 §5 e2e 13~16(구분 모름·정확 일치 여럿·재접수 반복)을 더하고, 7(picker 실패)·8(Esc)에 (b)(c) 기대값(자동 농가 + 확인 표시)을 추가한다. 17건 전체 개정은 M1b 코드 커밋 때.
- §6 이탈 후보 2(서명 불일치 → `candidate-missing`)·4(사유 전이 승계)는 reuse 미리보기 표(계획서 §1.4 둘째 표)에도 같은 방식으로 적용된다.

## 8. M1 리뷰 수정 + M1b 구현 결과 (2026-12-14)

### 커밋

| 단계 | SHA | 내용 |
| --- | --- | --- |
| A | `3effc7d` | 계획 검토(7983e09 APPROVED) N1·N2·S1 반영, Q-M1b 「기본 선택 확정, Q-a/b/c 제안대로」 |
| B | `318df2a` | M1 코드 리뷰(dee79a7 CHANGES_REQUESTED) F1~F4·S1 수정 |
| C | `acd8262` | M1b 코드 — 공용 모달 조건·기본 선택·Esc 의미·잔류농약 |
| 보고 | (이 문서 커밋) | 이 절과 §5 e2e 목록 |

각 단계 끝에 실행(실제 출력):

| 단계 | `npm run test:unit` | `npm run typecheck` | `npm run check:docs` |
| --- | --- | --- | --- |
| A | 28파일, 1166 passed / 1 skipped | `tsc -b` 오류 없음 | HTML 15, 참조 143, 누락 0 |
| B | 1181 passed / 1 skipped | 오류 없음 | 누락 0 |
| C | 1224 passed / 1 skipped | 오류 없음 | 누락 0 |

### M1 리뷰 지적별 처리

| 지적 | 처리 | 시험·검증 |
| --- | --- | --- |
| F1 MAJOR — 1행 그룹 집합 검사 누락 | `validateSnapshot`이 모드가 아니라 `snap.groupId`로 집합을 본다. groupId 없는 옛 단건은 그대로 | 1행 그룹 멤버 증가·대상 내용 변경 → 중단, 앞 행 끼어듦 → ID로 저장, 옛 단건 경계, **실제 `syncWithCloud`로 리뷰 D01을 뒤집은 시험**(별칭·master·시료 쓰기 0, 폼·편집 보존) |
| F2 MINOR — disabled 버튼 포커스 실패 | picker의 `returnFocus`를 Base `requestSubmitFocus`로 — 가드 중이면 해제 뒤 `runGuardedSubmit` finally에서 포커스 | 실제 disabled 제출 버튼 + 실제 picker로 돌아가기·Esc·후보 저장·저장 실패(용량) 4경우 |
| F3 MINOR — 다른 realm spy / UUID 오탐 | spy를 `Object.getPrototypeOf(sessionStorage)`에 걸고 `mock.contexts`에 sessionStorage가 있음을 단언(약화 없음). PII 검사는 전화 전체 패턴 + 경고 객체의 name/phone/key/address 필드 부재로(3파일) | 1234가 든 결정적 UUID 주입: 옛 시험 5/5 실패, 새 시험 5/5 통과. 이 환경에서는 옛 spy도 통과했음(리뷰 환경의 realm 차이는 재현 못 함) — 실제 prototype 방식은 두 환경 모두에서 맞다 |
| F4 MINOR — 비quota에도 공간 부족 안내 | apply가 `quota`를 돌려주고 Prepared가 `localQuota`로 넘김. `saveFailureNotice(receipt, quota)` — 용량 초과가 아니면 「접수를 저장하지 못했습니다… 저장소 접근 상태를 확인한 뒤…」 | 리뷰 D04(SecurityError)를 뒤집은 wiring 시험, 영수증×quota 표 |
| S1 SUGGESTION — 서명 불일치 | `choice-stale`로 분리: 고른 ID가 아직 후보여도 쓰지 않고 자동 판정 + 현재 사유 + 증거 승계, 전용 경고. 계획 §1.4에 예외 명시 | farmer-link 시험(옛 candidate-missing 기대를 교체), noticeFor |

B 변이(제품 코드 단독 치환, baseline → mutant → restored):

| 변이 | 결과 |
| --- | --- |
| F1 집합 검사를 group-edit 모드에만 | KILLED (2 failed) |
| F2a 해제 뒤 포커스 복귀 제거 | KILLED (4) |
| F2b 가드 중에도 바로 focus | KILLED (4) |
| F4a `quota = true` 대입 | **SURVIVED — 동등 변이**(예외가 나면 그 줄까지 가지 않는다). F4a′로 대체 |
| F4a′ catch에서 quota = true | KILLED (1) |
| F4b 안내가 quota 무시 | KILLED (4) |
| F4c localQuota 전달 누락 | KILLED (2) |
| S1 서명 검사 제거 | KILLED (1) |

### M1b 변이 (계획 §5 14건 + 추가 2건, 제품 코드에서 하나씩, 4개 시험 파일 371건 대상)

| # | 변이(파일) | 결과 |
| --- | --- | --- |
| 1 | (b) 구분 모름 조건 제거 (form-link) | KILLED (11) |
| 2 | (c) 정확 일치 여럿 조건 제거 (form-link) | KILLED (5) |
| 3 | (c) 화면 최소 2 → 1 (picker) | KILLED (1) |
| 4 | reuse/exact에도 모달 (form-link) | KILLED (5) |
| 5 | keep에도 모달 (form-link) | KILLED (1) |
| 6 | 기본 선택 항상 새 농가 (picker) | KILLED (3) |
| 7 | 기본 = candidateIds[0] (form-link) — 더 이른 법인 X fixture | KILLED (2) |
| 8 | Esc = 「새 농가 미확인」 (picker) | KILLED (4, picker 단위) |
| 9 | Esc = 실제 농가 확인 (picker) | KILLED (4) |
| 10 | reuse 미리보기의 farmer 선택 무시 (link) | KILLED (12) |
| 11 | 자동 농가 확인에서 이번 사유 유지 (link) | KILLED (2) |
| 12 | auto에서 증거 승계 제거 (link) | KILLED (6) |
| 13 | 고른 후보 소실 시 새 ID (link) | KILLED (2) |
| 14 | `addAlias` 같은 키·별칭 키 무변경 검사 건너뜀 (registry) | KILLED (8) |
| 15 | (추가) reuse에서 「새 농가」 확인 무시 (link) | KILLED (3) |
| 16 | (추가) FFL의 「새 농가 미확인 → auto」 변환 제거 | **SURVIVED — 동등 변이.** T1 `applyChoice`도 미확인 `new`를 자동 판정으로 처리한다(이중 방어). 8번의 종단 효과가 없는 이유이기도 하다 |

실행: scratchpad의 `mutate.py`(파일 한 곳 치환 → 지정 vitest → 복원 → 재실행). 결과 JSON은 같은 곳 `mut-b-results*.json`·`mut-c-results.json`. 계획 검토 봇의 모델 변이 수치(13/14)를 옮겨 적지 않았다 — 위 표는 모두 이번 제품 코드 실행이다.

### 계획 이탈 후보·판단 요청

| # | 내용 | 판단 요청 |
| --- | --- | --- |
| M1b-1 | 증거·decision에 `typeRelations`(후보별 같음/모름/다름)를 더했다 — 계획 §1.3은 `action`·`autoId`만 적었다. 화면 표시용이며 T1 검증 대상 아님 | 허용 여부 |
| M1b-2 | picker가 (b)(c)에서 **자동 농가가 화면 후보에 없으면** 모달 없이 `auto`로 끝낸다(기본을 새 농가로 띄우면 Enter가 농가를 쪼갠다). 계획에 없던 조건 | 허용 여부 |
| M1b-3 | (b)(c) 화면은 「새 농가로 등록」을 목록 **맨 아래**에 둔다((a)는 맨 위 그대로) | UI 확인 |
| M1b-4 | 미확인 `new`(옛 picker 응답)를 모든 층에서 `auto`로 취급. `'new'`는 confirmed일 때만 | — |
| M1b-5 | 잔류농약 폼은 빈 구분을 '개인'으로 저장한다 — 「폼 구분 없음·마스터 개인」 구분 모름은 이 폼에서 생기지 않는다(시험에서 제외, 마스터 구분 없음만) | — |
| M1b-6 | 미리보기 new → 확정 reuse(자동 우선) 때 picker 실패였다면 이제 「…자동 연결된 농가로 저장했습니다」 안내가 뜬다(전에는 없음) | 문구 확인 |
| Q | Q-a(확인 시 구분 모름 제거)·Q-b(Esc 시 exact-multiple 표시)·Q-c(재접수 모달 반복)는 **소유자 개별 확인 안 받음** — 계획 제안대로 구현 | 소유자 |

### 못 한 것

- 전체 앱 e2e(위 1~24), `docs/` 재빌드, 실제 Electron·브라우저 확인 — 테스트 봇 몫.
- 독립 코드 리뷰(다른 모델 레인·적대적 검증) — 자기 승인 없음, 리뷰 봇 몫.
- 토양~중금속 4폼 M1b 반영은 M2 이후 범위(이번은 공용 + 잔류농약).

### M1b 후속 (2026-12-14, `61b2d41`)

테스트 봇(f8ce5bd, e2e 33건 통과·결함 0)의 관찰 1건과 2차 코드 리뷰(APPROVED)의 S1′을 처리했다.

| 항목 | 처리 |
| --- | --- |
| 더블클릭 관찰 — 둘째 클릭이 막 열린 오버레이에 닿아 「바깥 = Esc」로 저장(modalCount=0, pick 1회, 새 ID + name-only 표시) | picker가 열린 뒤 `OUTSIDE_CLICK_GRACE_MS` = 450ms 동안 오버레이 클릭을 무시한다. Esc·Enter·돌아가기·확인 버튼은 즉시 동작. 창이 지난 바깥 클릭은 기존 의미(auto 미확인 + 확인 필요) |
| S1′ — 미리보기 new → 확정 reuse는 stale 서명이어도 choice-stale 없이 자동 재사용 | 코드 변경 없음. 계획서 §1.4 「서명」 문단에 예외를 명시 |

실행(실제 출력): `npm run test:unit` 1231 passed / 1 skipped, `npm run typecheck` 오류 없음, `npm run check:docs` 누락 0.
시험: 상수 범위(400~500), 열린 직후·449ms 클릭 무시 → 450ms 뒤 클릭 = auto, Esc·돌아가기·확인·Enter 즉시, 자동 재사용 화면에서도 무시. 가짜 시계(`vi.useFakeTimers({ toFake: ['Date'] })`).

변이(제품 코드 단독 치환, picker·wiring 시험 154건 대상):

| 변이 | 결과 |
| --- | --- |
| D1 무시 창 제거 | KILLED (2) |
| D2 무시 창을 Esc에도 적용 | KILLED (14) |
| D3 무시 창을 확인 버튼에도 적용 | KILLED (5) |

못 한 것: 실제 브라우저에서 더블클릭(delay 60ms) 재현·확인 — `docs/` 재빌드 금지라 테스트 봇 몫(위 23번).

### M1b 후속 2 (2026-12-14, 커밋은 아래 「커밋」 줄)

| 항목 | 처리 |
| --- | --- |
| 리뷰 M1 — 무시 창을 `Date.now()`로 재서 시스템 시각 보정(+1000ms/−1시간)에 어긋남 | 열림 시각·경과를 `performance.now()`(단조)로 잰다. 타이머는 만들지 않았다 |
| 테스트 봇 관찰 — 무시된 오버레이 클릭이 포커스를 BODY로 빼 Esc가 먹지 않음(60·150·300ms) | 무시 구간에는 오버레이 `mousedown`의 기본 동작을 취소하고, 그래도 포커스가 모달 밖이면 무시한 클릭 뒤 선택된 라디오로 되돌린다. 창이 지난 뒤의 바깥 클릭(= Esc)과 Tab 순환은 그대로 |

시험(추가 10건): 리뷰 재현 2건(60ms 경과 + 벽시계 +1000ms → 남음, 500ms 경과 + 벽시계 −1시간 → 닫힘. 경과는 `advanceTimersByTime`, 보정은 `setSystemTime`, `toFake: ['Date', 'performance']`). 무시 구간 mousedown 취소(60·150·300ms), 창 뒤 mousedown은 그대로 둠, BODY로 빠진 포커스가 무시 클릭 뒤 라디오로 돌아오고 Esc가 닫음(60·150·300ms), 모달 안 포커스는 옮기지 않음. 기존 무시 창 시험은 경과를 `setSystemTime` → `advanceTimersByTime`으로 바꿨다.

실행(실제 출력): `npm run test:unit` 1241 passed / 1 skipped, `npm run typecheck` 오류 없음, `npm run check:docs` 누락 0.

변이(제품 코드 단독 치환, picker 시험 57건 대상):

| 변이 | 결과 |
| --- | --- |
| E1 경과를 `Date.now()`로 되돌림 | KILLED (2) |
| E2 mousedown 취소 제거 | KILLED (3) |
| E3 무시 클릭 뒤 포커스 복원 제거 | KILLED (3) |
| E4 창이 지난 뒤에도 mousedown 취소 | KILLED (1) |
| E5 모달 안 포커스도 라디오로 덮어씀 | KILLED (1) |

못 한 것: jsdom은 mousedown 기본 동작(포커스 이동)을 흉내 내지 않는다. 그래서 「실제 클릭이 포커스를 빼는가」는 시험에서 `blur()`로 만들었다. 실제 브라우저 재현은 테스트 봇 몫이다(§5 23번에 「무시된 클릭 뒤 activeElement가 모달 안, Esc로 닫힘」을 더한다).
