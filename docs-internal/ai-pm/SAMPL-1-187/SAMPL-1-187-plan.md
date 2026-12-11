# SAMPL-1-187 계획 — 농가 ID 1a

방향: `SAMPL-1-187-direction.md`. 규칙 본문은 계획서 §3.1·§3.6.

범위: 계획서 §8 1a 중 **`farmer-id.js` 부분만**. `farmer-registry.js`(§3.6.3 재사용 표 모든 행·결정적 선택·중복 후보·`applicantType` 불일치)는 이 티켓에서 하지 않는다 — 1b에도 넣지 않고 **별도 티켓**으로 분리한다(소유자, 2026-12-10). §8 1a 완료 기준은 그에 맞춰 `farmer-id.js` 부분만으로 바뀌었다.

## 산출물

| 파일 | 내용 |
| --- | --- |
| `src/shared/farmer-id.js` | `// @ts-check` IIFE, `window.FarmerId`로 노출(같은 디렉터리 순수 모듈 패턴) |
| `types/globals.d.ts` | `FarmerId` 전역 선언(`declare var` + `interface Window`) — 최상위 선언이 없는 IIFE라 두 곳 모두 |
| `tests/unit/farmer-id.test.js` | 아래 테스트 |

## 함수

1. ID: Crockford Base32(`I L O U` 제외) 10자 `FM-XXXXX-XXXXX`. 기본 난수 `crypto.getRandomValues`, 테스트는 바이트 공급 함수 주입. `Math.random` 폴백 없음.
2. 충돌 재생성: 존재 검사 콜백을 받아 최대 N회 재시도, 모두 충돌하면 예외.
3. 형식 검증(정규형만 참)·정규화(대소문자·하이픈·공백, Crockford 별칭 I/L→1, O→0).
4. 이름 정규화(NFC·trim·연속 공백 1칸), 전화 정규화(숫자만, `+82`/`0082` → `0`), 신청인 키 `이름|전화`.
5. 연결 기준 판정(§3.6.2 네 행): 잔류농약 생산자 ≠ 신청인이면 `producer`, 자동 재사용 금지.
6. 신규 판정: `createdAt`(ms 또는 오프셋 있는 ISO) ≥ `2027-01-01T00:00:00+09:00` → 신규. 경계 KST 자정은 확정(소유자, 2026-12-10). 잘못된 입력은 별도 결과.

## 검증

- `npm run test:unit`, `npm run typecheck`, `npm run lint`(echo 스텁), `npm run build`(docs 변경 없음 확인).
- 변이 검증 3종: 생성 형식, 경계 상수, 정규화 단계 제거.
- 비정상 옵션·주입 계약 시험(코드 리뷰 C1~C3 반영):
  - `maxAttempts`가 Infinity·0·음수·소수·NaN·안전 정수 밖·문자열·null이면 시도 전에 RangeError. 생략하면 5회
  - 난수원이 NaN·빈 슬롯·음수·256·소수·문자열을 주면 RangeError. 0바이트 난수원은 정상
  - `createdAt` 숫자가 ±8.64e15를 넘으면 invalid. 0~99년 ISO는 1900년대로 읽지 않는다
  - 위 검사 각각을 지운 변이가 새 시험을 실패시키는지 확인
