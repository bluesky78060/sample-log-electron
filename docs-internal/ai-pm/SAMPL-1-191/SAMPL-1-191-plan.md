# SAMPL-1-191 계획

방향: `SAMPL-1-191-direction.md`.

1. `src/shared/farmer-form-link.js` `createMergingStore().write`: 재읽은 `latest`에 `FarmerRegistry.findDuplicateFarmers(latest)`(T1 `loadMaster`가 최초 읽기에 쓰는 비변이 검증)를 적용. 실패(TypeError)면 `setItem` 없이 던진다 → T1이 `storage-write-failed` 미연결+경고로 처리. T1 파일은 고치지 않는다.
2. 시험: `farmer-form-link.test.js`에 N1(재읽기 손상 → 무변경 실패, 최초 정상), 같은 ID 동일 내용 성공. `farmer-form-wiring.test.js`에 (a)(b)(c). `heuktoram-soil-form.test.js`에 (d).
3. 변이 검증: N1 검사 제거, (b) 현재 연도 전달, (c) oldGroupLogs 미전달, (d) 채취자명 fallback에 farmerReview 유출 — 각각 새 시험이 죽는지 확인.
4. 전체 단위시험·`tsc -b`·`check:docs` 실행.

한계(유지): 최종 재읽기와 `setItem` 사이의 경쟁은 막지 않는다(T2 계획서 공개 한계).
