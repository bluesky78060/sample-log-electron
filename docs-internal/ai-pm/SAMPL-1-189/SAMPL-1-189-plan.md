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
| `now` | | epoch ms(시계 주입). 기본 `Date.now()` |
| `randomBytes` | | `generateUniqueFarmerId`에 넘기는 난수원(시험용) |
| `logger` | | `{ warn }`. 기본 `window.logger \|\| console` |

그룹 검사(틀리면 `TypeError`): 그룹은 1건 이상 배열, 레코드는 객체(빈 슬롯 포함 거부), 레코드 `id`는 빈 문자열이 아닌 문자열 또는 유한한 수.

## 처리 순서와 결과 — `GroupResult { status, reason, farmerId, created, review, records }`

위에서부터 처음 걸리는 행 하나만 적용한다. `review`는 직원 확인이 필요한 사유 코드 목록이다(개인정보 없음).

| # | 조건 | `status` | `reason` | 레코드 변경 | 경고 |
| --- | --- | --- | --- | --- | --- |
| 1 | `createdAt` 하나라도 해석 불가(`classifyEntryEra` = invalid) | skipped | `created-at-invalid` | 없음(같은 객체) | ✔ |
| 2 | 그룹 안에 경계 전·후 섞임 | skipped | `group-era-mixed` | 없음 | ✔ |
| 3 | 모두 경계 전 | before | `before` | **없음 — 입력 배열을 그대로 돌려준다. `farmer*` 필드를 만들지 않는다.** 저장소도 읽지 않는다 | |
| 4 | `farmerExcluded`가 있음(전에 제외됨) | excluded | 기존 사유 | 없음. 모양이 틀리면 skipped `group-excluded-invalid` + 경고 | |
| 5 | `farmerId`가 둘 이상이거나 형식 밖 | skipped | `group-farmer-id-conflict` | 없음 | ✔ |
| 6 | 가져오기 + 기존 ID 없음 + 접수일자 규칙 | excluded | `import-date-invalid` \| `-missing` \| `-before`(그룹 안 최악 하나, 이 순서) | `farmerExcluded`. invalid·missing은 `farmerReview`도 | |
| 7 | 레코드 구분이 개인·법인·빈 값 밖(폼) | unlinked | `applicant-type-invalid` | `farmerUnlinked` | ✔ |
| 8 | 그룹 안 연결 기준(basis·key·구분)이 다름 | unlinked | `group-link-mixed` | `farmerUnlinked` | ✔ |
| 9 | 마스터 읽기 실패(JSON 깨짐 등 `store.read` 예외) | unlinked | `master-unreadable` | `farmerUnlinked` | ✔ |
| 10 | 마스터 손상(`FarmerRegistry.findDuplicateFarmers`가 `TypeError`) | unlinked | `master-corrupt` | `farmerUnlinked` | ✔ |
| 9·10′ | 위 둘인데 그룹에 이미 `farmerId`가 있음 | linked | 같은 코드 | **없음 — 기존 ID를 지우지 않는다** | ✔ |
| 11 | 판정 `new`인데 신청인 키 없음 | unlinked | `no-key` | `farmerUnlinked` — 키 없는 농가는 마스터를 손상시키므로 만들지 않는다 | |
| 12 | 새 ID가 연달아 충돌(또는 난수원 없음) | unlinked | `id-generation-failed` | `farmerUnlinked` | ✔ |
| 13 | 마스터 쓰기 실패(`store.write` 예외) | unlinked | `storage-write-failed` | `farmerUnlinked`. 배치 컨텍스트에 넣지 않는다 | ✔ |
| 14 | 판정 `new` 성공 | linked, `created: true` | registry 사유 | `farmerId`·`farmerBasis`(+`farmerReview`) | |
| 15 | 판정 `reuse` / `keep` | linked | registry 사유 | 같음. 이 호출에서 만든 농가를 재사용하면 만들 때의 확인 사유를 물려받는다 | |

- 「registry가 TypeError를 던지는 경우」(결정 1)는 10에서 마스터만 먼저 검사해 잡는다. 레코드 쪽 값은 7·8에서 먼저 거르므로 `decideFarmerLink`까지 가서 던지지 않는다. `TypeError`가 아닌 예외(모듈 미로드 등)는 설정 오류라 그대로 던진다.
- 경고 인자는 `{ reason, logIds }`뿐이다(`logIds` = 레코드 `id`). 이름·전화·연결 키·주소는 쓰지 않는다.
- 판정·연결이 성공하면 `farmerUnlinked`를 지운다(T5에서 다시 돌릴 때). 확인 사유가 없으면 `farmerReview`도 지운다.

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
| `farmerReview` | `{ reasons: string[], candidateIds: string[] }` | 직원 확인 필요. 사유 코드와 후보 농가 ID(이름·전화 없음). T3·T5가 보여 준다 |
| `farmerUnlinked` | `{ reason }` | 대상(경계 후)인데 연결하지 못함 — 위 표 7~13. T5 「미연결 시료」의 표시·재시도 대상 |
| `farmerExcluded` | `{ reason: 'import-date-before' \| 'import-date-missing' \| 'import-date-invalid' }` | 가져온 행이라 부여 대상에서 뺌(결정 3). 한 번 정하면 수정으로 뒤집지 않는다. T5 미연결 점검에서 제외 |

`farmerId`·`farmerUnlinked`·`farmerExcluded`는 한 레코드에 둘 이상 함께 있지 않다. 경계 전 레코드에는 다섯 필드 모두 없다.

## 마스터 레코드 (새로 만들 때)

`{ id, basis, name, phoneDigits, applicantType, address, aliases: [], mergedInto: null, createdAt, updatedAt, createdBy: { device, sampleType, year, logId } }`

- 신청인 기준: `name` = 정규 이름, `phoneDigits` = 숫자만, `address` = 레코드 `address`.
- 생산자 기준: `name` = 정규 생산자명, `phoneDigits` = `''`, `applicantType` = null, `address` = `producerAddress`.
- `createdAt`·`updatedAt` = `new Date(now).toISOString()`(`Z` 오프셋 — `FarmerId.entryTimeMs`가 읽는다). `logId` = 그룹 첫 레코드 `id`.

## 저장소 어댑터 계약

```js
{
  read(): unknown     // 마스터 배열. 저장된 것이 없으면 []. 읽기·해석 실패는 예외 → master-unreadable
  write(farmers): void // 배열 전체를 쓴다(새 농가를 더한 사본). 실패는 예외 → storage-write-failed
}
```

- 동기 함수다(localStorage가 동기). 1c(T6)가 Firestore를 붙일 때도 이 계약 앞에 로컬 사본을 둔다.
- 기본 `createLocalStorageStore(localStorage, 'farmers')`는 JSON 직렬화. 연도 없는 키다(§3.2).
- 새 농가마다 한 번 쓴다(배치 끝에 몰아 쓰지 않는다 — 중간에 멈춰도 이미 붙인 ID가 마스터에 있다).

## 시험 계획

- `farmer-link.test.js`: 경계 전 불변(같은 객체·필드 없음·저장소 미사용), createdAt 불가·경계 혼합, 그룹 전체 같은 ID·마스터 모양·입력 불변, 재사용, 로컬 마스터 ID 대조, ID 생성 실패, 같은 배치 공유·순서 무관(4행 순열 24가지), 마스터 손상 7유형 + 읽기 실패 + 기존 ID 유지 + localStorage 깨진 JSON, 쓰기 실패(레코드 그대로·미연결), 미연결 해소, 구분 모름(토양·가져오기 `'개인'`)·불일치·잘못된 구분·마스터 구분 미기입, 접수일자 15값 표 + 부여·제외·확인 필요·그룹 최악 규칙·폼 무관·제외 유지·제외 표시 손상, 잔류농약 생산자(새 농가 모양, 같은 배치에서도 자동 재사용 안 함, 생산자=신청인), 키 없음·키 혼합·ID 충돌·수정(keep), 경고에 개인정보 없음(스파이), 옵션·그룹 비정상 입력 17종, 기본 저장소.
- `farmer-registry.test.js`: 구분 블록을 위 표대로 교체(모름 재사용+확인, 둘 다 모름, 둘 다 알려진 불일치, 다름+모름, 같음 우선, 모름 다건 폼/가져오기, 일부만 같음).
- 변이 검증 18종(아래 「검증」). 전체 `npm run test:unit`, `npm run typecheck`, `npm run check:docs`, `npm run lint`(스텁).

## 소유자 확인 필요 (정하지 않고 보수적으로 구현)

1. **마스터 구분이 비었을 때 채우기** — 채우지 않는다(결정 2가 보류로 남김).
2. **그룹 안 경계 전·후 섞임**(2026년 그룹을 2027년에 수정하며 멤버를 더한 경우 등) — 부여하지 않고 skipped + 경고. 그룹 시작 시각으로 볼지 정해야 한다.
3. **신청인 키 없음**(이름·전화 중 하나가 빈 행 — 주로 가져오기) — 키 없는 농가를 마스터에 만들면 마스터 전체가 손상 판정을 받으므로 미연결로 둔다.
4. **같은 구분 농가 우선** — 정확 일치 중 구분까지 같은 농가가 있으면 더 이른 모름 농가보다 그쪽을 쓴다.
5. **기기 ID** — 앱에 없다. 형식·저장 위치는 T2에서 정한다.

## 남은 한계

- 저장소 쓰기는 「읽은 시점의 마스터 + 새 농가」 통째 쓰기다. 다른 창이 그사이 마스터를 쓰면 그 농가가 사라질 수 있다(1c 동기화에서 다룬다).
- 접수일자가 빈 가져오기 행은 T4 1단계에서 공통 접수일(`importDate`, 기본 오늘)로 채워진다 — T1에는 `missing`으로 오지 않을 수 있다. T4에서 원본 빈 값을 넘길지 정한다.
- `sampleType`은 문자열 검사만 한다. 잔류농약 호출자가 `'잔류농약'` 외 값을 넘기면 생산자 기준을 보지 못한다(T2 시험으로 막는다).
- 배치 안 확인 사유 코드(`name-only` 대 `no-match`)와 후보 ID는 행 순서에 따라 달라질 수 있다. 같은 키의 ID 공유·생성 수·확인 필요 여부는 순서와 무관하다(시험).

## 검증

`npm run test:unit` 전체, `npm run typecheck`(`tsc -b`), `npm run check:docs`. 실제 `network-config`가 필요한 빌드는 하지 않는다(테스트 봇).
변이 검증: 경계 전 포함, 배치 컨텍스트 미갱신, 마스터 사전 검사 제거, 쓰기 실패 던짐, 가져오기 `'개인'` 사용, registry 옛 규칙, 모름 재사용 확인 없음, 같은 구분 우선 제거, 접수일 경계, 접수일 없음·틀림 확인 없음, 확인 사유 승계 제거, 경고에 이름, 로컬 ID 대조 제거, 기존 제외 무시, 키 없음 생성, 손상 시 기존 ID 제거, 그룹 키 혼합 검사 제거, `createdBy.logId` 변경 — 각 단독 치환.
