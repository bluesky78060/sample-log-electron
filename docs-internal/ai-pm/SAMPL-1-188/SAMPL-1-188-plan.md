# SAMPL-1-188 계획 — 농가 ID 재사용 규칙 (farmer-registry)

방향: `SAMPL-1-188-direction.md`. 규칙 본문은 계획서 §3.6.3(결과 표), §3.6.5(중복), §3.2(마스터 레코드).

## 산출물

| 파일 | 내용 |
| --- | --- |
| `src/shared/farmer-registry.js` | `// @ts-check` IIFE, `window.FarmerRegistry`. 순수 함수만(DOM·저장소·네트워크 없음) |
| `types/globals.d.ts` | `FarmerRegistry` 전역(`declare var` + `interface Window`) |
| `tests/unit/farmer-registry.test.js` | §3.6.3 결과 표 행마다 이름 붙인 고정 자료 테스트 |

`window.FarmerId`는 **호출 시점에** 찾는다 — 두 스크립트의 로드 순서는 상관없고, 첫 호출 전까지 `farmer-id.js`가 로드돼 있어야 한다. 없으면 오류.

## 입력

- `link`: 1a `resolveFarmerLink` 결과 `{ basis, key, autoReuse }`. 모양이 어긋나면 TypeError.
- `applicantType`: `'개인' | '법인' | null`(빈 값·undefined는 null = 모름). 그 밖의 값은 TypeError. 생산자 기준에서는 쓰지 않는다.
- `farmers`: 농가 마스터 레코드 배열. 계획서 §3.2 모양 중 이 모듈이 읽는 최소 필드:
  `{ id, basis, name, phoneDigits, applicantType?, aliases?: [{ name, phoneDigits }], createdAt, mergedInto? }`.
  저장 형식(`updatedAt`·`syncedAt`·`createdBy` 등)은 1c에서 맞춘다. 잘못된 레코드(형식 밖 ID, 모르는 basis, 해석 불가 `createdAt`, 같은 ID 두 번, `mergedInto` 값 있음)는 TypeError — 조용히 건너뛰지 않는다.
- `opts.mode`: `'form' | 'import'` **필수**. 계획서 §3.6.3 6항(가져오기는 정확 일치 1건만 재사용)과 결과 표(2건 이상 결정적 선택)가 갈리는 곳이라 기본값을 두지 않는다.
- `opts.existingFarmerId`(선택): 이미 붙은 ID. 있으면 바꾸지 않는다(`keep`).

## 출력 — §3.6.3 결과 표 대응

| 표의 행 | `action` | `reason` | `needsReview` |
| --- | --- | --- | --- |
| 정확 일치 1건 | `reuse` | `exact` | false |
| 정확 일치 2건 이상(폼) | `reuse` — `createdAt` 가장 이른 것, 같으면 ID 사전순. `duplicates`에 전부 | `exact-multiple` | false |
| 정확 일치 2건 이상(가져오기, 6항) | `new` | `exact-multiple` | true |
| 신청인 기준 이름만 같고 전화 다름 | `new`, 후보 표시 | `name-only` | true |
| 신청인 기준 `applicantType` 다름 | `new`, 후보 표시 | `applicant-type-mismatch` | true |
| 일치 없음 | `new` | `no-match` | false |
| (§3.6.2) 생산자 기준 이름 일치 | `new`, 후보 표시 | `producer-name` | true |
| (§3.6.2) 신청인 키 없음 | `new` | `no-key` | true |

정확 일치는 같은 `basis`에서 키가 현재 값 또는 `aliases` 중 하나와 같을 때다(§3.6.3 2항). 후보·중복 목록은 입력 순서와 무관하게 같은 순서(`createdAt` → ID).
별칭 추가는 `addAlias(farmer, name, phone)` — 새 객체를 돌려주고 현재 이름·전화는 바꾸지 않는다(5항).
중복 농가 후보 산출(§3.6.5)은 `findDuplicateFarmers(farmers)` — 같은 basis·같은 현재 키 2건 이상인 묶음.

## 소유자 확인 필요 (정하지 않고 보수적으로 구현)

1. **`applicantType`을 한쪽만 아는 경우.** 토양은 신청인 구분 입력란이 없어 레코드에 `applicantType`이 없다. 표는 「개인↔법인」만 말한다. 구현: 한쪽이 모르면 자동 재사용하지 않는다(`applicant-type-unknown`, 후보 표시). 토양으로 만든 농가에 수질 접수가 오면 매번 확인이 뜰 수 있다.
2. **별칭에 새 번호를 넣을 때 `until`의 뜻.** §3.2는 `aliases`를 「이전 이름·번호(번호 변경 이력)」라 하고 §3.6.3은 「직원이 고르면 aliases에 새 번호를 추가」라 한다. 새 번호가 현재 번호가 되는지, `until`에 무엇을 넣는지 정해지지 않았다. 구현: 현재 값은 그대로, 별칭 `until`은 호출자가 넘긴 값(없으면 null).
3. **가져오기에서 정확 일치 2건 이상.** 6항을 따라 새 ID + 확인 필요로 했다(표의 결정적 선택은 폼에만).
4. **같은 ID가 마스터에 두 번 있거나 `mergedInto`가 차 있는 경우.** 1단계 범위 밖(§3.5 격리·병합)이라 오류로 막았다. 1c가 격리 방식을 정하면 바꾼다.
5. **정확 일치가 있는데 일부만 `applicantType`이 맞는 경우.** 맞는 것끼리만 재사용 대상으로 보고, 맞지 않는 것은 후보 목록에 남긴다.

## 검증

- `npm run test:unit`(전체), `npm run typecheck`(tsc -b), `npm run check:docs`, `npm run lint`(스텁). 실제 network-config가 필요한 빌드는 하지 않는다(테스트 봇).
- 입력 순서 뒤섞기, 비정상 입력(link·applicantType·farmers·mode·existingFarmerId) 시험.
- 변이 검증 6종 이상: 정확 일치 조건 완화, 생산자 자동 재사용 허용, applicantType 비교 제거, tie-break 제거, 중복 보고 제거, aliases 무시.
