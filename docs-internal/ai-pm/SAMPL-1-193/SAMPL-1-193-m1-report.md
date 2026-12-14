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
- Esc·바깥 클릭은 새 농가 미확인으로 끝난다.
- 후보 이름의 `<b>` 조각은 글자 그대로 표시된다.
- 스크린샷: scratchpad의 `picker-smoke.png`. 첫 캡처는 `modalIn` 애니메이션 중이라 흐려서 600ms 뒤에 다시 찍었다.

### 테스트 봇에 맡길 목록 (`npm run build` 뒤 `docs/` 대상, `page.clock`으로 2027년)

계획 §5 e2e 잔류농약 1~12:
1. 생산자 없음 → 신청인 기준, 모달 없음, 다른 타입의 같은 신청인과 같은 ID.
2. 생산자 = 신청인 → 같음.
3. 생산자가 다르고 같은 이름의 생산자가 없음 → 모달 없음, 새 ID.
4. 생산자가 다르고 같은 이름의 생산자가 있음 → 모달.
   - 후보 화면: 지역(숫자 없음), 최근 접수일, 마스킹된 함께 신청인.
   - 「새 농가」 → 새 ID, 이번 표시 없음. 후보 선택 → 그 ID.
5. 신청인 이름만 일치 → 모달 → 후보 선택 → 다음 접수에서 새 번호로 모달 없이 정확 일치(별칭).
6. 이름만 일치 → 「새 농가」 → 새 ID.
7. 후보 화면 실패(picker를 깨뜨림) → 저장됨 + 확인 표시 + 「후보 화면을 열지 못해」 안내.
8. Esc·바깥 → 새 ID + 확인 표시. 「돌아가기」 → 저장 안 됨, 폼 값 유지.
9. 키보드만으로 Tab 순환·Enter 저장.
10. 시계 KST 2026-12-31 23:59 → 모달 없음, `farmerId` 없음, 마스터 무접근.
11. 후보 이름에 HTML 조각 → 글자 그대로.
12. 모달 대기 중 그룹 수정 대상 멤버를 다른 경로로 삭제(동기화 흉내) → 저장 중단 안내, 목록·마스터 불변.

추가로 확인할 것(단위에서만 검증된 것):
- 13. N1: 이름만 일치 후보 선택 × localStorage 용량 초과.
  - 안내가 재시도 자동 연결을 약속하지 않는다.
  - 재시도 때: 같은 구분·구분 없음이면 모달 없이 재사용, **다른 구분이면 다시 고른다**.
- 14. 별칭 쓰기 실패 × 용량 초과 → 「모두 기록되지 않았습니다」, 별칭 경고는 따로 내지 않는다.
- 15. 수정 대기 중 다른 창에서 연도 전환·대상 삭제 → 해당 중단 안내, 폼 보존.
- 16. 이중 클릭 제출 → 모달 1회, 저장 1회.
- 17. 실제 Electron(`npm start`)에서 모달 표시·다크모드 대비(스타일은 `src/style.css` 공용 규칙만 확인됨).

## 6. 계획 이탈 후보·미결

| # | 내용 | 처리 |
| --- | --- | --- |
| 1 | 모달 CSS를 타입별 CSS가 아니라 공용 `src/style.css`에 두었다(`.farmer-candidate-*` 5규칙, 기존 `.modal` 계열 재사용). 과제 문구의 「pesticide index markup」은 만들지 않았다 — picker가 DOM을 스스로 만들기 때문(계획 §2.4 목표와 일치). | 최소. 리뷰 판단 요청 |
| 2 | 서명이 맞지 않는 `choice`를 「쓰지 않음」 대신 `candidate-missing`(승계 + 안내)으로 처리했다. | 계획 §1.4 문구와 표현 차이. 확인 요청 |
| 3 | 별칭 쓰기 실패 토스트 문구를 새로 만들었다. §3 표에 이 행이 없다. 새 사유 코드는 만들지 않았다. | 문구만 추가 |
| 4 | 사유가 바뀐 상태에서 고른 후보는 증거를 승계한다(§1.4 전이 행의 해석). | 확인 요청 |
| 5 | `passThroughPrepared`의 안내 문구가 Base에 따로 있다(`FARMER_LINK_FAILED_NOTICE`). 같은 사실이 두 곳에 있다. | 후속 정리 후보 |
| 6 | 토양의 `saveLogsLocal` override(토양 고유 저장 경로)는 M2로 미뤘다. M1 시점의 토양은 기존 동작 그대로다. | M2 |
| 7 | `notifyEditTargetMissing`은 기존 동작을 유지한다(편집 모드를 풀지 않음). | 변경 안 함 |
| 8 | 용량 초과가 아닌 `saveLogsLocal` 예외도 용량 초과와 같은 저장 실패 문구를 쓴다. | 확인 요청 |
| 9 | 기존 T2 시험 「마스터 손상 → 경고 토스트 1회」가 전체 실행 약 17회 중 1회 실패했고 재현되지 않았다. 추정 원인은 무작위 UUID가 개인정보 정규식 `/1234\|5678/`에 걸리는 것이다(이번 변경 이전부터 있던 시험). | **flake 후보** — 별도 티켓 권장 |
| 10 | `docs/` 미재빌드. M0부터 엔트리 import가 바뀌었으므로 배포 전 빌드가 필요하다. | 테스트 봇 몫 |
| 11 | 코드 리뷰(code-reviewer·codex 독립 레인·적대적 검증)는 하지 않았다. 자기 승인 금지. | 리뷰 봇 몫 |

## 7. M1b 결정 반영으로 바뀌는 것 (2026-12-14, 문서만 — 코드 전)

소유자 결정(item 27 「띄움(목업대로)」)으로 계획서 §0이 개정됐다. 이 보고서의 M0·M1 결과(커밋·명령·변이)는 그 시점 사실로 남기고, 아래는 **M1b 코드 뒤 다시 쓴다**.

- §4 M0 변이 「reuse 판정에도 모달」(KILLED)은 뜻이 뒤집혀 무효. M1b 변이 목록은 계획서 §5 「M1b 변이」.
- §5 e2e 목록: 4·5·7·8·9는 (a) 사유라 기대값 불변. 계획서 §5 e2e 13~16(구분 모름·정확 일치 여럿·재접수 반복)을 더하고, 7(picker 실패)·8(Esc)에 (b)(c) 기대값(자동 농가 + 확인 표시)을 추가한다. 17건 전체 개정은 M1b 코드 커밋 때.
- §6 이탈 후보 2(서명 불일치 → `candidate-missing`)·4(사유 전이 승계)는 reuse 미리보기 표(계획서 §1.4 둘째 표)에도 같은 방식으로 적용된다.
