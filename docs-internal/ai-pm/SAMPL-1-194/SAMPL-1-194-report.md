# SAMPL-1-194 접수일자 표시 순서 월/일/년 → 년/월/일 — 조사·선택지 보고

- 상태: **구현 완료(로컬 커밋, push 안 함). 리뷰·테스트 봇 대기.** 소유자 결정 「1번」 = §4 (b) 공용 컴포넌트, 날짜 입력칸 전부, 순서 yyyy-mm-dd.
- 구현 기준: origin/main `fae0699` (T3 #51 포함) 위로 리베이스. 구현 내역은 §9 부터.
- 요청 원문: 「현재 접수 일자 순서가 월/일/년도 로 되어 있는데 이걸 년도/월/일 로 수정해줘」
- 기준: origin/main `0366f2c` (v1.18.0), Electron 39.2.6

## 1. 결론 한 줄

사람이 읽는 **표시 문자열은 이미 전부 `yyyy-mm-dd`** 다. 월/일/년으로 보이는 곳은 **`<input type="date">` 입력칸뿐**이고, 그 순서는
Chromium 이 로케일로 정한다. 앱 코드가 정하지 않으므로 「표시 포맷 통일」로는 고쳐지지 않는다.
**Electron 로케일 고정(a)은 실측에서 믿을 수 없었다**(아래 §3). 확실한 해법은 입력칸 교체(b)인데 5폼 입력 구조를 건드려 소유자 결정이 필요하다.

## 2. 접수일자가 입력되는 곳 / 보이는 곳 (전수)

### 입력 (`type="date"`, 로케일 영향 받음)

| 폼 | 접수일자 | 같은 화면의 다른 date 입력 |
| --- | --- | --- |
| 잔류농약 `src/pesticide/index.html` | `#date` | 검색 시작·종료, 우편발송일 `#mailDateInput`, 가져오기 `#importDate`, 분석 `#paTestDate` |
| 토양 `src/soil/index.html` | `#date` | 검색 시작·종료, 발송일, `#importDate` |
| 수질 `src/water/index.html` | `#date` | 검색 시작·종료, 발송일, `#importDate`, `#analysisTestDate` |
| 퇴비 `src/compost/index.html` | `#date` | `#productionDate`, 검색 시작·종료, 발송일, `#importDate`, `#caTestDate` |
| 중금속 `src/heavy-metal/index.html` | `#date` | `#samplingDate`, 검색 시작·종료, 발송일, `#importDate`, `#hmTestDate` |
| 분석 일괄 `water-analysis`·`heuktoram` | — | `#bulkTestDate` |

`src/water/index.html.backup` 은 죽은 파일(제외). 접수일자만 고쳐도 같은 화면의 발송일·검색기간이 월/일/년으로 남아 **어색해지므로** 범위는 위 전부로 보는 것이 맞다.

### 표시·출력 (이미 년-월-일)

`log.date` 를 가공 없이 찍는다: 목록 셀(각 `*-script.js` 의 `tdDate.textContent = …date`), 결과/등록 모달(`'접수일자', value: data.date`),
분석 페이지 4종(`col-date`), 엑셀 내보내기(`'접수일자': log.date`), 흙토람 내보내기(`row.log.date`), 설정 CSV.
`toLocaleDateString`·`Intl.DateTimeFormat` 사용처는 **0건**. 날짜 포맷 유틸(`utils.js formatDate`)·설정 화면은 `YYYY-MM-DD` 고정.
`createdAt` 의 `toLocaleString('ko-KR')`(등록일시)은 `2026. 12. 14. …` 로 년 먼저 — 접수일자와 무관.
→ **월/일/년 순서로 찍는 사람용 표시 코드는 발견되지 않았다.** 저장값(ISO)은 그대로다.

## 3. 실측 — Electron 로케일 고정 (선택지 a)

작은 Electron 39.2.6 스크립트(`<input type="date" value="2026-12-14">` 한 개를 띄워 `capturePage`)로 입력칸 모양을 찍었다.
시험 머신의 OS 언어는 한국어(`app.getLocale()==='ko'`)다.

| 조건 | 입력칸 표시 |
| --- | --- |
| 기본 (스위치 없음) | `12/14/2026` ← 소유자 증상과 동일 |
| `<html lang="ko">` | `12/14/2026` (lang 속성은 영향 없음) |
| `--lang=ko`, `--lang=ko-KR` | `12/14/2026` (**안 바뀜**) |
| `LC_ALL/LANG=ko_KR.UTF-8` | `12/14/2026` (안 바뀜) |
| `--lang=de-DE` | `12/14/2026` (안 바뀜) |
| `--lang=ja` | `2026/12/14` (바뀜 — 그러나 구분자 `/`, UI 언어가 일본어로 바뀜) |

- OS 가 한국어인 머신에서조차 기본이 `mm/dd/yyyy` 였다. 즉 소유자 PC 가 영어 OS 라서가 아니라 **Chromium 이 입력칸에 쓰는 로케일 경로가 `ko` 에서 en-US 형으로 떨어진다**는 뜻일 수 있다(원인 미규명).
- 시험은 macOS 개발 실행(`npx electron`)에서만 했다. **Windows 설치본(Squirrel)에서의 동작은 못 봤다** — 소유자가 쓰는 환경이 그쪽이다.
- 웹(GitHub Pages)은 브라우저 로케일이라 앱 쪽 설정이 **전혀 안 먹는다**.
- 결론: (a)는 「되는 로케일(ja)」을 억지로 쓰지 않는 한 확실한 효과가 없고, 되더라도 Electron 한정·Windows 미검증이다. **단독 해법으로 부적합.**

## 4. 선택지 비교

| | (a) Electron 로케일 고정 | (b) 텍스트 입력 + 달력 선택 | (d) 오버레이 표기(native date 유지) |
| --- | --- | --- | --- |
| 웹 | 효과 없음 | 적용 | 적용 |
| Electron | 실측상 `ko` 로는 안 바뀜, Windows 미검증 | 적용 | 적용 |
| 5폼 영향 | 변경 없음(앱 전역) | 날짜 입력 약 35곳(§2 표) 교체 | 같은 곳에 래퍼 |
| 저장 형식 | 불변 | 불변(ISO 로 파싱·검증 필요) | 불변 |
| 기존 시험 | 영향 없음 | e2e 7개 파일이 date 입력을 만짐(`fill` 은 텍스트에도 통하나 `type=date` 전제 어서션은 수정), `required`·자동 날짜 채우기(`value=today`)·`BaseSampleManager.js:1539`·검색 필터의 min/max 의존 점검 | 영향 작음(요소는 그대로) |
| 위험 | 낮음, 그러나 효과 불확실 | 중간 — 마스크 입력 버그, 모바일/접근성, 달력 팝업 직접 구현 또는 `showPicker()` 병용 | 중간 — 키보드로 칠 때 칸 순서(월/일/년)는 그대로라 **표기만 바뀌고 입력은 혼란** |
| 작업량(추정) | 0.5h + 실기 확인 | **1~2일**: 공용 컴포넌트 1개 + 35곳 교체 + e2e·단위 시험 | 0.5~1일 |

### 추천: **(b) 공용 컴포넌트 방식**

이유: 순서를 확실히 보장하는 것은 입력칸 자체를 교체하는 (b)뿐이다. 웹·Electron 동일, OS 로케일 무관.
구현은 `src/shared/` 에 `date-field.js`(예: `<input type="text" inputmode="numeric" placeholder="yyyy-mm-dd">` + 숨은 `type="date"` 를 `showPicker()` 로 여는 달력 버튼, 입력 시 `yyyy-mm-dd` 마스크·유효성)
하나를 두고 5폼 + 부속 모달이 같은 속성 선언(`data-date-field`)으로 부착되게 한다. 값은 기존 `.value` 계약(ISO 문자열)을 유지해 저장·정렬·검색 비교 코드를 건드리지 않는다.
(a)는 보조로도 권하지 않는다 — 실측에서 안 먹었고 검증 불가.

## 5. 이번에 구현하지 않은 이유

요청 지침: 입력 UI 구조를 크게 바꾸는 안은 구현하지 않고 소유자 결정을 기다린다. 추천안이 (b)이고 작지 않다(35곳). (a)는 효과 불확실이라 코드로 넣지 않았다.
→ 코드·시험 변경 없음(변이 시험 해당 없음). 보고서만 커밋.

## 6. 소유자 결정이 필요한 것

1. (b) 로 진행할지(권장) / 접수일자 입력칸 5곳만 우선 교체할지(범위 축소) / 안 하고 현상 유지할지.
2. 입력 UX: 숫자만 쳐도 `2026-12-14` 로 자동 하이픈 삽입 + 달력 버튼, 이 방식이면 되는지.
3. 같은 화면의 발송일·검색기간·가져오기 날짜도 함께 바꾸는지(권장).

## 7. 사람이 확인해야 할 것 (못 한 것)

- [ ] 소유자 Windows 설치본에서 접수일자 칸의 실제 순서·구분자 확인(본 조사는 macOS 개발 실행만).
- [ ] 소유자 PC 의 Windows 「지역 → 날짜 형식」 설정이 한국이 아니면 그것이 원인일 수 있음 — 설정 변경만으로 해결되는지 먼저 확인하면 코드 변경이 필요 없을 수도 있다.
- [ ] 웹 브라우저별(Chrome/Edge/Safari) 입력칸 순서 — 확인 못 함.
- [ ] `--lang=ko` 에서 순서가 안 바뀐 원인(Chromium 입력칸 로케일 경로) — 미규명.
- 이번 변경이 없으므로 tsc·check:docs·단위 전체는 실행하지 않았다(변경 없음).

## 8. 재현 방법 (조사용 스크립트 요지)

Electron 메인에서 `app.commandLine.appendSwitch('lang', X)` 후 `BrowserWindow` 에 `data:` URL 로 `<input type="date" value="2026-12-14">` 를 로드하고
`webContents.capturePage()` 로 PNG 를 찍어 육안 확인. 입력칸 내부는 closed shadow root 라 DOM 으로는 순서를 읽을 수 없다.

---

## 9. 구현 내역 (2026-12-14)

**방식**: 원래 `<input type="date">` 요소를 버리지 않고 `data-date-field` 속성만 붙였다. `src/shared/date-field.js` 가 페이지 스크립트보다 먼저
그 요소를 `type="text"` 로 바꾸고 `<span class="date-field">` 로 감싸 달력 버튼과 숨은 `type="date"`(showPicker 기준점)를 붙인다.
id·name·required·`<label for>` 는 같은 요소에 그대로 남는다. 화면 글자가 곧 ISO(`yyyy-mm-dd`)이므로 FormData 도 ISO 다.

- 입력: `inputmode=numeric`, `placeholder=yyyy-mm-dd`(maxlength 없음 — §15 F1·F2). 숫자만 치면 `2026-12-14` 로 하이픈이 들어간다. 커서는 숫자 개수 기준으로 유지.
  `2026.1.5`·`2026/12/14`·`2026. 12. 14.` 붙여넣기는 포커스 이탈(change) 때 `2026-01-05` 처럼 두 자리로 채운다.
- 검증: 월·말일·윤년(1900 평년, 2000·2024 윤년) 검사. 틀리면 change 에서 빨간 테두리 + `aria-invalid` + `setCustomValidity` + 기존 `showToast(…, 'error')`.
  입력 중에는 빨간 표시를 하지 않는다. `min`/`max` 속성도 customError 로 흡수(현재 HTML 에는 min/max 가 없다 — 아래 표).
- 제출 차단: requestSubmit/checkValidity 경로(토양·잔류농약·수질·퇴비)는 customValidity 로 native 검증이 막는다.
  **중금속은 nav 버튼이 native 검증 없이 `submitForm()` 을 바로 부른다** → `BaseSampleManager.runGuardedSubmit` 첫머리에 `DateField.reportInvalid(this.form)` 2줄을 넣어
  5타입 공통으로 첫 잘못된 날짜칸에 포커스 + 토스트 후 저장 중단(T3 후보 모달은 이 뒤에 열리므로 영향 없음).
- 달력: 버튼(`aria-label="<라벨> 달력에서 선택"`, `type=button`)이 숨은 date 칸의 `showPicker()` 를 연다. 미지원 환경은 버튼 숨김. 키보드 `Alt+↓` 로도 연다.
  고르면 입력칸에 ISO 가 들어가고 `input`·`change` 가 한 번씩 나간다(흙토람·수질분석 일괄 검사일자의 change 리스너가 그대로 동작).
- 동적 생성: `type=date` 를 만드는 JS 는 rg 로 0건. 그래도 MutationObserver 로 나중에 붙는 `data-date-field` 칸을 바꾼다.
- 스타일: `src/style.css` 끝에 `.date-field*` 추가. 색은 `--gray-*`·`--danger`·`--primary-hover` 토큰만 써서 다크모드에서 토큰이 뒤집힌다.
  폼별 다크모드 규칙(퇴비·잔류농약)은 이미 `input[type="text"]` 를 같이 잡고 있어 그대로 적용된다. 툴바 폭(`.toolbar-input`)만 `[data-date-field]` 를 추가(130→140px).
- CSP/XSS: `innerHTML` 없음. 아이콘은 `textContent` 로 넣는 material-icons(`calendar_today`, 기존 폰트). 인라인 스크립트·스타일 추가 없음.

### 변경 파일

| 파일 | 변경 |
| --- | --- |
| `src/shared/date-field.js` (신규) | 공용 날짜 입력 모듈 `window.DateField` |
| `src/{soil,water,compost,heavy-metal,pesticide,water-analysis,heuktoram}/index.html` | `type="date"` **33곳**에 `data-date-field` 속성만 추가(S1 정정: 처음 37곳이라 쓴 것은 잘못 센 것. `.backup` 제외 전수, 빠진 칸 0) |
| 위 7곳 `*-entry.js` | `import '../shared/date-field.js'` (toast 다음, 페이지 스크립트 전) |
| `src/shared/BaseSampleManager.js` | `runGuardedSubmit` 날짜 가드 2줄 |
| `src/style.css`, `src/{water-analysis,heuktoram}/*-style.css` | 컴포넌트 스타일, 툴바 폭 |
| `types/globals.d.ts` | `DateField` 전역 선언 |
| `tests/unit/date-field.test.js` (신규) | 단위 79건 → 리뷰 수정 후 114건(§15) |
| `tests/e2e/date-field.spec.js` (신규) | e2e 33건 |

`*-script.js` 변경 **0건**. 저장·정렬·검색 비교·farmer-form-link 날짜 처리 변경 0건. `src/water/index.html.backup` 미변경.

## 10. 기존 의존 점검 (rg 전수)

| 의존 | 위치 | 새 칸에서 | 처리 |
| --- | --- | --- | --- |
| `el.value = log.date` (편집 채우기) | `BaseSampleManager.populateCommonFields`, 각 스크립트 `paTestDate`·`caTestDate`·`productionDate`·검색 필터 복원 | 동작 | 인스턴스 `value` setter: 유효 ISO 만 받고 그 외는 `''`(native 와 같음). 단 `2026.12.14` 같은 완성 날짜는 ISO 로 받아들인다(native 는 `''` — 옛 기록이 편집 시 날짜를 잃던 것보다 낫다) |
| `.value` 읽기 (검색 기간·발송일·가져오기 접수일·검사일·채취일·일괄 검사일) | 5폼 스크립트·water-analysis·heuktoram | 동작 | getter: 완성된 실제 날짜만, 아니면 `''`(native 와 같음 → 기존 `|| today`·`if (!testDate) return` 폴백 그대로) |
| `valueAsDate = new Date()` (오늘 자동 채움) | soil/water/compost/pesticide 스크립트, `BaseSampleManager.resetForm`, `excel-import-manager`(#importDate), `utils.setTodayDate` | **text 에서는 native 가 InvalidStateError** | 인스턴스 `valueAsDate`/`valueAsNumber` 정의로 흡수. native 와 같게 **UTC 기준**(KST 0~9시엔 전날 — 기존 동작 유지, §12) |
| `FormData.get('date')`/`get('productionDate')` | `collectCommonFormData`, compost | 원 글자가 나감 | 화면 글자 = ISO. 잘못된 글자는 customValidity + `runGuardedSubmit` 가드가 저장 전에 막는다 |
| `required` | 접수일자 5곳·`#importDate`·`#samplingDate` | 동작(native valueMissing) | 그대로 |
| `min`/`max` | HTML·JS 모두 **0건**(보고서 §4 의 「검색 필터 min/max」는 실제로 없었다) | — | 속성이 생기면 customError 로 검사, 달력에도 전달 |
| `change` 리스너 | `#bulkTestDate`(water-analysis·heuktoram) | 시점 변화: native 는 완성 즉시, text 는 포커스 이탈·Enter·달력 선택 시 | 값이 미완성이면 `''` 라 기존 `if (!testDate) return` 가 막는다 |
| `form.reset()` | 5폼 `resetForm` | 동작 | reset 뒤 잘못 표시 해제 |
| `type === 'date'` 비교·`input[type=date]` 순회 | JS 0건 | — | — |
| CSS `input[type="date"]` | style.css 전역 radius, 퇴비·잔류농약 다크, `.search-input[type=date]`, `.toolbar-input[type=date]` | text 규칙이 같은 묶음에 있어 적용 | 툴바 폭만 추가 |
| Enter·Esc | 폼 안 Enter = 암묵 제출(date 와 같음) → requestSubmit 검증/가드 통과. Esc 는 칸에서 처리하지 않음(모달 닫기 리스너 그대로) | 동작 | 실제 달력 팝업 안의 Esc 는 소유자 확인(§13) |

## 11. 시험

- **단위** `tests/unit/date-field.test.js` 79건: isValidISO(윤년·말일·형식 16), 마스크(19 + normalizeFinal 4), 부착·라벨·버튼·이중 부착·MutationObserver,
  입력(숫자·하이픈·붙여넣기·뒤에서 지우기·가운데 편집 커서·미완성), 잘못된 날짜 4종(표시·안내·checkValidity), 윤년 정상, 고치면 해제, reportInvalid,
  required, min/max, value 왕복·빈 값·null·쓰레기·옛 구분자, valueAsDate/valueAsNumber(UTC·null·TypeError), form.reset, 달력 버튼(showPicker 호출·min 전달·input/change 1회씩·Alt+↓·비활성·throw 시 포커스),
  **7개 화면 index.html 을 jsdom 에 올려** 모든 date 칸이 `data-date-field` 이고 바뀌며 `.value` 가 ISO 로 읽히는지·접수일자 FormData ISO·entry import 순서, `runGuardedSubmit` 가드.
- **전체 단위** 29파일 1412 통과 / 1 skip(기존). **tsc** 통과. **check:docs** 누락 0건(docs 는 재빌드하지 않았으므로 기존 산출물 대상).
- **e2e (로컬 실측, docs 미변경)**: `vite build --outDir <scratchpad>` 로 임시 빌드해 별도 포트(8911)로 서빙, 임시 설정으로 실행.
  - 신규 `tests/e2e/date-field.spec.js` **33/33 통과**.
  - 기존 e2e 전체 포함 **523 통과 / 4 skip / 0 실패**. 기존 e2e 는 수정할 곳이 **없었다** — `type=date` 를 단언하는 곳이 없고 `fill('#samplingDate'…)`·`fill('#searchDateFromInput'…)`·`inputValue` 는 text 에서도 같게 동작했다.
  - 임시 설정 파일은 지웠다. 테스트 봇은 `npm run build` 후 `npm test` 로 다시 돌려야 한다.

### 변이 실행 (제품 코드, `tests/unit/date-field.test.js` 기준)

| 변이 | 결과 |
| --- | --- |
| M1 말일 검사 제거 | KILLED (7 failed) |
| M2 윤년 계산 틀림 | KILLED (11 failed) |
| M3 value getter 가 미완성 글자 반환 | KILLED (7 failed) |
| M4 setter 정규화·검증 없음 | KILLED (2 failed) |
| M5 valueAsDate 로컬 날짜 | KILLED (8 failed) |
| M6 하이픈 자동 삽입 없음 | KILLED (17 failed) |
| M7 input 마스크 미적용 | KILLED (9 failed) |
| M8 change 에서 안내 없음 | KILLED (4 failed) |
| M9 setCustomValidity 없음 | KILLED (3 failed) |
| M10 min 검사 제거 | KILLED (1 failed) |
| M11 runGuardedSubmit 날짜 가드 제거 | KILLED (1 failed) |
| M12 picker 선택 시 change 미발생 | KILLED (1 failed) |
| M13 type=text 전환 안 함 | KILLED (24 failed) |
| M14 마지막 칸 패딩 없음(normalizeFinal) | KILLED (2 failed) |
| M15 커서 복원 없음 | KILLED (1 failed) |
| M16 reportInvalid 항상 통과 | KILLED (2 failed) |
| M17 reset 후 재검증 없음 | KILLED (1 failed) |
| M18 showPicker 미지원도 버튼 표시 | KILLED (1 failed) |
| M19 구분자 월 패딩 없음 | KILLED (4 failed) |
| M21 picker 에 min 미전달 | KILLED (1 failed, rc=1) |
| M22 Alt+↓ 미지원 | KILLED (1 failed, rc=1) |
| M23 MutationObserver 없음 | KILLED (1 failed, rc=1) |
| M24 soil 엔트리 import 제거 | KILLED (1 failed, rc=1) |
| M25 compost 생산일자 data-date-field 제거 | KILLED (1 failed, rc=1) |
| M26 label 대신 고정 aria-label | KILLED (1 failed, rc=1) |

의미 단언으로 25/25 KILLED. 매 변이 뒤 원본 복구 확인(단위 79 통과, `*.mutbak` 0).
별도: M20(이중 부착 방지 제거)은 단언 실패가 아니라 **MutationObserver 무한 재부착으로 시험이 끝나지 않아 수동 중단**했다 — 의미 단언 검출로 세지 않는다(S1). 리뷰 후 표는 §15.

## 12. 못 한 것 / 알려진 차이

- `npm run build`(docs 재빌드) 안 함 — 지시대로 테스트 봇 몫. 커밋에 docs/ 없음 → **PR 전 docs 재빌드·함께 커밋 필요**(check:docs·pre-push).
- 리뷰(code-reviewer·codex·적대적) 안 함 — 작성자 자기 승인 금지. ai-pm submit_test/approve_review 도 하지 않았다.
- 「오늘」 자동 채움이 UTC 기준이라 KST 0~9시에는 전날이 들어간다 — **native 시절과 같은 기존 동작**이라 바꾸지 않았다(다른 `toISOString()` 기반 today 폴백과 어긋나지 않게). 고치려면 별도 티켓.
- `change` 시점이 native(완성 즉시)와 다르다(포커스 이탈·Enter·달력 선택). 일괄 검사일자는 완성 후 Tab/Enter 해야 전체 적용된다.
- 달력 버튼이 Tab 순서에 하나씩 추가된다(입력칸 → 달력 버튼).
- 실제 달력 팝업은 자동화로 조작하지 못했다(숨은 picker 의 change 로 대체 시험). 다크모드는 토큰 사용만 확인, 화면 대조는 못 했다.
- Windows·Electron 실기 확인 못 함(macOS Chromium headless 만).

## 13. 테스트 봇용 e2e 목록 (빌드 후)

`npm run build && npm test` 로 기존 전체 + `tests/e2e/date-field.spec.js` 가 돈다. 추가로 보면 좋은 것:

1. 폼별(토양·수질·퇴비·중금속·잔류농약) 접수일자: `type=text`·placeholder·달력 버튼 aria-label·오늘 ISO 채움 — spec 포함.
2. 숫자만 입력 → 저장 → localStorage `date` 가 ISO — spec 포함(5폼).
3. 잘못된 날짜(`20260230`) → 저장 안 됨·`aria-invalid` → 고치면 저장 — spec 포함(중금속 경로는 runGuardedSubmit 가드).
4. 붙여넣기 `2026.1.5` → 이탈 시 `2026-01-05` — spec 포함.
5. 달력: 숨은 picker change → 칸 반영 — spec 포함. 실제 팝업은 사람 확인.
6. 검색기간(토양) 입력 → 필터 결과까지(현재 spec 은 값 형식만, 필터 결과 단언은 기존 `search-filter.spec.js`).
7. 발송일 `#mailDateInput`: 목록에서 체크 → 발송일 모달 → `20261214` 입력 → 저장된 `mailDate` 가 ISO 인지(**spec 미포함, 추가 권장**).
8. 엑셀 가져오기 `#importDate` 기본값 오늘·변경 후 가져온 레코드 `date` ISO(**미포함**).
9. 분석 모달 `#paTestDate`/`#analysisTestDate`/`#caTestDate`/`#hmTestDate` 저장 후 다시 열면 같은 ISO(**미포함**).
10. 퇴비 `#productionDate`·중금속 `#samplingDate` 저장 ISO(중금속은 spec 의 fill 로 간접 포함).
11. 다크모드(`data-theme=dark`)에서 입력칸·달력 아이콘 대비 스크린샷 — 가능한 범위에서.
12. T3 후보 선택 모달 흐름(같은 이름·전화 농가 → 후보 화면 → 선택/새 농가 → 저장)이 날짜칸 변경 후에도 같은지 — 기존 farmer e2e 로 523 통과에 포함됐으나, 날짜를 잘못 넣은 상태에서 제출하면 **후보 모달이 열리지 않고** 날짜칸에 포커스가 가는지 추가 권장.
13. Tab 순서(접수번호 → 접수일자 → 달력 버튼 → 다음 칸)와 Enter 제출.

## 14. 소유자 확인 체크리스트

- [ ] Windows 설치본(Squirrel)에서 접수일자 칸이 `2026-12-14` 로 보이고 숫자 입력이 되는지.
- [ ] 달력 버튼 → 팝업이 칸 아래에 뜨는지, 팝업에서 고른 날짜가 들어가는지, 팝업 안 Esc 가 모달(발송일·가져오기)까지 닫지 않는지.
- [ ] 브라우저별 웹(Chrome·Edge·Safari): Safari 는 `showPicker` 지원 버전에 따라 버튼이 숨을 수 있다(그때는 직접 입력).
- [ ] 다크모드에서 칸·아이콘이 읽히는지.
- [ ] 일괄 검사일자(수질분석·흙토람): 입력 후 Enter/Tab 해야 전체 적용되는 것이 괜찮은지.
- [ ] 밤 0~9시 「오늘」 자동값이 전날로 들어가는 기존 동작(§12)을 따로 고칠지.

---

## 15. 리뷰(817d701, CHANGES_REQUESTED) 수정 — 2026-12-15

리뷰: MAJOR 1(F1) / MINOR 2(F2·F3) / SUGGESTION 1(S1). 전부 고쳤다.

### F1 — 월만 선택해 바꾸면 다른 유효 날짜로 저장됨 (MAJOR)

원인 두 가지가 겹쳤다. ① `normalizeTyping` 이 입력 **도중에** 구분자 뒤 한 자리 월을 「닫힌 칸」으로 보고 0 을 채웠다(`2026-1-14` → `2026-01-14`).
② `maxlength=10` 때문에 다시 꽉 찬 칸에 두 번째 `1` 이 들어가지 못했다. 연도 교체(`2-12-14`)는 숫자를 재배치해 더 크게 깨졌다.

수정(`src/shared/date-field.js`):
- **입력 중에는 사용자가 나눈 칸을 그대로 둔다.** 구분자 종류(`.` `/` 공백)만 `-` 로 바꾸고 패딩·재배치하지 않는다. 빈 칸도 칸으로 둔다(월을 지운 `2026--14`, 연도를 지운 `-12-14` — 합치면 다음 숫자가 다른 칸으로 흐른다. 구현 중 스스로 찾은 구멍).
- 구분자가 하나도 없으면(숫자만 친 경우) 예전처럼 하이픈 자동 삽입 — 직접 타이핑 편의 유지.
- 한 칸이 넘쳤고 **그 앞 칸이 모두 찼을 때만** 숫자를 앞에서부터 다시 채운다(구분자를 지운 경우). 앞 칸 뜻이 바뀌지 않는다.
- 한 자리 월·일 패딩은 **편집 종료(change = 포커스 이탈·Enter, 제출 가드 `reportInvalid`, 값 대입)** 에서만(`normalizeFinal`).
- `maxlength` 제거. 대신 숫자가 8자를 넘는 입력은 **그 입력 전체를 직전 값으로 되돌린다** — 꽉 찬 칸 가운데 끼운 숫자가 뒷자리를 밀어내 다른 날짜가 되지 않게(`2026-01-14` 에 `1` 을 끼워 `2026-01-11` 이 되는 경로를 막음).

키 경로별 결과(실제 Chromium 키 입력으로 확인, e2e):

| 조작 | 결과 |
| --- | --- |
| `2026-12-14` 월 선택(5–7) → `11`/`10`/`03` → Tab → 등록 | `2026-11-14`/`2026-10-14`/`2026-03-14` 로 저장(5폼) |
| 월 선택 → `1` → 이탈 | `2026-01-14`(사용자가 친 한 자리 월) |
| 일 선택(8–10) → `3` → 이탈 | `2026-12-03` |
| 연도 선택(0–4) → `2025` | `2025-12-03` |
| 전체 선택 → `20240229` | `2024-02-29` |
| 꽉 찬 칸 가운데 숫자 끼우기 | 거부(값·커서 유지) |
| 끝에서 백스페이스 연속 | `2026-12-1` → `2026-12-` → `2026-12` → … → 빈 칸, 어느 단계도 재배치 없음 |
| 구분자를 Delete 로 지움(관찰 b) | 구분자가 다시 채워지고 커서가 구분자 **뒤**로 넘어가 다음 Delete 가 숫자를 지운다 |

### F2 — `2026. 12. 14.` 붙여넣기가 잘림 (MINOR)

원인: native `maxlength=10` 이 마스크보다 먼저 붙여넣기를 잘랐다. → maxlength 제거로 해결. 길이는 「숫자 8자」로만 제한한다(원문 길이와 분리).
공백·마침표 구분자는 `2026-12-14` 로, `2026 . 1 . 5` 는 이탈 때 `2026-01-05` 로. 숫자 8자를 넘는 붙여넣기(예: 시각이 붙은 문자열)는 **거부**(값 유지) — 날짜만 뽑아 쓰지는 않는다.

### F3 — 중금속 잘못된 날짜 등록 시 같은 토스트 2개 (MINOR)

원인: 이탈 `change` 의 안내 + nav 등록의 `runGuardedSubmit → reportInvalid` 안내. → 같은 칸·같은 글자·같은 문장은 2초 안에 다시 띄우지 않는다(`notifyFor`).
제출 가드는 그대로 첫 await 전에 막고 포커스한다. 글자가 바뀌면 다시 알린다.
**다른 4폼 확인**: 수정 전 코드로 빌드해 같은 e2e 를 돌렸을 때 토스트 중복은 **중금속만** 실패했다. 토양·잔류농약(requestSubmit)·수질·퇴비(checkValidity)는 native 검증이 막아 runGuardedSubmit 에 닿지 않으므로 토스트 1개 + 브라우저 검증 말풍선이다(말풍선은 토스트가 아님).

### S1 — 수치 정정

- 37곳 → **33곳**(§9 표 정정). 5폼 31 + 일괄 검사일자 2.
- M20 은 의미 단언 검출과 분리(§11 아래 문단, 아래 표).

### IME 판단 (관찰 a)

조합 중(`isComposing`)인 input 은 정규화하지 않고 `compositionend` 에서 한 번 정규화한다. 날짜 칸은 `inputmode=numeric` 이라 조합이 드물지만,
조합 도중 글자를 바꾸면 IME 가 가진 조합 상태와 칸 글자가 어긋나 글자가 사라지거나 중복될 수 있어 미루는 쪽이 안전하다. 실제 한국어 IME 타이핑은 확인하지 못했다(합성 이벤트 단위 시험만).

### 관찰 c

기존 요소에 나중에 `data-date-field` 속성만 붙이는 경우는 여전히 MutationObserver 계약 밖(childList 만 본다). 현재 호출자 0 이라 그대로 두고 여기 적는다.

### 시험

- **단위** `tests/unit/date-field.test.js` 79 → **114건**. 리뷰가 지적한 우회(최종 문자열을 한 번에 주입)를 보강: 선택 범위를 바꾸고 `InputEvent(inputType)` 를 한 글자씩 보내는 `keyEdit/keys` 경로로 월·일·연도 교체, 빈 칸 유지, 전체 재입력, 끼우기 거부, 백스페이스 연속, Delete 커서, 붙여넣기(insertFromPaste)·8자 초과 거부, IME, F3 중복 억제·글자 변경 시 재안내, 제출 가드 패딩.
  (jsdom 은 maxlength 를 강제하지 않으므로 F1·F2 의 실제 증거는 아래 브라우저 시험이다.)
- **실제 Chromium 키 입력 e2e** `tests/e2e/date-field.spec.js` 33 → **63건**: 5폼 × {월 선택 `11`·`10`·`03` 키 입력 → Tab → nav 등록 → 저장 값, 일·연도 교체·전체 재입력·끼우기 거부·백스페이스(`page.keyboard`), `keyboard.insertText('2026. 12. 14.')`, 잘못된 날짜 등록 시 토스트 1개·포커스·미저장}.
  HTML 시험이 script 를 빼고 `upgradeAll` 을 직접 부른다는 지적은, 같은 spec 의 「실제 entry 로 초기화된 7화면에서 native date 칸이 숨은 picker 뿐」 시험으로 보강돼 있다.
- **수정 전 코드로 되돌려 본 브라우저 시험**: `817d701` 의 `date-field.js` 로 임시 빌드해 새 spec 을 돌리면 **21건 실패** — F1 월 교체 15(5폼×3), F2 삽입 5, F3 중금속 1. 수정 코드로는 63/63 통과.
- 전체 단위 **1447 통과 / 1 skip**, tsc 통과, check:docs 누락 0(docs 미재빌드 — 기존 산출물 대상).
- 기존 e2e 전체(임시 빌드, 새 spec 포함): **552 통과 / 1 실패 / 4 skip**. 실패 1건은 `sticky-columns.spec.js` 「창 폭을 바꾼 뒤에도 겹치지 않는다(/soil/)」(900px 고정 열 겹침) — 같은 시각 다른 봇의 Playwright 가 함께 돌던 부하에서 났고, 그 spec 만 `--repeat-each=3` 으로 다시 돌리면 36/36 통과. 날짜칸과 무관한 타이밍 실패로 판단하지만 **전체를 한 번에 0 실패로 다시 돌리지는 못했다**. 첫 전체 실행은 30분 제한으로 중단돼 결과가 없다.

### 변이 실행 (리뷰 수정 후, 단위 시험 기준)

| 변이 | 결과 |
| --- | --- |
| M1 말일 검사 제거 | KILLED (9 failed) |
| M2 윤년 계산 틀림 | KILLED (11 failed) |
| M3 value getter 가 미완성 글자 반환 | KILLED (8 failed) |
| M5 valueAsDate 로컬 날짜 | KILLED (8 failed) |
| M6 하이픈 자동 삽입 없음 | KILLED (21 failed) |
| M9 setCustomValidity 없음 | KILLED (3 failed) |
| M10 min 검사 제거 | KILLED (1 failed) |
| M11 runGuardedSubmit 날짜 가드 제거 | KILLED (1 failed) |
| M12 picker 선택 시 change 미발생 | KILLED (1 failed) |
| M13 type=text 전환 안 함 | KILLED (49 failed) |
| M15 커서 복원 없음 | KILLED (2 failed) |
| M18 showPicker 미지원도 버튼 표시 | KILLED (1 failed) |
| M21 picker 에 min 미전달 | KILLED (1 failed) |
| M22 Alt+↓ 미지원 | KILLED (1 failed) |
| M23 MutationObserver 없음 | KILLED (1 failed) |
| M24 soil 엔트리 import 제거 | KILLED (1 failed) |
| M25 compost 생산일자 data-date-field 제거 | KILLED (1 failed) |
| M26 label 대신 고정 aria-label | KILLED (1 failed) |
| M7 input 마스크 미적용 | KILLED (12 failed) |
| M14 편집 종료 패딩 없음(normalizeFinal) | KILLED (7 failed) |
| N1 [F1] 입력 중 한 자리 월 즉시 패딩(옛 동작) | KILLED (10 failed) |
| N2 [F1] 빈 칸 합치기(\D+) | KILLED (2 failed) |
| N3 [F1] 넘침 재배치에 「앞 칸이 찼는지」 검사 없음 | KILLED (1 failed) |
| N4 [F1/F2] maxlength=10 복귀 | KILLED (1 failed) |
| N5 [F1] 숫자 8자 초과 되돌림 없음 | KILLED (1 failed) |
| N6 [F2] 다 찬 뒤 구분자 유지 | KILLED (2 failed) |
| N7 [F3] 안내 중복 억제 없음 | KILLED (1 failed) |
| N8 [F3] 글자가 바뀌어도 억제 | KILLED (1 failed) |
| N9 제출 가드가 패딩 없이 검사 | KILLED (1 failed) |
| N10 [IME] 조합 중에도 정규화 | KILLED (1 failed) |
| N11 [IME] compositionend 재정규화 없음 | KILLED (1 failed) |
| N12 [Delete] 구분자 뒤로 커서 넘김 없음 | KILLED (1 failed) |
| N13 setter 가 되돌림 기준 갱신 안 함 | KILLED (3 failed) |
| M4 setter 정규화·검증 없음 | KILLED (2 failed) |
| M8 change 에서 안내 없음 | KILLED (5 failed) |
| M16 reportInvalid 항상 통과 | KILLED (4 failed) |
| M17 reset 후 재검증 없음 | KILLED (1 failed) |

**의미 단언으로 37/37 KILLED.** 별도: M20(이중 부착 방지 제거)은 이번에도 단언 실패가 아니라 무한 재부착으로 60초 시간 초과 — 검출은 됐지만 의미 단언 검출로 세지 않는다.
변이마다 원본 복구를 바이트 비교로 확인했다.

### 못 한 것 (갱신)

- docs 재빌드·push·PR·리뷰 승인 안 함(지시대로).
- 실제 한국어 IME, Windows·Electron, 실제 달력 팝업, 다크모드 화면 대조는 여전히 못 했다.
- 숫자 8자 초과 붙여넣기는 거부만 하고 안내하지 않는다.
- 일괄 검사일자의 change 시점 차이, 「오늘」 UTC 기준은 §12 그대로.
