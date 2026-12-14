# SAMPL-1-194 접수일자 표시 순서 월/일/년 → 년/월/일 — 조사·선택지 보고

- 상태: **조사 완료, 코드 변경 없음. 소유자 결정 대기.**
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
