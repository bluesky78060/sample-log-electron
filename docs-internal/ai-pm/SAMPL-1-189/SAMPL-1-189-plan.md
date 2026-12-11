# SAMPL-1-189 계획 — 연결 서비스 + 로컬 농가 마스터 (farmer-link)

방향: `SAMPL-1-189-direction.md`. 규칙 본문은 계획서 §3.2(마스터), §3.6.2~§3.6.4, 재사용 판정은 `farmer-registry.js`.

## 산출물

| 파일 | 내용 |
| --- | --- |
| `src/shared/farmer-link.js` | `// @ts-check` IIFE, `window.FarmerLink`. 순서·실패 처리만 하고 규칙은 `FarmerId`·`FarmerRegistry`를 호출 시점에 찾아 쓴다 |
| `src/shared/farmer-registry.js` | 소유자 결정 2 — 한쪽만 구분을 알면 재사용 + 확인 필요 |
| `types/globals.d.ts` | `FarmerLink` 전역(`declare var` + `interface Window`) |
| `tests/unit/farmer-link.test.js`, `tests/unit/farmer-registry.test.js` | 아래 시험 계획 |

## 공개 함수

| 함수 | 입력 | 출력 |
| --- | --- | --- |
| `linkGroups(groups, opts)` | `groups`: 레코드 배열의 배열(그룹 = 한 번 제출로 생긴 레코드, `groupId` 공유). `opts`: 아래 표 | 그룹마다 `GroupResult`(입력 순서대로). 마스터는 한 번만 읽고, 이 호출에서 만든 농가를 뒤 그룹이 다시 쓴다(배치 컨텍스트) |
| `linkGroup(records, opts)` | 그룹 하나 | `linkGroups([records], opts)[0]` |
| `classifyImportDate(date)` | 행 접수일자 | `'new'`(2027-01-01 이후) \| `'before'` \| `'missing'`(빈 값·null·undefined) \| `'invalid'` |
| `createLocalStorageStore(storage?, key?)` | 기본 `localStorage`, `'farmers'` | 저장소 어댑터 |
| `MASTER_KEY` | — | `'farmers'` |

`opts`(모두 검사, 틀리면 `TypeError`):

| 키 | 필수 | 뜻 |
| --- | --- | --- |
| `mode` | ✔ | `'form'` \| `'import'` — registry의 mode와 같다 |
| `sampleType` | ✔ | 각 스크립트의 `SAMPLE_TYPE`. `'잔류농약'`이면 생산자 기준을 본다(`resolveFarmerLink`). `createdBy.sampleType`에 들어간다 |
| `year` | ✔ | 저장 버킷 연도(양의 정수). `createdBy.year` |
| `device` | ✔ | 기기 식별 문자열. **앱에는 아직 기기 ID가 없다** — T2가 만들어 넘긴다 |
| `store` | | 저장소 어댑터. 기본 `createLocalStorageStore()` |
| `now` | | epoch ms(시계 주입). 기본 `Date.now()`. `new Date(now).toISOString()`을 `FarmerId.entryTimeMs`가 같은 값으로 다시 읽어야 한다 — 소수 ms, 4자리 연도 밖(예: `Date.UTC(10000,0,1)`), Date 범위 밖(`8.64e15+1`)은 어떤 그룹도 처리하기 전에 `TypeError`(파서 범위는 넓히지 않는다) |
| `randomBytes` | | `generateUniqueFarmerId`에 넘기는 난수원(시험용) |
| `logger` | | `{ warn }`. 기본 `window.logger \|\| console` |

그룹 검사(틀리면 `TypeError`): 그룹은 1건 이상 배열, 레코드는 객체(빈 슬롯 포함 거부), 레코드 `id`는 빈 문자열이 아닌 문자열 또는 유한한 수.

## 처리 순서와 결과 — `GroupResult { status, reason, farmerId, created, review, records }`

위에서부터 처음 걸리는 행 하나만 적용한다. `review`는 직원 확인이 필요한 사유 코드 목록이다(개인정보 없음, 이전 확인 사유 포함).
「기존 ID」 = 그룹 안 `farmerId`가 있는 레코드들의 하나뿐인 유효 ID와 하나뿐인 `farmerBasis`.

`status`의 뜻: `linked` = 돌려준 **모든** 레코드에 `farmerId`가 있다. `held` = 기존 ID 그룹을 판정하지 못해 보류했다 — 기존 ID·근거는 그대로이고 ID가 없던 멤버는 여전히 없다(행마다 확인해야 한다). `unlinked` = ID 없는 그룹을 연결하지 못했다.

| # | 조건 | `status` | `reason` | 레코드 변경 | 경고 |
| --- | --- | --- | --- | --- | --- |
| 1 | `createdAt` 하나라도 해석 불가(`classifyEntryEra` = invalid) | skipped | `created-at-invalid` | 없음(같은 객체) | ✔ |
| 2 | 그룹 안에 경계 전·후 섞임 | skipped | `group-era-mixed` | 없음 | ✔ |
| 3 | 모두 경계 전 | before | `before` | **없음 — 입력 배열을 그대로 돌려준다. `farmer*` 필드를 만들지 않는다.** 저장소도 읽지 않는다 | |
| 4 | `farmerExcluded`가 있음(전에 제외됨) | excluded | 기존 사유 | 없음. 그룹 안 모든 표시가 `{ reason }` 한 키이고 사유가 허용 목록(`import-date-before`·`-missing`·`-invalid`) 안이어야 한다. 아니면 skipped `group-excluded-invalid` + 경고 — 임의 문자열은 결과로 나가지 않는다 | |
| 5 | `farmerId`가 둘 이상이거나 형식 밖, 또는 ID 있는 레코드의 `farmerBasis`가 없거나 하나가 아님 | skipped | `group-farmer-id-conflict` | 없음 | ✔ |
| 5′ | 이전 `farmerReview`의 모양이 틀림(아래 「확인 표시의 수명」) | skipped | `group-review-invalid` | 없음 | ✔ |
| 6 | 가져오기 + 기존 ID 없음 + 접수일자 규칙 | excluded | `import-date-invalid` \| `-missing` \| `-before`(그룹 안 최악 하나, 이 순서) | `farmerExcluded`. invalid·missing은 `farmerReview`도 | |
| 7 | 레코드 구분이 개인·법인·빈 값 밖(폼) | 기존 ID 없음: unlinked / 있음: **held** | `applicant-type-invalid` | 없음: `farmerUnlinked`(아래 「미연결 레코드」) / 있음: **`farmerId`·`farmerBasis` 그대로**, `farmerReview` = 이전 연결 확인 사유 + 이 사유 + (레코드의 연결 근거가 기존과 다르면) `basis-changed`·`proposedBasis` | ✔ |
| 8 | 그룹 안 연결 기준(basis·key·구분)이 다름 | 7과 같음 | `group-link-mixed` | 7과 같음 | ✔ |
| 9 | 마스터 읽기 실패(JSON 깨짐 등 `store.read` 예외) | 7과 같음 | `master-unreadable` | 7과 같음 | ✔ |
| 10 | 마스터 손상(`FarmerRegistry.findDuplicateFarmers`가 `TypeError`) | 7과 같음 | `master-corrupt` | 7과 같음 | ✔ |
| 11 | 판정 `new`인데 신청인 키 없음 | unlinked | `no-key` | `farmerUnlinked` — 키 없는 농가는 마스터를 손상시키므로 만들지 않는다. 키를 채워 다시 부르면 연결되며 해소된다(상태성) | |
| 12 | 새 ID가 연달아 충돌(또는 난수원 없음) | unlinked | `id-generation-failed` | `farmerUnlinked` | ✔ |
| 13 | 마스터 쓰기 실패(`store.write` 예외) | unlinked | `storage-write-failed` | `farmerUnlinked`. 배치 컨텍스트에 넣지 않는다 | ✔ |
| 14 | 판정 `new` 성공 | linked, `created: true` | registry 사유 | `farmerId`·`farmerBasis`(+`farmerReview`) | |
| 15 | 판정 `reuse`(기존 ID 없음) | linked | registry 사유 | 14와 같음. 이 호출에서 만든 농가를 재사용하면 만들 때의 확인 사유를 물려받는다 | |
| 16 | 기존 ID 있음(수정·재호출) | linked | `keep` | **`farmerId`·`farmerBasis`는 기존 값 그대로**(새 멤버에도 같은 값). 현재 판정의 확인 사유 + 판정 ID가 다르면 `existing-id-differs`, 연결 근거가 바뀌면 `basis-changed`와 `farmerReview.proposedBasis`(적용하지 않는다). 이전 연결 확인 사유는 남긴다 | |

- 「registry가 TypeError를 던지는 경우」(결정 1)는 10에서 마스터만 먼저 검사해 잡는다. 레코드 쪽 값은 7·8에서 먼저 거르므로 `decideFarmerLink`까지 가서 던지지 않는다. `TypeError`가 아닌 예외(모듈 미로드 등)는 설정 오류라 그대로 던진다.
- 경고 인자는 `{ reason, logIds }`뿐이다(`logIds` = 레코드 `id`). 이름·전화·연결 키·주소는 쓰지 않는다.
- 판정·연결이 성공하면 `farmerUnlinked`를 지운다(T5에서 다시 돌릴 때).
- **미연결 레코드**(7~13, 기존 ID 없음): 이번 사유는 `farmerUnlinked.reason`에만 남는다. `farmerReview`는 이전 연결 확인 사유·후보만 남기고(없으면 지움) 지난 호출의 상태성 사유·`proposedBasis`는 지운다. 반환 `review`는 이전 연결 확인 사유 + 이번 사유다.
- 11~13은 기존 ID가 없을 때만 닿는다(기존 ID 그룹은 16에서 끝난다). registry `decideFarmerLink`는 `existingFarmerId` 없이 부르고 keep은 여기서 처리한다.

### 확인 표시(`farmerReview`)의 수명

| 종류 | 사유 코드 | 언제 사라지나 |
| --- | --- | --- |
| 연결 확인 사유 | `no-match` `name-only` `producer-name` `applicant-type-unknown` `applicant-type-mismatch` `exact-multiple` `import-date-missing` `import-date-invalid` | **이 모듈은 지우지 않는다.** 같은 레코드를 다시 넣어도, 키를 되돌려도 남는다. 직원이 확인한 뒤 호출자(T3)가 `farmerReview`를 지우는 것이 「명시적 확인」이다 |
| 상태성 사유 | `existing-id-differs` `basis-changed` `master-corrupt` `master-unreadable` `group-link-mixed` `applicant-type-invalid` `no-key` | 호출마다 다시 계산한다. 원인이 사라지면(키를 채움·키나 근거를 되돌림, 마스터 복구 등) 함께 사라진다. 단 보류(held) 중에는 마스터가 필요한 `existing-id-differs`를 계산할 수 없어 빠지고, 마스터가 복구된 다음 호출에서 다시 계산된다. `basis-changed`·`proposedBasis`는 레코드만으로 알 수 있어 보류 중에도 다시 계산한다 |

- 이전 표시는 `{ reasons, candidateIds, proposedBasis? }` 키만, 사유는 위 두 목록 안, 후보는 유효 ID, `proposedBasis`는 basis 값이어야 한다. 아니면 5′.
- `candidateIds`는 이전 후보와 현재 후보의 합집합(이전 것 먼저). 사유가 하나도 없으면 `farmerReview`를 지운다.
- registry keep(`existingFarmerId`)도 같은 뜻으로 고쳤다: 판정 ID가 같아도 판정 자체가 확인 필요(구분 모름 등)면 `needsReview: true`(이전: ID 동일 여부로만 덮어씀).
- 확인 뒤에도 판정 조건이 그대로면(예: 구분 모름 재사용) 다음 호출이 같은 사유를 다시 붙인다. 확인 기록 필드는 T3에서 정한다(소유자 확인 필요 6).

### mode별 차이

| 항목 | 폼 `form` | 가져오기 `import` |
| --- | --- | --- |
| 레코드 구분 | 입력값(토양은 없음 = 모름) | **항상 모름** — 4개 타입 가져오기는 `'개인'`을 박아 넣어 실제 자료가 아니다(결정 2) |
| 접수일자 | 보지 않는다(판정은 `createdAt`) | 6행 규칙(결정 3) |
| 정확 일치 2건 이상 | 결정적 선택(registry) | 새 ID + 확인 필요(registry, §3.6.3 6항) |
| 일치 없음 | 새 ID, 확인 불필요 | 새 ID + 확인 필요 `no-match` — 같은 배치에서 그 농가를 다시 쓰는 행도 같은 사유 |

### 개인/법인 구분 — 계획서 §3.6.3 표 대조 (registry 변경)

| 마스터 \ 레코드 | 개인 | 법인 | 모름 |
| --- | --- | --- | --- |
| 개인 | 재사용(`exact`) | **안 이음**(`applicant-type-mismatch`) — 표 4행 그대로 | 재사용 + 확인 필요(`applicant-type-unknown`) — **변경**, 이전: 안 이음 |
| 법인 | 안 이음 | 재사용 | 재사용 + 확인 필요 — **변경** |
| 모름 | 재사용 + 확인 필요 — **변경** | 재사용 + 확인 필요 — **변경** | 재사용(`exact`) — 그대로 |

- 변경 사유: 표 4행은 「개인↔법인이 **둘 다 알려진**」 경우를 막으려는 것이다. 토양에는 구분 입력란이 없어, 옛 규칙이면 같은 농가가 토양용 ID와 다른 4개 타입용 ID로 갈린다(조사 보고서 핵심 3).
- 정확 일치 중 구분이 같은 농가가 하나라도 있으면 그쪽만 쓴다(모름 농가가 더 이르더라도). 같은 농가가 없을 때만 모름 농가 중 결정적 선택(`createdAt` → ID).
- 모름 일치가 2건 이상이면: 폼은 가장 이른 것 + `applicant-type-unknown`(확인 필요, `duplicates`에 전부), 가져오기는 새 ID + `exact-multiple`.
- 마스터 구분이 비어 있어도 **채우지 않는다**(결정 2 — 소유자 확인 필요). 새로 만드는 마스터의 구분은 그 레코드의 구분(가져오기·토양은 null)이다.

## 레코드에 더하는 필드 (T2~T5가 쓴다)

| 필드 | 값 | 뜻 |
| --- | --- | --- |
| `farmerId` | `FM-XXXXX-XXXXX` | 연결된 농가. 연결됐을 때만 있다 |
| `farmerBasis` | `'applicant'` \| `'producer'` | 연결 근거(§3.2). `farmerId`와 함께만 있다 |
| `farmerReview` | `{ reasons: string[], candidateIds: string[], proposedBasis? }` | 직원 확인 필요. 사유 코드와 후보 농가 ID(이름·전화 없음). `proposedBasis`는 keep에서 연결 근거가 바뀌었을 때 제안값. 수명은 위 표. T3·T5가 보여 준다 |
| `farmerUnlinked` | `{ reason }` | 대상(경계 후)인데 연결하지 못함 — 위 표 7~13. T5 「미연결 시료」의 표시·재시도 대상 |
| `farmerExcluded` | `{ reason: 'import-date-before' \| 'import-date-missing' \| 'import-date-invalid' }` — 이 한 키만 | 가져온 행이라 부여 대상에서 뺌(결정 3). 한 번 정하면 수정으로 뒤집지 않는다. 모양·사유가 틀리면 표 4행대로 skipped. T5 미연결 점검에서 제외 |

`farmerId`·`farmerUnlinked`·`farmerExcluded`는 이 모듈이 한 레코드에 함께 쓰지 않는다. 경계 전 레코드에는 다섯 필드 모두 없다. 이미 붙은 `farmerId`·`farmerBasis`는 이 모듈이 지우거나 바꾸지 않는다.

## 마스터 레코드 (새로 만들 때)

`{ id, basis, name, phoneDigits, applicantType, address, aliases: [], mergedInto: null, createdAt, updatedAt, createdBy: { device, sampleType, year, logId } }`

- 신청인 기준: `name` = 정규 이름, `phoneDigits` = 숫자만, `address` = 레코드 `address`.
- 생산자 기준: `name` = 정규 생산자명, `phoneDigits` = `''`, `applicantType` = null, `address` = `producerAddress`.
- `createdAt`·`updatedAt` = `new Date(now).toISOString()`(`Z` 오프셋). `now` 검사(위 옵션 표)가 `FarmerId.entryTimeMs`로 다시 읽히는 값만 받으므로 자기가 쓴 마스터를 다음 호출이 손상으로 보지 않는다. `logId` = 그룹 첫 레코드 `id`.

## 저장소 어댑터 계약

```js
{
  read(): unknown     // 마스터 배열. 저장된 것이 없으면 []. 읽기·해석 실패는 예외 → master-unreadable
  write(farmers): void // 배열 전체를 쓴다(새 농가를 더한 사본). 실패는 예외 → storage-write-failed
}                      // 예외를 던질 때는 저장 내용을 바꾸지 않았어야 한다(아래 장애 범위 (2))
```

- 동기 함수다(localStorage가 동기). 1c(T6)가 Firestore를 붙일 때도 이 계약 앞에 로컬 사본을 둔다.
- 기본 `createLocalStorageStore(localStorage, 'farmers')`는 JSON 직렬화. 연도 없는 키다(§3.2).
- 새 농가마다 한 번 쓴다(배치 끝에 몰아 쓰지 않는다 — 중간에 멈춰도 이미 붙인 ID가 마스터에 있다).

## 장애 범위 — 이 모듈이 보장하지 않는 것

1. **시료 저장은 호출자 책임.** 이 모듈은 마스터만 쓰고 반환 `records`를 저장하지 않는다. 접수 저장소·자동저장 파일·Firestore에 실제로 저장하는 것은 T2(폼)·T4(가져오기)·T5(미연결 재시도)다. 마스터를 쓴 뒤 시료 저장이 실패하거나 앱이 멈추면 참조 없는 농가가 마스터에 남을 수 있다 — 둘을 함께 되돌리는 트랜잭션이 아니다.
2. **부분 커밋 어댑터.** `write`가 저장한 다음 예외를 던지면 결과는 `storage-write-failed`(미연결)인데 마스터에는 농가가 남는다. 어댑터는 「실패 시 무변경」을 지켜야 한다. 확실히 지킬 수 없는 어댑터(1c Firestore 등)는 실패 뒤 다시 읽어 확인하는 계약을 따로 정해야 한다. 기본 localStorage 어댑터는 직렬화 실패 시 `setItem`에 닿지 않는다(실제 브라우저 quota 원자성은 재 보지 않았다).
3. **동시 창 유실.** 쓰기는 「읽은 시점의 마스터 + 새 농가」 통째 쓰기다. 두 창(또는 `write` 안에서 다시 부른 호출)이 사이에 쓰면 한쪽 농가가 사라진다. T2 운영 연결 전에 단일 writer·잠금·revision 중 무엇으로 막을지 정해야 한다. 1c가 붙어도 로컬 동시 쓰기가 저절로 안전해지지 않는다.
4. **부분 연결 그룹.** 기존 ID 그룹이 보류되면(`held`) ID 없던 멤버는 ID 없이 돌아온다. 호출자는 `held`를 그룹 전체 연결로 해석하면 안 되고, 새 ID를 추정해 붙여서도 안 된다. `linked`는 모든 레코드에 ID가 있다는 뜻이다.

## 시험 계획

- `farmer-link.test.js`: 경계 전 불변(같은 객체·필드 없음·저장소 미사용), createdAt 불가·경계 혼합, 그룹 전체 같은 ID·마스터 모양·입력 불변, 재사용, 로컬 마스터 ID 대조, ID 생성 실패, 같은 배치 공유·순서 무관(4행 순열 24가지), 마스터 손상 7유형 + 읽기 실패 + 기존 ID 유지 + localStorage 깨진 JSON, 쓰기 실패(레코드 그대로·미연결), 미연결 해소, 구분 모름(토양·가져오기 `'개인'`)·불일치·잘못된 구분·마스터 구분 미기입, 접수일자 15값 표 + 부여·제외·확인 필요·그룹 최악 규칙·폼 무관·제외 유지·제외 표시 손상, 잔류농약 생산자(새 농가 모양, 같은 배치에서도 자동 재사용 안 함, 생산자=신청인), 키 없음·키 혼합·ID 충돌·수정(keep), 경고에 개인정보 없음(스파이), 옵션·그룹 비정상 입력 17종, 기본 저장소.
- `farmer-registry.test.js`: 구분 블록을 위 표대로 교체(모름 재사용+확인, 둘 다 모름, 둘 다 알려진 불일치, 다름+모름, 같음 우선, 모름 다건 폼/가져오기, 일부만 같음).
- 2차 리뷰(01016f2 지적), 저장 후 재독출 기준: N1 no-key 재호출 유지·키 보완 후 해소, 미연결 레코드 확인 표시 정규화(상태성·제안 제거, 상태성만 남으면 표시 삭제), N2 마스터 손상 보류 중 basis-changed·proposedBasis 유지 → 복구 후 keep, 보류 중 근거를 되돌리면 해소. 경고 개인정보 시험에 보류 경로 2종(마스터 손상, 허용 밖 구분) 추가.
- 리뷰 회귀(0ae70a0 지적): M1a 기존 ID+불량 구분 → held·ID·근거 보존, M1b 기존 ID+키 혼합 → 모든 행 보존, 신규 그룹 같은 실패는 unlinked, M2a 구분 모름 표시 3회 재호출 유지, M2b 가져오기 no-match 표시 재호출(가져오기·폼) 유지, M3 keep 근거 보존 양방향 + 제안값, m4 now 3값 사전 거부·저장소 미사용·경계 안 최대값 왕복, m5 허용 밖 제외 사유. 모두 반환 레코드를 JSON 왕복(저장 후 다시 읽은 모양)해 확인한다. 확인 표시 수명(되돌리면 상태성만 사라짐, 호출자가 지우면 안 생김), 이전 확인 표시 모양 오류 6종, 기존 basis 누락·혼합.
- 변이 검증: 1차 18종 + 수정 확인 13종(아래 「검증」). 전체 `npm run test:unit`, `npm run typecheck`, `npm run check:docs`, `npm run lint`(스텁).

## 소유자 확인 필요 (정하지 않고 보수적으로 구현)

1. **마스터 구분이 비었을 때 채우기** — 채우지 않는다(결정 2가 보류로 남김).
2. **그룹 안 경계 전·후 섞임**(2026년 그룹을 2027년에 수정하며 멤버를 더한 경우 등) — 부여하지 않고 skipped + 경고. 그룹 시작 시각으로 볼지 정해야 한다.
3. **신청인 키 없음**(이름·전화 중 하나가 빈 행 — 주로 가져오기) — 키 없는 농가를 마스터에 만들면 마스터 전체가 손상 판정을 받으므로 미연결로 둔다.
4. **같은 구분 농가 우선** — 정확 일치 중 구분까지 같은 농가가 있으면 더 이른 모름 농가보다 그쪽을 쓴다.
5. **기기 ID** — 앱에 없다. 형식·저장 위치는 T2에서 정한다.
6. **확인 기록** — 직원이 확인한 사실을 어디에 남길지(지금은 호출자가 `farmerReview`를 지우는 것만 정했다). 판정 조건이 그대로면 다음 호출이 같은 사유를 다시 붙인다. T3에서 정한다.
7. **기존 ID 그룹 보류 뒤 처리** — `held` 그룹의 ID 없는 새 멤버를 어떻게 이을지(별도 접수로 나눌지, 원인 해소 뒤 재호출할지). 지금은 붙이지 않는다.

## 남은 한계

- 동시 쓰기·부분 커밋·시료 저장 책임은 위 「장애 범위」.
- 접수일자가 빈 가져오기 행은 T4 1단계에서 공통 접수일(`importDate`, 기본 오늘)로 채워진다 — T1에는 `missing`으로 오지 않을 수 있다. T4에서 원본 빈 값을 넘길지 정한다.
- `sampleType`은 문자열 검사만 한다. 잔류농약 호출자가 `'잔류농약'` 외 값을 넘기면 생산자 기준을 보지 못한다(T2 시험으로 막는다).
- 배치 안 확인 사유 코드(`name-only` 대 `no-match`)와 후보 ID는 행 순서에 따라 달라질 수 있다. 같은 키의 ID 공유·생성 수·확인 필요 여부는 순서와 무관하다(시험).

## 검증

`npm run test:unit` 전체, `npm run typecheck`(`tsc -b`), `npm run check:docs`. 실제 `network-config`가 필요한 빌드는 하지 않는다(테스트 봇).
변이 검증: 경계 전 포함, 배치 컨텍스트 미갱신, 마스터 사전 검사 제거, 쓰기 실패 던짐, 가져오기 `'개인'` 사용, registry 옛 규칙, 모름 재사용 확인 없음, 같은 구분 우선 제거, 접수일 경계, 접수일 없음·틀림 확인 없음, 확인 사유 승계 제거, 경고에 이름, 로컬 ID 대조 제거, 기존 제외 무시, 키 없음 생성, 손상 시 기존 ID 제거, 그룹 키 혼합 검사 제거, `createdBy.logId` 변경 — 각 단독 치환.
수정 확인 변이(0ae70a0 리뷰 반영분, 13종 단독 치환 — 모두 시험이 죽음): 기존 ID 그룹도 미연결로, registry keep이 판정 확인 필요를 덮어씀, keep에서 이전 확인 사유 버림, 신규 경로에서 이전 확인 사유 버림, keep에서 basis를 현재 계산값으로, 제안 basis 미기록, `now` 왕복 검사를 유한값 검사로, 제외 사유 허용 목록 제거, 모르는 확인 사유 조용히 무시, 상태성 사유도 영구 보존, 기존 basis 검사 제거, 보류를 linked로 보고, 보류에 확인 사유 미기록.
리뷰어 하네스(`review.mjs`, 경로만 바꾼 사본으로 실행): 회귀 7건 0ae70a0에서 모두 실패 → 수정본에서 모두 불변식 성립, 변이 8종 양쪽 모두 죽음.
2차 수정 변이(8종 단독 치환 — 모두 시험이 죽음): no-key를 연결 확인 사유로 되돌림, 미연결 표시 정규화 제거, 상태성만 남은 표시 미삭제, 보류에서 근거 변경 재계산 제거, 보류에서 제안값 미기록, 근거 비교를 항상 참으로, 보류 경고에 이름, 보류 경고에 전화.
