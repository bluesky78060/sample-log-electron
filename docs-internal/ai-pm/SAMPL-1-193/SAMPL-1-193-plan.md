# SAMPL-1-193 계획 — 후보 선택 UI + 별칭 (잔류농약부터 폼 하나씩)

방향: `SAMPL-1-193-direction.md`. 결과 상태·사유 코드·레코드 필드는 T1 계약(`../SAMPL-1-189/SAMPL-1-189-plan.md`), 저장 접착층은 T2(`../SAMPL-1-190/SAMPL-1-190-plan.md`)를 따른다.
코드 근거는 `0366f2c`(v1.18.0)에서 읽었다. 줄 번호는 구현 때 다시 확인한다.

## 0. 모달을 띄우는 조건 — 「새 농가 + 후보」와 「구분 모름」·「정확 일치 여럿」 (M1b 개정)

> **소유자 결정(2026-12-14, item 27) 「띄움(목업대로)」.** 이 절의 이전 규칙(「구분 모름·정확 일치 여럿에는 모달 없음」, `0b69c66`까지)을 뒤집는다.

| 사유 | T1 판정(폼) | 후보 | 모달 | 기본 선택 | Esc·바깥·picker 실패 |
| --- | --- | --- | --- | --- | --- |
| `name-only` | new + 확인 | 이름 같은 농가 | **띄움** | 새 농가 | 새 ID + 확인 표시(증거 승계) |
| `producer-name` | new + 확인 | 같은 이름 생산자 | **띄움** | 새 농가 | 같음 |
| `applicant-type-mismatch` | new + 확인 | 키 같고 구분 다른 농가 | **띄움** | 새 농가 | 같음 |
| `applicant-type-unknown` | **reuse** + 확인 | 정확 일치 전부 | **띄움 (M1b)** | **T1이 고른 농가** | T1 결과 그대로(같은 ID) + `applicant-type-unknown` 유지 |
| `exact-multiple` | **reuse**, 폼은 확인 없음 | 정확 일치 전부 | **띄움 (M1b)** | **T1이 고른 농가** | T1 결과 그대로(같은 ID) + 증거 승계로 `exact-multiple` 표시(아래 Q-b) |
| `no-match` / 정확 일치 1건 | new / reuse | 없음 | 없음 | — | — |

규칙(판정 함수 하나 — `evidenceOf`): 미리보기가 `linked`이고, 이번 판정의 후보 중 현재 마스터에 같은 basis로 있는 것이 있으며, 다음 중 하나일 때 띄운다.
- (a) `action === 'new'` · `created` · 사유가 `name-only`·`producer-name`·`applicant-type-mismatch`, 화면 후보 1건 이상
- (b) `action === 'reuse'` · 사유 `applicant-type-unknown`, 화면 후보 1건 이상
- (c) `action === 'reuse'` · 사유 `exact-multiple`, 화면 후보 2건 이상

띄우지 않는 경우(변경 없음): 경계 전(`before`)·skipped·excluded·unlinked·held, 기존 ID가 있는 수정(keep — 구분 모름이어도), 키 불변 수정(T2가 FarmerLink를 부르지 않음), 가져오기(mode `import`, 화면 없음).

### 0.1 기본 선택 — 「자동 판정과 같은 것」을 기본으로 (설계 긴장)

(b)(c)는 T1이 **이미 한 농가에 잇는** 자동 판정이다. 소유자 결정 2는 구분 모름을 「잇되 확인 필요」로 정했다. 기본이 새 농가이면 Enter·Esc만으로 농가가 쪼개진다(토양은 구분 입력이 없어 매번 해당될 수 있다). 그래서:

- (b)(c): **T1이 고른 농가를 처음부터 선택**하고 그 항목에 「자동 연결」 표시를 붙인다. Enter = 그 농가 확인. Esc·바깥·picker 실패 = 직원이 확인하지 않은 것 → T1 자동 결과 그대로 저장, 확인 표시 유지.
- (a): 지금대로 기본 새 농가.
- 원칙은 하나다: **기본 선택 = T1 자동 판정.** (a)는 자동 판정이 새 농가라 기본이 새 농가다. 이전 규칙의 「모달 기본값은 언제나 자동 판정과 같다」를 그대로 지키면서 띄우는 범위만 넓힌다.

**T1이 고르는 농가**(`farmer-registry.js` `decide`, 폼 모드):
1. 같은 basis 마스터를 `byAge`(`createdAt` ms 오름차순, 같으면 `id` 사전순)로 정렬.
2. 정확 일치(`key` 또는 별칭 키) 중 구분이 **같은** 농가가 있으면 그것만, 없으면 한쪽이 **모르는** 농가만 `usable`로 남긴다(알려진 다른 구분은 빠진다 — 모두 다르면 `applicant-type-mismatch`).
3. `usable[0]` = **가장 먼저 등록된 농가**를 재사용. `usable`이 둘 이상이면 `duplicates`에 남긴다.
4. 사유: 같은 구분이 없으면(`usable`이 구분 모름) `applicant-type-unknown`(needsReview), 같은 구분이 둘 이상이면 `exact-multiple`(폼은 needsReview 아님), 하나면 `exact`.
- 화면 후보는 `decision.candidateIds` = **정확 일치 전부**(구분이 다른 것 포함, `usable` 밖의 것 포함). picker는 T1이 고른 ID(`decision.farmerId`)에 「자동 연결 · 가장 먼저 등록」 표시, 같은 이름의 나머지에는 구분 관계(같음/모름/다름)를 붙여 구분해 보여 준다.

**대안(채택 안 함)**: ① 목업대로 (b)(c)도 기본 새 농가 — Enter·Esc가 자동 재사용을 뒤집어 중복 농가를 만든다(이전 규칙이 모달을 막았던 이유). ② 기본은 자동 농가, Esc는 새 농가 미확인 — 닫기만으로 쪼개진다. ③ (b)(c)에서 「새 농가」 버튼 자체를 없앰 — 직원이 동명이인임을 아는 경우를 막는다. 남겨 두되 기본은 아니다.

**소유자 확인(Q-M1b, §7)**: 목업 표는 (b)(c)도 「기본 선택 새 농가」로 보였으나, 소유자가 2026-12-14 자동 연결 농가를 기본으로 확정했다(Esc = 자동 결과). 하위 항목은 개별 답이 없어 아래 제안대로 진행한다:
- Q-a 구분 모름에서 직원이 자동 농가를 **확인(Enter·버튼)**하면 이번 `applicant-type-unknown` 표시를 지운다(다른 사유와 같은 「확인 = 이번 사유 제거」, m3). 지우지 않는 안도 가능.
- Q-b 정확 일치 여럿을 Esc로 닫으면 T1(폼)에는 없던 `exact-multiple` 표시가 생긴다(직원이 중복 후보를 보고도 확인하지 않음 → 다른 사유의 「미확인 = 증거 승계」와 같게). 표시 없이 두는 안도 가능.
- Q-c 별칭은 생기지 않는다(정확 일치라 같은 키). 따라서 같은 신청인이 다시 오면 **모달이 또 뜬다** — 구분 모름은 마스터 구분이 채워질 때까지, 정확 일치 여럿은 T5 병합 때까지. §6 위험.

## 1. 저장 파이프라인

### 1.1 (a) 저장 전 선택 vs (b) 저장 후 재링크

| | (a) 저장 전에 선택을 받아 넘긴다 | (b) 새 ID로 저장한 뒤 재링크 |
| --- | --- | --- |
| 마스터 | 선택이 끝난 뒤 쓴다. 후보를 고르면 새 농가를 만들지 않는다 | 새 농가를 먼저 만든다 → 후보를 고르면 쓰이지 않는 농가가 남는다(추가 전용 저장소라 지울 수 없음) |
| 시료 저장 | 한 번 | 두 번. 둘째가 실패하면 레코드는 새 ID, 직원은 후보에 묶었다고 안다 |
| 그룹 | 한 번의 `linkGroup`으로 그룹 전체가 같은 ID(T1 계약) | 멤버를 다시 바꾸는 경로가 하나 더 생긴다 |
| 「돌아가기」 | 가능 | 불가 |
| 비용 | 제출 경로에 `await` — 대상 재검증(§1.6)·중복 제출 방지 필요 | 제출 경로 그대로 |

**고른 것: (a).** 보장 범위는 「**후보를 고르기 전에 불필요한 신규 농가를 만들지 않는다**」로 한정한다. 시료 저장 실패 뒤 남는 농가·별칭은 T2가 허용한 범위와 §1.7을 따른다.

### 1.2 흐름 — 준비(async)와 확정(동기)을 나눈다 (F1)

async 함수가 마스터 확정까지 끝내고 반환하면, 호출자가 그 Promise를 기다리는 경계 자체가 양보(yield)라 확정과 시료 적용이 같은 동기 구간이 될 수 없다. 그래서 **async 부분은 마스터를 쓰지 않는다.**

`FarmerFormLink.prepareInteractive(newLogs, oldLogs, ctx)` (새, async) → `null`(취소) 또는 `Prepared`:

1. 키 불변 수정 → 확정 때 T2 `prepareForSave`를 부르는 `Prepared`(모달 없음).
2. **미리보기**: `FarmerLink.linkGroup(newLogs, { ...opts, store: dryStore })`. `dryStore.read`는 실제 마스터를 읽고 `write`는 아무것도 하지 않는다.
3. 미리보기 결과에서 **증거 스냅샷**(§1.3)을 만든다. §0 조건이 아니면 확정 때 T2 `prepareForSave`를 부르는 `Prepared`.
4. 조건이면 `FarmerCandidatePicker.pick(evidence, ctx)`(§2). reject하지 않는다.
5. `cancelled`(「접수 화면으로 돌아가기」) → `null`. 호출자는 저장하지 않고 폼을 그대로 둔다.
6. 선택을 담은 `Prepared`를 돌려준다. **여기까지 마스터·시료 쓰기 0회.**

```text
Prepared.commit(hooks) — 동기. 반환 전까지 양보하지 않는다
  hooks.validate(): { ok: true } | { ok: false, reason }   // 대상·연도·번호 재검증(§1.6, 토양 §1.6.1)
  hooks.apply(records): { localSaved: boolean }            // ID 재조회 → 목록 적용 → 시료 로컬 쓰기(§1.7)
  순서: validate → (실패면 무쓰기로 { aborted: reason } 반환)
        → 확정 linkGroup(store: mergingStore, choice) 또는 T2 prepareForSave  // 마스터·별칭 쓰기는 여기서 처음
        → apply(records) → { result, masterReceipt, localSaved } 반환
```

- 실행 주체는 폼(호출자)이다: `const prepared = await this.linkFarmerRecordsInteractive(...); if (!prepared) return; const out = prepared.commit({ validate, apply });` — `await`가 풀린 뒤 `commit` 호출까지, 그리고 `commit` 안은 모두 동기다. 다른 작업(클라우드 동기화 등)은 `await` 재개 **전**에만 끼어들 수 있고, 그 변화는 `validate`가 마스터 쓰기 전에 본다.
- `commit` 호출 전에는 마스터를 쓰지 않는다(미리보기 dry 저장소만). `commit`은 한 번만 실행된다: **진입 즉시** consumed로 바꾸고(훅을 부르기 전), validate 중단·예외, 확정 예외, apply 예외, `localSaved=false` 뒤에도 같은 객체를 다시 부르면 던진다. 재제출은 스냅샷·미리보기부터 새 `Prepared`를 만든다 (S2).
- 클라우드 업로드(Firestore)는 `apply`가 로컬 영수증 `true`를 얻은 뒤 시작하는 비동기 후속이다 — 무쓰기 계약은 마스터·시료 로컬 쓰기에 대한 것이다.

「아무것도 쓰지 않음」의 범위: 취소·중단 때 **마스터(`farmers`)와 시료 저장소(localStorage 시료 키·Firestore)**는 바뀌지 않는다. 미리보기는 ID 난수를 소비하고 dry `write`를 호출하며(충돌 시 재시도 포함), 기기 ID 키 `farmerDeviceId`가 없으면 만들어질 수 있다 — T2에서 경계 전 저장도 그렇다(SAMPL-1-190 검증 기록).

### 1.3 미리보기 증거 — 현재 판정과 과거 확인 표시를 나눈다

T1 레코드의 `farmerReview.candidateIds`는 과거 후보와 이번 후보의 **합집합**이라(`farmer-link.js` `readPriorReview`·`reviewFields`) 화면 입력으로 쓸 수 없다. T1 `GroupResult`에 **덧붙이는 필드**(기존 필드·동작 불변):

`decision: { reason, action, candidateIds, basis, farmerId }` — registry 판정 그대로(이번 판정의 후보만). `farmerId`는 reuse일 때 T1이 고른 농가, new면 `null`(M1b 추가 — picker 기본 선택). linked·unlinked(판정까지 간 경우)에만 있다.

FFL이 만드는 증거(메모리에만 둔다 — 로그·저장 금지):

```text
evidence = {
  current: { reason, action, autoId, candidateIds, basis, signature },   // decision + linkSignature(T2, 연결 기준·키·구분). autoId = reuse의 farmerId
  prior:   { reasons, candidateIds }                     // 입력 레코드의 farmerReview 중 연결 확인 사유만
}
```

- picker에는 `current.candidateIds` 중 현재 마스터에 같은 basis로 있는 ID만 준다. 과거 후보는 화면에 나오지 않는다.
- `choice = { kind: 'new' | 'farmer', farmerId?, confirmed, evidence }`.

### 1.4 T1 확장 — `opts.choice` (없으면 지금과 같다)

기존 ID가 없는 그룹에만 적용한다(있으면 무시). 확정은 최신 마스터로 다시 판정하고 아래 표로 끝낸다. 「승계」 = `evidence.current.reason`·`candidateIds`를 **이전 확인 표시처럼** 레코드 `farmerReview`에 합친다(새 사유 코드 없음, T1 허용 목록·형식 검사 그대로). `evidence.prior`는 레코드에 이미 있으므로 T1이 그대로 보존한다.

| 확정 시 상황 | `farmer` 선택 | `new` 확인(버튼) | `new` 미확인(Esc·바깥·picker 실패) |
| --- | --- | --- | --- |
| new, 판정 사유·서명이 증거와 같고 고른 ID가 이번 후보이며 마스터에 같은 basis | 고른 ID, `farmerBasis` = 레코드 근거, 이번 사유 제거·과거 유지, 별칭(§1.5), `reason: 'chosen'` | 새 ID, 이번 사유·후보 제거, 과거 유지 | 새 ID + 이번 사유·후보(T2와 같음) |
| new, 후보 집합만 바뀜(고른 ID는 여전히 후보) | 위와 같음(직원이 확인한 ID다) | 위와 같음 | 위와 같음 |
| new, 사유가 바뀜(예: `name-only` → `applicant-type-mismatch`) | 고른 ID가 새 판정의 후보면 연결하되 **새 사유는 유지**(직원이 본 근거가 아니다) / 아니면 아래 행 | 새 ID, 새 사유 유지 + 증거 승계 | 새 ID, 새 사유 + 증거 승계 |
| new, 고른 ID가 후보에서 빠짐(삭제·basis 변경·내용 변경으로 키 불일치) | 새 ID + 현재 사유 + **증거 승계**, `reason: 'candidate-missing'` → 경고 토스트 | 해당 없음 | 해당 없음 |
| new + 후보 0건(`no-match`, 마지막 후보 삭제) | 위 행과 같다 — 증거 승계 | 새 ID, 표시 없음(직원이 새 농가를 확인함), 과거 유지 | 새 ID + **증거 승계**(T2라면 표시가 없었을 경우도 남긴다) |
| reuse로 바뀜(다른 창이 정확 일치를 만듦) | **자동 판정 우선** — 재사용. choice 무시, 증거 승계 | 같음 | 같음 |
| 마스터 손상·읽기 실패·`mergedInto` 있는 농가(registry `TypeError` → `master-corrupt`) | T1 미연결 + 경고(T2 그대로). 증거 승계 | 같음 | 같음 |
| ID 생성 실패·쓰기 실패 | T1 미연결 + 경고. 증거 승계 | 같음 | 같음 |

- 「서명」은 T2 `linkSignature`(연결 기준·키·구분)다. 미리보기 뒤 입력이 바뀔 수 없지만(폼이 모달 뒤에 갇힌다) 확정 입력을 보증하는 검사로 둔다. 다르면 고른 ID가 아직 후보여도 **쓰지 않는다**(fail-closed, 「사유가 바뀜」 행의 연결 허용보다 우선): 자동 판정 그대로 + 현재 사유 + 증거 승계, 결과 `reason: 'choice-stale'` → 경고 「고른 뒤 입력 정보가 바뀌어 선택을 쓰지 않았습니다 — 자동 판정대로 저장했고 확인 필요 표시가 남습니다」(M1 리뷰 S1, 후보 소실과 구분). **예외 — 미리보기 new → 확정 reuse**: 서명이 달라도 `choice-stale`을 내지 않고 아래 「reuse로 바뀜」 행대로 자동 재사용 + 증거 승계로 끝낸다(선택은 어차피 쓰지 않으므로 고른 ID 오연결·시료 손실이 없다, `applyChoice` 첫 분기). `choice-stale`은 확정이 new이거나 미리보기가 reuse였던 경우에만 나온다(2차 코드 리뷰 S1′).
**미리보기가 reuse였던 경우(M1b, §0 (b)(c))** — 증거 `current.action === 'reuse'`:

| 확정 시 상황 | `farmer` 선택(자동 농가 확인 또는 다른 후보) | `new` 확인(버튼) | 미확인(Esc·바깥·picker 실패) |
| --- | --- | --- | --- |
| reuse, 사유·서명이 증거와 같고 고른 ID가 이번 후보이며 마스터에 같은 basis | 고른 ID(자동 농가가 아니어도 — **자동 재사용을 직원 선택이 이긴다**), 이번 사유 제거·과거 유지(Q-a), 별칭은 같은 키라 보통 없음, `reason: 'chosen'` | 새 ID, 이번 사유·후보 제거, 과거 유지 | T1 결과 그대로(자동 농가) + **증거 승계**(Q-b) |
| reuse, 사유가 바뀜(`exact-multiple` ↔ `applicant-type-unknown`·`exact`) | 고른 ID가 새 판정 후보면 연결하되 새 사유 유지 / 아니면 아래 행 | 새 판정 그대로(자동 우선) + 증거 승계 | 같음 |
| 고른 ID가 후보에서 빠짐 | **새 판정 그대로(자동 재사용)** + 증거 승계, `reason: 'candidate-missing'` → 경고 토스트(「고른 농가를 찾지 못해 자동 연결된 농가로 저장했습니다」) | — | — |
| new로 바뀜, **고른 ID는 여전히 새 판정의 후보**(예: 고른 A의 구분이 null → 법인으로 바뀌어 `applicant-type-mismatch`) | 고른 ID 연결(m5와 같다) + **새 사유 유지** + 증거 승계, `reason: 'chosen'`. 후보 소실이 아니다 | 새 ID + 새 사유 유지 + 증거 승계 | 새 판정 그대로(새 ID) + 새 사유 + 증거 승계 |
| new로 바뀜, 고른 ID가 후보에서 빠짐(삭제·키 불일치) | 위 「new」 표의 「고른 ID가 후보에서 빠짐」 행(새 ID + 현재 사유 + 증거 승계, `candidate-missing`) / 후보 0건이면 「후보 0건」 행 | 위 표의 해당 행 | 위 표의 해당 행 |
| 마스터 손상·쓰기 실패 | 위 표와 같다 | 같음 | 같음 |

- 이전 표의 「reuse로 바뀜 → choice 무시」는 **미리보기가 new였던** 경우에만 남는다(직원이 본 화면이 새 농가 판정이었다).
- 고른 A가 삭제되고 B만 남아 최신이 `reuse/exact`가 되는 경우는 「고른 ID가 후보에서 빠짐」 행이다 — B 자동 연결 + `candidate-missing` + 이전 증거 유지. 서명 불일치·손상·`mergedInto`는 위 표의 별도 행을 따른다.
- 구분이 **알려지고 다른** 후보를 골라도 연결한다(m5). 마스터 구분은 바꾸지 않는다.

- 상태성 사유·`proposedBasis`는 T1대로 매 호출 다시 계산한다(승계 대상 아님). 기존 ID가 있는 그룹은 §0에서 제외라 `proposedBasis` 경로와 겹치지 않는다.

### 1.5 별칭

- `registry.addAlias`: 신청인 기준은 입력한 이름·전화, 생산자 기준은 생산자 이름. 같은 키면 무변경(`name-only`만 실제로 별칭이 생긴다).
- 바뀐 농가는 `updatedAt = new Date(now).toISOString()`로 `store.write`. 마스터의 현재 이름·전화·구분은 바꾸지 않는다(§3.6.3 5항).
- 별칭 쓰기 결과를 나눈다: 저장소 쓰기 예외(용량 등) → **연결 유지**, 경고 `alias-write-failed`(사유·레코드 id). 재읽은 마스터 손상·같은 ID 핵심 필드 충돌(§1.8) → 별칭 오류로 감추지 않고 T1 `storage-write-failed` 미연결 + 경고(증거 승계).

### 1.6 대상 재검증 — 모달 대기 뒤 (R1)

모달이 열린 동안에도 백그라운드 클라우드 동기화가 `this.sampleLogs`를 다른 배열로 바꾼다(`BaseSampleManager` 동기화 `smartMerge` 경로). 연도는 오버레이가 연도 선택을 가리지만 코드 경로(`syncYearSelects`)로 바뀔 수 있다.

**제출 시 스냅샷**(`await` 전에 잡는다):

```text
snap = { year: selectedYear, mode: 'new' | 'edit' | 'group-edit',
         editId, groupId, memberIds: 정렬된 옛 멤버 id,
         memberPrints: id → 옛 레코드 JSON (수정 전 원본) }
```

**검증 시점**: `commit` 안 맨 앞 — 확정 `linkGroup`(마스터 쓰기) **전**에 한 번. 이후 적용까지는 같은 동기 구간이라 다시 할 변화가 없다. 적용 단계는 대상을 **ID로 다시 찾는다**(아래). 시험은 「쓰기 전에 검증했는가」와 「검증에서 적용까지 양보하지 않는가」를 본다(§5).

| 검사 | 실패 시 |
| --- | --- |
| `selectedYear === snap.year` | **무쓰기 중단**, 폼 보존, 토스트 「기다리는 동안 연도가 바뀌었습니다. 다시 저장해 주세요.」 |
| 수정 대상(`editId`)이 현재 목록에 **ID로** 있음 | 없으면 기존 `notifyEditTargetMissing`(편집 대상 사라짐 안내·편집 해제). 쓰기 없음 |
| 대상·옛 멤버의 현재 레코드 JSON = `memberPrints` | 다르면 무쓰기 중단, 폼 보존, 「다른 곳에서 이 접수가 바뀌었습니다. 다시 저장해 주세요.」 |
| 그룹 멤버 집합(현재 목록에서 `groupId`인 레코드 id) = `memberIds` | 늘거나 줄면 위와 같은 중단 |
| 신규: 연도만 검사. 토양은 §1.6.1 | — |

- 적용은 인덱스를 캡처해 쓰지 않는다 — **적용 직전 ID로 다시 찾는다**(`findIndex(String(l.id) === id)`).
- 자동 재시작은 하지 않는다. 다시 저장하면 삭제 `confirm`·미리보기·모달을 처음부터 다시 거친다.
- `_submitting`과 버튼 `disabled`는 모든 종료 경로(저장·취소·중단·예외)의 `finally`에서 푼다.
- 수정·신규 판정은 모달 뒤의 `this.editingId`가 아니라 **`snap.mode`**로 한다(중금속은 지금 `editingId`로 분기한다).
- 이것은 T3가 만드는 긴 `await` 구간의 계약이다. T2 동기 구간의 동시성은 범위 밖.

#### 1.6.1 토양 접수번호 재검사 (F2)

모달을 기다리는 동안 다른 접수(다른 `groupId`)가 동기화로 들어와 같은 번호를 차지할 수 있다. 대상 스냅샷은 다른 접수를 보지 않으므로 따로 검사한다.

- 토양 **신규·단건 수정·그룹 수정 모두** `validate`에서 최신 로컬 목록(`this.sampleLogs`, 현재 연도 버킷)으로 기존 `findDuplicateReceptionNumbers`를 다시 돌린다. 같은 경지구분·기준번호(일반번호, F번호·하위번호는 기준번호) 규칙과 수정 때의 제외 정책(단건은 자기 `id`, 그룹은 자기 `groupId`)은 기존 호출과 같다.
- 충돌하면 자동 재부여하지 않는다 — 기존 충돌 안내를 띄우고 **마스터 쓰기 전에** 중단, 폼 보존.
- 클라우드 확인은 다시 하지 않는다(이미 로컬에 도착한 충돌만 잡는다).

### 1.7 시료 저장 실패와 안내 시점 (R4)

현재 `saveLogs`는 용량 초과 때 토스트 후 `undefined`로 끝나고 `persistRecords`는 결과를 돌려주지 않는다. 호출자는 확인 없이 성공 안내·폼 초기화를 한다.

- `saveLogs`·`persistRecords`는 `async`지만 본문에 `await`가 없어 지금 용량 초과가 `undefined`로 끝난다. `return this.saveLogs()` 뒤 동기 `=== false` 검사는 Promise라 실패를 놓친다. 그래서 **동기 로컬 영수증을 분리한다**: `saveLogsLocal()`(공통·토양 오버라이드) — 연도 버킷 `setItem` 직후의 성공 여부를 `true`/`false`로 돌려준다. 영수증은 `setItem` 바로 뒤에 정하고, 그 뒤의 저장 후 훅(`onAfterSave` 류)·토양 `sessionStorage` 기록 실패는 시료 저장 실패로 보지 않는다(로그만). 기존 `saveLogs`는 이것을 불러 쓰고 기존 동작(토스트 포함)을 유지한다.
- T3 `apply`는 `saveLogsLocal()`을 동기로 부르고, `true`일 때만 클라우드 저장·삭제(기존 `persistRecords`의 클라우드 부분)를 시작한다.
- `false`면 **메모리 목록을 적용 전으로 되돌리고**(재제출 때 중복 행이 생기지 않게), 폼·편집 상태를 보존하고, 성공 안내·폼 초기화를 하지 않는다. 토양 주소 검증 등 저장 후 작업은 `true` 뒤에만 시작한다.
- 안내는 **한 번**, 시료 실패가 최종 안내다(같은 저장의 서비스 경고 `alias-write-failed`·T2 경고는 내지 않는다). 문구는 `commit`이 돌려준 **마스터 영수증**(메모리, `masterReceipt: { newFarmer: boolean, aliasAdded: boolean, aliasFailed: boolean }`)으로 정한다 — 선택 종류만 보고 「기록됨」을 말하지 않는다:

| 영수증 | 문구 — 용량 초과(`localQuota`)일 때. 앞부분은 공통: 「저장 공간이 부족해 접수를 저장하지 못했습니다.」. 용량 초과가 아닌 저장 예외(접근 차단 등)는 앞부분 「접수를 저장하지 못했습니다.」, 「공간을 정리한 뒤」 대신 「저장소 접근 상태를 확인한 뒤」(M1 리뷰 F4) |
| --- | --- |
| `aliasAdded` | 「고른 농가에 새 번호만 기록됐습니다 — 공간을 정리한 뒤 다시 저장해 주세요.」 (재시도 때 자동 연결을 약속하지 않는다, N1) |
| `aliasFailed` | 「접수와 새 번호 모두 기록되지 않았습니다 — 공간을 정리한 뒤 다시 저장해 주세요(후보를 다시 고릅니다).」 |
| 별칭 없음(생산자·구분 불일치 선택, 새 농가) | 「공간을 정리한 뒤 다시 저장해 주세요.」 (농가 기록 주장 없음) |

- 남은 별칭·새 농가는 **허용**한다. 마스터를 통째로 되돌리지 않는다(그사이 다른 창이 더한 별칭까지 지울 수 있다). 별칭은 직원이 확인한 근거다.
- 재시도: `name-only`에서 고른 후보가 **같은 구분**이면 별칭 덕에 다음 판정이 재사용(`exact`)이 되어 모달 없이 같은 농가로 묶인다. **어느 한쪽 구분 모름**이면 다음 판정은 `applicant-type-unknown` 재사용이라 M1b 규칙(§0 (b))으로 모달이 다시 뜨고 그 농가가 처음 선택돼 있다. **알려진 다른 구분**이면 별칭이 있어도 T1이 `applicant-type-mismatch`로 판정해 모달이 다시 뜬다(N1). 생산자·구분 불일치는 별칭이 생기지 않아 모달이 다시 뜬다 — 선택을 저장해 두지 않는다(같은 화면에서 다시 고른다).
- 성공 토스트(「선택한 농가(FM-…)에 묶어 저장했습니다」 등)는 **로컬 저장 `true` 확인 뒤**에만 띄운다.

### 1.8 별칭 합치기 — 병합 저장소 확장 (R6)

T2 `createMergingStore.write`는 같은 ID가 다른 내용이면 던진다. T3 규칙:

| 항목 | 규칙 |
| --- | --- |
| 허용 차이 | 같은 ID에서 `aliases`·`updatedAt`만 다를 때. 그 밖의 필드(이름·전화·구분·basis·주소·createdAt·createdBy·mergedInto)가 다르면 지금처럼 던진다 |
| 별칭 키 | basis별 registry 키 — applicant = `applicantKey(normalizeName(name), normalizePhone(phoneDigits))`, producer = `normalizeName(name)` |
| 합집합 | 재읽은(latest) 별칭 순서 유지 + 들어온 것 중 latest에 없는 키를 뒤에 덧붙임 |
| 같은 키 충돌(표기·`until` 등 다름) | **latest 항목을 그대로 둔다**(먼저 기록된 쪽). `until`은 키·판정에 쓰지 않는다 |
| 키를 만들 수 없는 별칭 | 던진다 → §1.5 미연결 처리 |
| `updatedAt` | ISO(오프셋 포함) 또는 epoch ms를 `FarmerId.entryTimeMs`로 읽어 큰 값. 쓸 때는 큰 쪽의 원래 값을 그대로 |
| `updatedAt` 없음·불량(`NaN`) | 양쪽 유효 → 위 규칙. 하나만 유효 → 유효한 값. 둘 다 불가 → **latest 값을 그대로 둔다**(없으면 없음). registry 검증은 `updatedAt`을 보지 않으므로 이 규칙이 유일한 기준이다 |
| 합친 결과 검증 | 쓰기 전 `FarmerRegistry.findDuplicateFarmers(merged)` — 실패면 던지고 저장소 무변경 |
| 잔여 한계 | 재읽기와 `setItem` 사이의 틈은 T2와 같다(측정하지 않음). Firestore 별칭 병합은 T6 |

## 2. 공용 후보 표시 모듈 — `src/shared/farmer-candidate-picker.js` (새, `// @ts-check` IIFE)

### 2.1 공개 API

| 함수 | 입력 | 출력 |
| --- | --- | --- |
| `pick(evidence, ctx)` | `evidence`(§1.3), `ctx`: `{ basis, sampleType, readMaster, readRecords?, document? }` | `Promise<{ choice: 'auto' \| 'new' \| farmerId, confirmed: boolean, failed?: true } \| { cancelled: true }>`. **reject하지 않는다** — 내부 예외는 `{ choice: 'auto', confirmed: false, failed: true }` |
| `buildCandidateViews(candidateIds, master, records, basis)` | 순수 | `[{ id, name, phoneMasked, area, lastDate, coApplicant, counts }]` — 마스터에 같은 basis로 없는 ID는 뺀다 |
| `maskPhone(digits)` | 숫자 문자열 | 빈 값 `(전화번호 없음)`, 4자리 이상 `***-****-` + 뒤 4자리, 1~3자리 `***` |
| `maskName(name)` | 이름 | 계획서 §5 규칙(첫 글자 + 나머지 `*`) |
| `regionOf(address)` | 주소 | §2.3 — 행정구역만, 못 뽑으면 더 짧게 |
| `open(model, document)` | 화면 모델 | `pick`과 같은 Promise. DOM만 다룬다 |

`pick`은 `buildCandidateViews` → 화면 후보가 §0 최소 건수 미만(0건, 또는 (c)의 1건)이면 모달 없이 `auto` 미확인 → `open`.

M1b — 미확인의 뜻을 하나로 정한다: **Esc·바깥·picker 실패·화면 후보 부족 = 「직원 결정 없음」 = 확정 때 자동 판정 그대로 + 증거 승계.** (a)에서는 자동 판정이 새 농가라 지금과 결과가 같고, (b)(c)에서는 자동 농가다. 반환값은 `{ choice: 'auto', confirmed: false }`(지금의 `'new'` 미확인을 대체), `Choice.kind`에 `'auto'`를 더한다(새 사유 코드 아님). `'new'`는 「새 농가」를 **눌렀을 때만** 쓴다.
`open`의 모델에 `defaultId`(= `evidence.current.autoId` 또는 `'new'`)와 후보별 `auto: boolean`·`typeRelation: 'same' | 'unknown' | 'different' | null`을 더한다.

### 2.2 후보 상세 — 출처와 노출 범위

| 항목 | 출처 | 표시 |
| --- | --- | --- |
| 이름 | 마스터 `name` | 원문 |
| 전화(신청인 기준) | 마스터 `phoneDigits` | 뒤 4자리(기본안 D1). 별칭 번호는 보이지 않는다 |
| 지역 | 최근 레코드 주소(신청인 `address`, 생산자 `producerAddress`), 없으면 마스터 `address` | `regionOf` |
| 최근 접수일 | 그 ID 레코드의 `date`(없으면 `createdAt`) 최댓값 | `YYYY-MM-DD` |
| 함께 접수한 신청인(생산자 기준만) | 가장 최근 레코드의 `name`, 생산자와 다를 때만 | `maskName` |
| 접수 건수(신청인 기준) | 타입별 개수 | 「접수 3건 · 토양 2, 수질 1」 |
| 농가 ID | 마스터 `id` | 원문 |

- 레코드 출처(`readRecords` 기본): localStorage `^(soil|water|pesticide|compost|heavyMetal)SampleLogs_\d{4}$` 중 연도 ≥ 2026 버킷(§3.6.4 (다))을 `safeParseArray` 방식으로 읽고 `farmerId`가 후보 ID인 레코드만. **`farmerId`가 있는 레코드만 쓰므로 2026 이전 기록은 후보에 나타날 수 없다**(Q13). 다른 기기의 최신 마스터·별칭은 보장하지 않는다(로컬 마스터, T6 전).
- 레코드가 없으면(캐시 정리 등) 마스터 값 + 「최근 접수 정보 없음」.
- 로그·토스트·`farmerReview`에 이름·전화·주소를 쓰지 않는다. 모달은 닫힐 때 DOM에서 **제거**한다.

### 2.3 지역 표시 — `regionOf` (R3)

우편번호(`^\(?\d{5}\)?`)·쉼표·괄호 안 내용을 지우고 공백으로 나눈 뒤, 앞에서부터 **아래 순서의 행정구역 토막만** 받는다. 순서가 어긋나거나, 숫자가 들어 있거나, `로`·`길`로 끝나거나, 한글만이 아닌 토막을 만나면 거기서 멈춘다.

1. 시·도(선택): `…특별시|…광역시|…특별자치시|…특별자치도|…도` 또는 약칭 목록(서울·부산·대구·인천·광주·대전·울산·세종·경기·강원·충북·충남·전북·전남·경북·경남·제주)
2. 시·군·구(0~2개): `…시|…군|…구`
3. 읍·면·동(선택): `…읍|…면|…동`
4. 리(선택): `…리`

시·군·구 없이 읍·면·동으로 넘어가는 것은 시·군이 없는 세종(`세종특별자치시`·`세종`)에서만 허용한다. 그 밖에 시·군·구가 하나도 없으면(시·도만이거나 아무것도 못 뽑음) 「지역 정보 없음」.

| 입력(합성) | 표시 |
| --- | --- |
| `경상북도 봉화군 봉화읍 내성리 123-4` | 경상북도 봉화군 봉화읍 내성리 |
| `경북 봉화군 봉화읍 123-4` (리 생략, 지번) | 경북 봉화군 봉화읍 |
| `경북 봉화군 봉화읍 봉화로 123 401호` (도로명) | 경북 봉화군 봉화읍 |
| `경북 봉화군 봉화로 123` | 경북 봉화군 |
| `서울특별시 종로구 종로1가 1` | 서울특별시 종로구 (「종로1가」 숫자) |
| `세종특별자치시 조치원읍 신흥리 10` | 세종특별자치시 조치원읍 신흥리 (세종 예외) |
| `충청북도 청주시 흥덕구 복대동 12` | 충청북도 청주시 흥덕구 복대동 |
| `(36210) 경북 봉화군 봉화읍, 내성리` | 경북 봉화군 봉화읍 내성리 |
| `봉화군` / `경북` / `` / `abc 123` | 봉화군 / 지역 정보 없음 / 지역 정보 없음 / 지역 정보 없음 |

수락 기준: 표의 모든 행과 무작위 지번·건물번호·호수를 붙인 주소에서 **결과에 숫자가 없고 `로`·`길`로 끝나는 토막이 없다.**

### 2.4 화면·접근성 (Electron·웹 공통)

- `role="dialog"`, `aria-modal="true"`, `aria-labelledby`·`aria-describedby`. 후보는 `role="radiogroup"` 라디오. 처음 선택은 `defaultId` — (a)는 첫 항목 「새 농가로 등록 (기본)」, (b)(c)는 T1이 고른 농가(「자동 연결 · 가장 먼저 등록」 태그, 목록 맨 위 후보). 「(기본)」 태그는 처음 선택된 항목에만 붙는다.
- (b)(c) 안내 문구: 구분 모름 「이름·전화가 같은 농가가 있습니다. 개인/법인 구분을 확인하지 못해 자동으로 연결했습니다 — 맞으면 그대로 저장하세요.」, 정확 일치 여럿 「이름·전화가 같은 농가가 여러 건입니다. 가장 먼저 등록된 농가에 자동으로 연결했습니다 — 다른 농가라면 골라 주세요.」
- 5개 타입 CSS의 `.modal`·`.modal-overlay`·`.modal-content`를 쓴다(5개 `*-style.css`에 있음). 모듈이 `document.body`에 만든다 — `index.html`은 바꾸지 않는 것이 목표.
- 문자열은 **모두 `textContent`**. `innerHTML`이 필요하면 본문 `escapeHTML`, 속성 `escapeAttr`(`escapeHTML`은 따옴표를 통과시킨다). `textContent`에 미리 `escapeHTML`한 값을 넣어 엔티티가 이중으로 보이지 않게 한다.
- 키보드: 열리면 **처음 선택된 항목**에 포커스, Tab/Shift+Tab 트랩, 화살표는 라디오 기본, Enter = 선택 항목으로 저장(confirmed), Esc = 미확인(자동 판정 그대로). 닫히면 포커스를 제출 버튼으로.
- 버튼: 「접수 화면으로 돌아가기」(cancelled), 「새 농가로 저장」/「선택한 농가에 묶어서 저장」. 바깥 클릭 = Esc(기본안 D3). 단 모달이 열린 뒤 `OUTSIDE_CLICK_GRACE_MS`(450ms) 동안의 바깥 클릭은 무시한다 — 제출 더블클릭의 둘째 클릭이 오버레이에 닿아 후보를 보지 못한 채 저장되던 e2e 관찰. Esc·Enter·버튼은 즉시 동작. 경과는 단조 시계(`performance.now()`)로 재고, 무시하는 클릭이 포커스를 모달 밖으로 빼지 않게 한다(mousedown 취소 + 포커스 복원).
- Promise는 한 번만 resolve(연속 Enter). 정리(DOM 제거) 중 예외가 나도 resolve되고 가드가 풀린다.
- 목업과 다른 점: ① 목업은 Esc·바깥 닫힘을 「표시 없는 새 농가」로 처리했다. 계획은 확정 규칙대로 「자동 판정 + 확인 필요」((a)에서는 새 농가 + 확인 필요). ② 목업 표는 구분 모름·정확 일치 여럿도 기본 새 농가로 보인다. 계획은 T1 자동 농가를 기본으로 한다(§0.1, Q-M1b).

## 3. 장애 범위와 안내 (R5)

안내 토스트는 **반환된 결과로만** 정한다(`noticeFor(result)` 한 곳). 결과에 없는 「새 농가」·「확인 필요」를 말하지 않는다. 경고는 저장 1회당 최대 1회, 개인정보 없음.

| 실패 종류 | 실제로 저장되는 것 | 안내 |
| --- | --- | --- |
| **UI 실패** — picker 모듈 미로드, 렌더·로드 예외, `pick` 내부 예외 | 확정이 미확인(`auto`)으로 진행 → (a) 보통 새 ID + 확인 표시, (b)(c) 자동 농가 + 확인 표시(증거 승계) | 결과가 linked·created면 「후보 화면을 열지 못해 새 농가로 저장했습니다 — 확인 필요 표시가 남습니다」, 재사용이면 「후보 화면을 열지 못해 자동 연결된 농가로 저장했습니다 — 확인 필요 표시가 남습니다」. 확정이 다른 결과면 아래 해당 행 |
| 화면 후보가 최소 건수 미달(0건, 또는 (c)의 1건 — 후보 ID가 마스터에서 사라짐) | 모달 없이 `auto` 미확인 → 확정 때 **최신 판정 그대로** + 증거 승계. 최종 상태는 결과로 정한다: 최신이 no-match면 새 ID, 다른 정확 일치가 생겨 reuse면 그 농가(새 마스터 쓰기 없음). 화면 후보 0건을 마스터 전체 0건으로 가정하지 않는다 | 결과가 새 ID·재사용이어도 별도 안내 없음(직원이 본 화면이 없다) |
| **연결 서비스 실패** — `FarmerFormLink` 부재(`BaseSampleManager` 가드) | 원래 레코드 그대로(신규·원래 ID가 없던 입력이면 ID·표시 없음, 기존 ID는 남는다) | T2 경고(「농가 ID를 연결하지 못했습니다 — 접수는 저장됩니다…」) |
| `FarmerLink` 부재 / 미리보기 예외 | 미리보기 단계에서 T2 `prepareForSave`로 넘어감 → 그 결과(보통 `link-error`, 원래 레코드) | T2 경고 |
| 확정 `linkGroup` 예외 | 원래 레코드 | T2 경고 |
| 마스터 손상·읽기 실패(미리보기) | 미리보기 `unlinked`/`held` → 모달 없음 → T2 미연결 + 경고 | T2 경고 |
| 마스터 손상·쓰기 실패(확정) | T1 미연결 + 증거 승계 | T2 경고 |
| 고른 후보가 사라짐 | 새 ID + 확인 표시 / 미리보기가 reuse였으면 새 판정(보통 자동 농가) + 확인 표시 | 「고른 농가를 찾지 못해 새 농가로 저장했습니다 — 확인 필요 표시가 남습니다」 / 「…자동 연결된 농가로 저장했습니다 — …」 |
| 대상 재검증 실패(§1.6) | 아무것도 쓰지 않음 | §1.6 문구 |
| 시료 로컬 저장 실패(§1.7) | 시료 없음, 마스터 변경은 남을 수 있음 | §1.7 영수증별 문구 — 같은 저장의 다른 경고보다 우선, 1회 |
| 앱이 모달 중 닫힘 | 마스터·시료 쓰기 없음 | — |
| 경계 전 | 미리보기 `before` → 모달 없음, 마스터 미접근 | 없음 |

## 4. 호출 지점과 마일스톤

### 4.1 공통

- `BaseSampleManager.linkFarmerRecordsInteractive(newLogs, oldLogs)` (새, async): `prepareInteractive`를 감싸 `Prepared` 또는 `null`(취소)을 준다. 마스터를 쓰지 않는다. 폼은 `await` 뒤 곧바로 `prepared.commit({ validate, apply })`를 부른다(§1.2). 공통 `validate` 헬퍼(`validateSnapshot(snap)`)와 `apply` 헬퍼(ID 재조회·적용·`saveLogsLocal`·실패 복원)를 Base에 두고 폼은 타입별 적용만 넘긴다. 아직 전환하지 않은 타입은 T2 `linkFarmerRecords`를 그대로 쓴다.
- 중복 제출 가드 `_submitting`은 **메서드 본체**에 둔다 — 버튼 `disabled`를 우회하는 직접 호출도 막는다. **가드 소유자는 하나**: 진입점(`submitForm`)이 가드를 잡고, 내부 호출(수질 `submitForm` → `updateSample`)은 가드를 다시 잡지 않는 내부 헬퍼(`_updateSampleInner`)를 부른다. 직접 진입(`updateSample`을 바로 부르는 경로)은 가드를 잡는 얇은 래퍼를 거친다 — 자기 가드에 막히지 않게. 오류 경계 `Promise.resolve(this.submitForm()).catch(...)`를 폼 `submit`(`BaseSampleManager.js` `setupFormEvents`), 직접 nav 클릭(수질 `:1366-1370`, 퇴비 `:788-793`, 중금속 `:1017-1019`), `requestSubmit` 경로(잔류농약 `:2892-2894`, 토양 `:4983`) 모두에 둔다.
- **원칙: 초안은 목록 밖에서 만든다 → 되돌릴 수 있는 확인(`confirm`) → `await` 선택(마스터 무쓰기) → `commit` 안에서 동기로 [재검증 → 확정 → 적용(ID 재조회) → 로컬 쓰기].**

### 4.2 마일스톤과 경로별 수락 기준

| # | 파일 | 실제 경로(현재 순서) | 수락 기준 |
| --- | --- | --- | --- |
| M0 공용 | `farmer-link.js`(`decision`·`choice`), `farmer-form-link.js`(증거·대화형·별칭 병합·`noticeFor`), `farmer-candidate-picker.js`(새), `BaseSampleManager.js`(대화형 연결·가드·`saveLogs`/`persistRecords` 반환), `types/globals.d.ts`, 5개 `*-entry.js` import, 단위시험 | — | §5 단위시험·변이, `tsc`·`check:docs` |
| M1 잔류농약 신규 | `pesticide-script.js` | `:904-940` 의뢰행 생성 → link → push → persist | 모달 대기 중 마스터·시료 무변경, N행 같은 ID, 취소·실패·재제출, 생산자 없음/같음/다름 |
| M1 잔류농약 단건·그룹 수정 | 같음 | `:804-896` oldMembers·삭제 `confirm` → **filter(`:852`)** → 재생성 → link → push·persist | filter를 `await` 뒤로 옮김(초안은 목록 밖). index 기반 재사용·중간 빈 행·축소 `confirm` 취소·늘어난 행 상태 승계 유지, §1.6 재검증 |
| **M1b 공용 + 잔류농약** (소유자 결정 2026-12-14) | `farmer-link.js`(`decision.farmerId`, 미리보기 reuse의 `choice` 적용, `auto` 종류), `farmer-form-link.js`(`evidenceOf` (a)(b)(c), 증거 `action`·`autoId`, `noticeFor` 재사용 문구), `farmer-candidate-picker.js`(`defaultId`·자동 태그·구분 관계·초기 포커스·Esc = `auto`), `pesticide-script.js`(변경 없을 것으로 예상 — 공용 경로만), 단위시험 | — | §0 (b)(c) 모달, 기본 = T1 농가, Enter = 그 농가 확인, Esc = 자동 결과 + 확인 표시, 다른 후보 선택이 자동 재사용을 이김, (a) 동작 불변, 기존 ID 수정·가져오기는 모달 없음 |
| M2 토양 신규 | `soil-script.js` | `:2522-2638` 접수번호 클라우드 확인 `await` → 초안 → link → push·persist | 기존 접수번호 검사 유지, `validate`에서 §1.6.1 번호 재검사·연도 재검증, 다필지·작물 분할·하위필지 그룹 같은 상태, 주소 검증은 로컬 저장 성공 뒤 |
| M2 토양 단건 수정 | 같음 | `:2425-2511` logIndex·existing → 클라우드 `await` → updatedLog → link → index 교체·persist | index를 ID로 재조회, 원본 변경·삭제 처리, **§1.6.1 번호 재검사(자기 id 제외)**, `addressVerified` 삭제는 초안에만, keep/held/unlinked 상태 저장 후 재독출 |
| M2 토양 그룹 수정 | 같음 | `:2213-2413` oldGroupLogs → 클라우드 `await` → **filter(`:2281`)·push(`:2382`)** → 삭제 `confirm`(취소 시 복원) → link → 다시 filter/push·persist | **초안을 목록 밖에서 만들고** 삭제 `confirm` 뒤 선택, 성공 때 한 번 적용. 모달 대기·취소 동안 원본·목록·저장소 불변(삭제→복원 방식으로 기다리지 않는다), **§1.6.1 번호 재검사(자기 groupId 제외)** |
| M3 수질 신규 | `water-script.js` | `:340-412` 초안 → link → push·saveLogs | 다행 그룹 선택·취소·실패·이중 제출 |
| M3 수질 단건·그룹 수정 | 같음 | `:735-838` oldMembers → **filter(`:778`)** → rebuilt → link·push → persist 삭제분 | filter 이동, 빈 장소·증감·legacy 배열 제거 유지. `submitForm:341-343`이 수정 Promise를 **`return await`**(가드가 먼저 풀리지 않게), 가드는 §4.1 단일 소유자 |
| M4 퇴비 신규·수정 | `compost-script.js` | `:505-584` 신규 link·push·save / 수정 **`Object.assign` 원본(`:524-536`)** → link·교체·save | 수정은 **원본 사본**에 폼 값을 적용해 기다린다. 취소 때 원본 객체·배열·localStorage 모두 그대로 |
| M5 중금속 신규·수정 | `heavy-metal-script.js` | `:300-375` 검증 → editIdx·existing → data → link → index 교체·push·save | 기존 입력 검증 유지, index 재조회, 모달 뒤 수정/신규를 **`snap.mode`**로 결정, 대기 중 편집 상태 변경 처리, 성공·실패 안내 시점(§1.7) |

- 각 마일스톤은 따로 커밋하고 리뷰·테스트 봇을 거친 뒤 다음 타입으로 간다.
- **공통 행렬**(마일스톤마다): 신규/단건/그룹(해당 타입) × 2026·경계 정확 시각·legacy `createdAt` 없음·2026/2027 혼합 그룹 × 기존 ID keep·손상 마스터 held·미연결 × picker 새 농가/선택/Esc/돌아가기/실패 × 취소 후 재제출·중복 제출 × 시료 저장 실패 × R1 경쟁(대상 삭제·앞 행 삭제·같은 ID 내용 변경·멤버 증감·연도 전환)·R2 전이(§1.4 표) × **picker resolve와 클라우드 동기화 resolve를 같은 작업에서 두 순서로 주입** — 기대값은 resolve 호출 순서가 아니라 **실행 trace**(클라우드 목록 반영 / validate / final / apply / local setItem)로 정한다: 목록 반영이 validate 앞이면 무쓰기 중단. 「commit 뒤」 대조는 commit 완료를 확인한 뒤 동기화를 resolve해 따로 만든다 (N2) × 시료 저장 실패와 마스터 영수증 조합(§1.7 표).
- 경계 전은 마스터 미접근·모달 없음·새 farmer 필드 없음이며 기존 legacy 동작을 바꾸지 않는다.
- `docs/` 재빌드·e2e 실행은 테스트 봇 몫(실제 `network-config.js` 필요). M0부터 엔트리 import가 바뀌므로 빌드가 필요하다.

#### M3 수질 — 구현 전 판단 (2026-12-14)

- **번호 재검사(§1.6.1 같은 폼 특수 검증) 넣지 않음.** 수질은 신규·수정 어디에도 접수번호 중복 검사가 없다(입력 번호를 그대로 쓰고, 비면 `generateNextReceptionNumber`). 재검사는 **기존 규칙을 대기 뒤에 다시 적용**하는 것이라 수질에는 다시 적용할 규칙이 없다. 수질에 중복 차단을 새로 두는 것은 채번 정책 변경이라 이 티켓 밖이다(소유자 판단 필요).
- **그룹 집합 검사:** 수질 수정은 옛 멤버(`editingGroupIds`)만 갈아 끼우고, 편집을 연 뒤 같은 `groupId`에 붙은 행은 그대로 둔다. 그래서 스냅샷의 `groupId`는 **제출 시점 그룹 구성이 옛 멤버와 같을 때만** 넣는다(토양 M2 D2와 같은 이유 — 다르면 다시 저장해도 늘 중단된다). 제출 시 집합이 같아 집합 검사를 켠 경우 대기 중 합류는 중단한다. 제출 전에 이미 불일치한 경우에는 추가 합류도 보존하며 저장한다.
- **가드:** `submitForm` = `runGuardedSubmit(_submitFormInner)`, 수정은 `_updateSampleInner`를 `return await`. 직접 진입 `updateSample`은 가드를 잡는 래퍼. nav 제출 버튼 클릭에도 오류 경계.
- **저장:** 수질은 `saveLogs`·`persistRecords` 오버라이드가 없다 — Base `saveLogsLocal`·`afterLocalSave`(batchSave)·`syncCommittedRecords`(삭제)를 그대로 쓴다.
- **Q-c:** 수질은 구분 선택이 필수(기본 「개인」)라 폼 쪽 구분은 비지 않는다. 반복 모달은 마스터 구분이 빈 농가(토양에서 처음 만든 농가)가 수질에 올 때 생긴다.

#### M4 퇴비 — 구현 전 판단 (2026-12-14)

- **단건만 있다.** 퇴비 접수는 한 건 = 한 레코드이고 `groupId`가 없다. 그래서 그룹 집합 검사는 쓰지 않는다(스냅샷 `groupId` = null). 대상 재검증은 단건(`editId`·원본 JSON)만 본다.
- **수정 = 원본 사본.** 지금은 `Object.assign(log, …)`로 목록 안의 원본 객체를 먼저 바꾼 뒤 연결했다. T3에서는 `{ ...log }` 사본에 폼 값을 얹은 초안으로 기다리고, commit 안에서 ID로 다시 찾아 그 자리를 교체한다. 대기·취소·중단 동안 원본 객체·배열·localStorage는 그대로다.
- **번호 재검사 넣지 않음.** 퇴비도 접수번호 중복 검사가 없다(입력 번호 그대로, 다음 번호는 `generateNextReceptionNumber` = 최댓값+1). 수질과 같은 판단 — 다시 적용할 기존 규칙이 없다.
- **저장:** `saveLogs`·`persistRecords`·`onBeforeSave` 오버라이드가 없다 — Base 그대로.
- **가드:** `submitForm` = `runGuardedSubmit(_submitFormInner)`. nav 제출 버튼 클릭에 오류 경계.
- **Q-c:** 구분 선택이 필수(기본 「개인」). 반복 모달은 구분 빈 마스터(토양에서 처음 만든 농가)가 퇴비에 올 때.

#### M5 중금속 — 구현 전 판단 (2026-12-14)

- **단건만 있다.** 한 접수 = 한 레코드, `groupId`가 없다. 스냅샷 `groupId` = null, 대상 재검증은 단건만 본다.
- **수정·신규를 한 경로가 처리한다.** 별도 수정 진입점이 없어 직접 진입 가드는 `submitForm` 하나로 충분하다. 모달 뒤에는 `this.editingId`가 아니라 `snap.mode`로 수정/신규를 가른다(대기 중 다른 접수를 편집하기 시작해도 저장 갈래가 바뀌지 않게).
- **수정 = 원본 사본.** 지금도 `{ ...existing, … }` 새 객체를 만들지만 `editIdx`를 await 너머로 들고 가면 대기 중 앞 행 삭제 시 엉뚱한 행을 덮는다. commit 안에서 원본 `id`로 다시 찾는다.
- **번호 재검사 넣지 않음.** 접수번호 중복 검사가 없다(입력 번호 그대로, 비면 최댓값+1). 수질·퇴비와 같은 판단.
- **저장:** `saveLogs`·`persistRecords`·`onBeforeSave`·`afterLocalSave` 오버라이드가 없다 — Base 그대로.
- **입력 검증 유지.** JS 검증(성명·연락처·장소·작물·채취일·항목·목적)은 첫 await 앞에서 그대로 돈다. nav 제출 버튼은 지금처럼 `checkValidity` 없이 `submitForm`을 부르고, 오류 경계만 더한다(검증 규칙을 바꾸지 않기 위해).
- **Q-c:** 구분 선택이 필수(기본 「개인」). 반복 모달은 구분 빈 마스터(토양에서 만든 농가)가 중금속에 올 때.

## 5. 시험 계획

### 단위 (vitest, jsdom)

- `farmer-candidate-picker.test.js`(새): `maskPhone`·`maskName`, `regionOf` §2.3 표 전부 + 숫자·`로`/`길` 미노출 속성 시험, `buildCandidateViews`(같은 basis 아닌 ID 제외, 최근 레코드, 2026 버킷 포함·`farmerId` 없는 레코드 제외, 함께 신청인 마스킹), 이스케이프(`<img src=x onerror=…>`·`"><script>`가 태그를 만들지 않음, 엔티티 이중 표시 없음), 키보드(초기 포커스·Tab 감기·Enter·Esc·바깥), 한 번만 resolve, DOM 제거, 정리 중 예외도 resolve, 내부 예외 → `failed`.
- `farmer-link.test.js` 확장 — 저장 후 재독출(JSON 왕복)로 확인:
  - `choice` 없음 = **기존 필드·동작 불변**(회귀). `decision`은 덧붙는 선택 필드라 비교에서 뺀다.
  - §1.4 표 각 행: 과거 후보 A·현재 후보 B(화면엔 B만, A 선택 불가), 같은 사유의 과거·현재 중첩(확인은 이번 것만 지움), 마지막 후보 삭제(증거 승계), `name-only` → `applicant-type-mismatch` 전이, 새 정확 일치 생성(재사용 우선), `mergedInto`·손상 마스터, 기존 `proposedBasis`의 상태성 재계산 유지.
  - 별칭: 추가·같은 키 무변경·`updatedAt`·쓰기 예외 시 연결 유지·핵심 충돌 시 미연결. 경고에 개인정보 없음.
- **M1b** `farmer-form-link.test.js` — `evidenceOf` 판정 표: (a) 3사유 × 화면 후보 0/1, (b) 구분 모름 × 후보 0/1, (c) 정확 일치 여럿 × 화면 후보 1/2(마스터에서 하나가 사라진 경우 1이면 띄우지 않음), `exact`·`no-match`·keep·`before`·held·import → null. 증거 `action`·`autoId`가 미리보기 `decision`과 같다.
- **M1b** `farmer-link.test.js` — 미리보기 reuse 표(§1.4 둘째 표) 각 행: 자동 농가 확인(같은 ID, 이번 사유 제거), 다른 후보 선택(그 ID, 자동 재사용을 이김, 별칭 없음), 「새 농가」(새 ID), `auto` 미확인(같은 ID + 증거 승계, `exact-multiple`이 새로 남음), 사유 전이, 고른 후보 소실(자동 판정 + `candidate-missing`), new로 전이. `decision.farmerId`가 registry 규칙(`byAge` 가장 이른 것, 같은 시각은 id 순)과 같다. 기존 (a) 행 결과 불변(회귀). N2: A 구분 null → 법인 전이에서 선택 A(연결·`applicant-type-mismatch` 유지·`chosen`)·「새 농가」(새 ID)·`auto`(새 ID + 증거 승계) 각각, A 삭제 뒤 B만 남는 대조(B 자동 연결 + `candidate-missing`). N1: 화면 후보 0건인데 최신이 다른 정확 일치 B로 reuse → picker 미표시, B 재사용, `created=false`, 이전 구분 모름 증거 보존, 새 마스터 쓰기 0 / 전체 후보가 없어 최신 no-match → 새 ID + 증거 승계.
- **M1b** `farmer-candidate-picker.test.js` — `defaultId`가 자동 농가면 그 라디오가 처음 선택·포커스, 「자동 연결」 태그는 그 항목에만, 구분 관계 표시, Enter = `{ choice: autoId, confirmed: true }`, Esc·바깥·내부 예외 = `{ choice: 'auto', confirmed: false }`, (a)는 처음 선택이 새 농가(회귀).
- `farmer-form-link.test.js` 확장: 병합 저장소 §1.8 표(서로 다른 별칭 동시 추가 보존, 같은 키 다른 표기·`until` → latest 유지, 불량 별칭 → 던짐·무변경, 핵심 필드 차이 → 던짐, ISO·epoch `updatedAt`, 합친 결과 검증 실패 → 무변경). `prepareInteractive`: §0 조건 표, 미리보기가 마스터·시료를 쓰지 않음, 증거의 현재/과거 분리, 취소 → `null`, §3 실패 행렬(picker 부재·`FarmerLink` 부재·`FarmerFormLink` 부재·미리보기 예외·확정 예외·마스터 실패 → 반환 상태와 안내 문구 일치, 경고 1회, 개인정보 없음, 저장 계속).
- `farmer-form-link.test.js` — `Prepared`: `prepareInteractive`가 반환될 때까지 마스터 쓰기 0회, `commit` 전 마스터 무변경, `validate` 실패면 마스터·시료 쓰기 0회, `commit` 두 번째 호출은 던짐, 서비스 경고와 시료 실패가 겹치면 안내 1회(시료 실패 문구). 수명(S2): validate 중단·예외·확정 예외·apply 예외·`localSaved=false` 각각 뒤 재호출이 던지고, 훅 안에서의 동기 재진입도 던진다(확정 1회).
- `farmer-form-wiring.test.js` 확장(마일스톤마다): 반환 Promise를 **실제로 await**한다(지금 시험 `:94-132`는 토양 외를 기다리지 않는다). 지연 picker로 §4.2 공통 행렬의 R1 경쟁을 주입해 대상·다른 행·마스터가 바뀌지 않고 폼이 보존되는지. picker resolve·동기화 resolve 순서 바꿈 주입(§4.2 공통 행렬). 토양은 picker 대기 중 다른 `groupId` 행 추가·기존 행 번호 변경을 주입 — 단건/그룹, 일반번호/F번호·하위번호, 다른 경지구분은 허용(경계) — A·B·마스터에 이번 제출의 쓰기 없음. 저장 실패 시험은 저장을 스텁하지 않고(`:62-63` 스텁 대신) 실제 `saveLogsLocal`에 용량 초과를 주입하고, `alias-write-failed` × 용량 초과, 별칭 없음(생산자·구분 불일치) × 용량 초과, 별칭 성공 × 용량 초과에서 §1.7 표 문구와 폼·편집 상태 보존을 확인. N1: `name-only` 후보 구분 same/different/unknown × 별칭 성공 × 용량 초과 — 저장된 마스터의 별칭, 시료 미저장·폼 보존, 실제 다음 registry 판정·모달 여부와 안내가 맞는지(different는 재선택). 저장 후 훅·`sessionStorage` 실패는 저장 성공으로 남는지. **M1b(잔류농약)**: 신청인 구분 모름(마스터 구분 있음·폼 구분 없음 또는 반대) → 모달·자동 농가 기본 선택, Enter → 같은 ID·`applicant-type-unknown` 제거(Q-a), Esc → 같은 ID·표시 유지, 다른 후보 선택 → 그 ID, 「새 농가」 → 새 ID; 정확 일치 여럿(같은 구분 2건, `createdAt`이 다른 것과 같은 것(id 순)) → 가장 이른 농가가 기본·태그, Esc → 그 ID + `exact-multiple` 표시(Q-b); 기존 ID 수정은 구분 모름이어도 모달 없음. 2026 경계(`2026-12-31T14:59:59.999Z` 모달 없음·필드 없음 / `15:00:00Z` 모달).

### e2e (Playwright, `docs/` 대상, `page.clock`으로 2027년)

잔류농약(M1):
1. 생산자 없음 → 신청인 기준, 모달 없음, 다른 타입 같은 신청인과 같은 ID.
2. 생산자 = 신청인 → 같음.
3. 생산자 다름, 같은 이름 생산자 없음 → 모달 없음, 새 ID.
4. 생산자 다름, 같은 이름 생산자 있음 → 모달, 후보에 지역(숫자 없음)·최근 접수일·마스킹된 함께 신청인. 「새 농가」 → 새 ID·이번 표시 없음 / 후보 → 그 ID.
5. 신청인 이름만 일치 → 모달 → 후보 선택 → 다음 접수에서 새 번호로 모달 없이 정확 일치(별칭).
6. 이름만 일치 → 「새 농가」 → 새 ID.
7. 후보 화면 실패(picker를 깨뜨림) → 저장됨 + 확인 표시 + 해당 안내.
8. Esc·바깥 → 새 ID + 확인 표시. 「돌아가기」 → 저장 안 됨, 폼 값 유지.
9. 키보드만으로 Tab 순환·Enter 저장.
10. 시계 KST 2026-12-31 23:59 → 모달 없음·`farmerId` 없음.
11. 후보 이름에 HTML 조각 → 글자 그대로.
12. 모달 대기 중 그룹 수정 대상 멤버를 다른 경로로 삭제(동기화 흉내) → 저장 중단 안내, 목록·마스터 불변.

잔류농약 M1b(e2e 1~12의 기대값 중 바뀌는 것 포함 — 목록 전체 개정은 M1b 코드 뒤 `m1-report.md`):
13. 신청인 구분 모름(같은 이름·전화 농가의 구분이 비어 있음) → 모달, 그 농가가 처음 선택·「자동 연결」 태그. Enter → 같은 ID.
14. 같은 상황에서 Esc·바깥 → 같은 ID + 확인 표시. 「새 농가」 → 새 ID.
15. 정확 일치 여럿(같은 이름·전화·구분 2건) → 모달, 가장 먼저 등록된 농가가 처음 선택. 다른 후보 선택 → 그 ID.
16. 같은 신청인을 다시 접수 → 모달이 다시 뜬다(Q-c, 의도된 동작).

토양~중금속: 각 타입에서 4·5·8·10·12·13·15에 해당하는 것(토양은 구분 없음, 수질·퇴비·중금속은 구분 불일치 1건 추가).

### 변이 검증 (단독 치환 → 새 시험이 죽어야 한다)

모달 조건에서 후보 수 검사 제거 / ~~reuse 판정에도 모달~~(M1b에서 삭제) / 미리보기에 실제 저장소 / 취소를 새 농가로 / Esc를 확정으로 / `textContent` → `innerHTML` / 마스킹 제거 / `regionOf`를 앞 4토막 절단으로 / **현재·과거 후보 분리 제거(합집합을 picker에)** / **증거 승계 제거** / **최신 후보 검사 제거** / 별칭 미추가 / 별칭 합집합 → 덮어쓰기 / 합친 결과 검증 제거 / **인덱스 ID 재조회 제거(캡처 인덱스 사용)** / **스냅샷 검증 제거** / **검증을 확정 `linkGroup` 뒤로** / **확정과 적용 사이에 Promise 반환을 끼움(async 확정)** — 무쓰기 중단 assertion에서 죽어야 한다 / **토양 번호 재검사 제거·신규에만 남김** / **선택 종류만 보고 「기록됨」 출력** / **`saveLogsLocal` 대신 async `saveLogs` 반환을 동기 검사** / `await`를 목록 변경 뒤로 / 중복 제출 가드 제거·`finally` 해제 제거 / 저장 실패에서 성공 토스트·폼 초기화 / 저장 실패에서 메모리 목록 미복원 / `noticeFor`가 실패 종류 무시 / 타입별 대화형 호출을 T2 호출로 되돌림.

**M1b 변이**(기존 「reuse 판정에도 모달」 변이는 뜻이 뒤집혀 삭제하고 아래로 대체): (b) 구분 모름 조건 제거 / (c) 정확 일치 여럿 조건 제거 / (c) 최소 2건을 1건으로 / reuse 중 `exact`에도 모달 / keep(기존 ID)에도 모달 / 기본 선택을 항상 새 농가로 / 기본 선택을 `candidateIds[0]`로(자동 농가 대신 — `candidateIds`도 `byAge` 순이라 같아 보이므로, 구분 모름에서 더 이른 **구분 다른** 농가가 있는 시험에서 죽어야 한다) / Esc를 「새 농가 미확인」으로(reuse 미리보기에서 새 ID가 생기면 죽는다) / Esc를 확정으로(`auto`의 `confirmed` 비트만 뒤집는 동등 변이가 아니라 **`{ choice: autoId, confirmed: true }` 실제 농가 확인으로 바꿈** — 구분 모름 표시가 사라지면 죽는다) / reuse 미리보기의 `farmer` 선택 무시(자동 재사용 우선 유지) / 자동 농가 확인에서 이번 사유를 지우지 않음(Q-a 제안) / Esc에서 증거 승계 제거(구분 모름 표시 사라짐·`exact-multiple` 미기록) / 고른 후보 소실 시 새 ID 생성(자동 판정 대신) / `addAlias`의 같은 키·기존 별칭 키 무변경 검사를 건너뛰어 **중복 별칭과 `updatedAt`·`setItem` 쓰기가 실제로 생김**(같은 키·별칭 키 각각, 별칭 배열·마스터 원문·쓰기 횟수·`aliasAdded=false`를 본다 — helper 호출만 하나 더 넣는 변이는 결과가 같아 동등 변이다).

명령: `npm run test:unit`, `npm run typecheck`, `npm run check:docs`, `npm run lint`(스텁).

## 6. 위험

| 심각도 | 위험 | 대응 |
| --- | --- | --- |
| MAJOR | 모달 대기 중 목록·연도·그룹이 바뀌어 다른 행을 덮거나 삭제분을 되살림 | §1.2 준비/동기 `commit` 분리, §1.6 쓰기 전 검증·ID 재조회·무쓰기 중단, wiring 경쟁·순서 주입·변이 |
| MAJOR | 모달 대기 중 다른 접수가 같은 토양 번호를 차지 | §1.6.1 쓰기 전 번호 재검사(신규·단건·그룹) |
| MAJOR | 과거 후보를 현재 후보로 보이거나, 후보 소실 때 확인 근거를 잃음 | §1.3 현재/과거 분리, §1.4 승계 표, 변이 |
| MAJOR | 모달·연결 실패가 접수를 막음 | `pick`은 reject 없음, §3 행렬, 실패 e2e |
| MINOR | 비동기 제출의 이중 저장 | 본체 가드 + `finally`, 모든 진입 경로의 오류 경계 |
| MINOR | 별칭은 남고 시료는 저장 실패, 또는 둘 다 실패 | §1.7 — 허용·마스터 영수증별 안내·재시도 경로 |
| MINOR | 별칭 동시 쓰기 유실 | §1.8 합집합, 남는 틈은 T2와 같음 |
| MAJOR | (M1b) 구분 모름·정확 일치 여럿은 별칭이 생기지 않아 같은 신청인이 올 때마다 모달 — 토양은 구분 입력이 없어 마스터 구분이 있는 농가면 매번 | 모달은 소유자 결정, 반복은 Q-c 제안대로 수용(소유자 개별 확인 안 받음). 기본 선택이 자동 농가라 Enter 한 번으로 지금과 같은 결과. 빈도는 운영 뒤 확인, 근본 해소는 T5(병합)·마스터 구분 채우기 |
| MAJOR | (M1b) 「새 농가」를 고르면 같은 키 농가가 하나 더 생겨 다음부터 정확 일치 여럿 | 기본 선택이 아님. 정리는 T5 |
| MINOR | 대리 접수(생산자 기준)는 올 때마다 모달 | §3.6.2 설계대로. 빈도는 운영 뒤 확인 |
| MINOR | 동명이인의 지역·번호 뒤 4자리 노출 | 직원 전용, §2.3 행정구역만, 마스킹·DOM 제거·로그 금지 |

## 7. 소유자 결정

| # | 심각도 | 내용 | 계획이 따르는 것 |
| --- | --- | --- | --- |
| D1 | — | 후보 전화 표시 | 뒤 4자리(소유자 기본안) |
| D2 | — | 적용 범위 | 5개 폼 전부, 잔류농약부터(소유자 기본안) |
| D3 | — | 모달 닫기(Esc·바깥) | 자동 판정 그대로 저장 + 확인 필요 유지 — (a)는 새 농가, (b)(c)는 자동 농가(소유자 기본안 + Q-M1b 확정) |
| M1 | MAJOR | 구분 모름·정확 일치 여럿에 모달 여부 | **띄운다** — 소유자 결정 2026-12-14(item 27, 「띄움(목업대로)」). 이전 계획(띄우지 않음)을 뒤집음(§0) |
| **Q-M1b** | MAJOR | (b)(c) 기본 선택·Esc 의미 | **기본 선택 확정** — 소유자 확인 2026-12-14(item 27): 자동 연결 농가가 기본, Esc = 자동 결과 + 확인 표시(§0.1). 하위 Q-a(확인 시 구분 모름 표시 제거)·Q-b(Esc 시 `exact-multiple` 표시 추가)·Q-c(재접수 때 모달 반복 수용)는 **소유자 개별 확인 안 받음 — 계획 제안대로 진행** |
| m1 | MINOR | 기존 ID가 있는 수정에서 키가 바뀌면 모달로 ID 변경 | 범위 밖 — T2대로 keep + 표시, 정리는 T5 |
| m2 | MINOR | 후보 지역 표시 범위 | §2.3(리·동까지 행정구역만) |
| m3 | MINOR | 「확인함」 기록 필드 | 새 필드 없이 이번 사유만 지움, 과거 사유는 보존 |
| m4 | MINOR | 「접수 화면으로 돌아가기」 | 유지. 마스터·시료 쓰기 없음 |
| m5 | MINOR | 구분 불일치 후보에 묶기 허용 | 허용. 마스터 구분은 바꾸지 않는다 |
| m6 | MINOR | 모달 대기 중 대상·번호가 바뀌면 자동 재시작 대신 중단·재저장 안내 | §1.6·§1.6.1 |

## 8. 이번 턴에 하지 않은 것

M1b 문서 개정(2026-12-14): 코드·시험 변경 없음. 계획 검토 APPROVED(MINOR N1·N2, SUGGESTION S1 반영) 뒤 코드.


코드·시험 작성, `docs/` 재빌드, e2e, 실제 두 창 동시 쓰기 측정.
