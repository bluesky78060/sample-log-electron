# SAMPL-1-192 계획

방향: `SAMPL-1-192-direction.md`.

1. origin/main 이 8777a3c 보다 앞서면 병합.
2. package-lock.json 의 기존 `peer` 변경을 분리(커밋 제외) 후 `package.json` 1.17.14 → 1.18.0, `npm run sync-version`.
3. `src/release/index.html` 에 v1.18.0 추가, v1.17.14 의 latest 표식 제거.
4. 실제 network-config 로 `npm run build`, docs/ 에 0.0.0.0 게이트웨이 여부 확인.
5. `test:unit`·`typecheck`·`check:docs` 실행.
6. 소스+docs/ 커밋 → push → PR(base main) → `gh pr checks --watch`.

한계: 머지·태그는 하지 않는다.
