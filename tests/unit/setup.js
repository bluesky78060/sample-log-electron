// jsdom 전역 목(mock) 설정 — 실제 모듈 import 전 실행됨

// 해 넘김 흉내 (SAMPL-1-225): TEST_NOW=2027-01-02T10:00:00+09:00 npx vitest run — 타이머는 그대로 두고 Date 만 고정한다
// useRealTimers 를 부르는 시험이 있어 시험마다 다시 건다
if (process.env.TEST_NOW) beforeEach(() => vi.setSystemTime(new Date(process.env.TEST_NOW)))

// DOMPurify mock (sanitize.js가 선택적으로 사용)
global.DOMPurify = {
    sanitize: (html) => html
}

// logger mock
global.window.logger = {
    info: () => {},
    error: () => {},
    warn: () => {},
    debug: () => {}
}

// firebase 관련 — 비활성화 상태
global.window.firebaseConfig = { isEnabled: () => false }
global.window.firestoreDb = { isEnabled: () => false }

// SyncUtils — 없으면 BaseSampleManager 폴백 로직 사용
global.window.SyncUtils = undefined

// localStorage Map 기반 mock (jsdom의 localStorage가 clear()를 지원하지 않을 수 있음)
const _store = new Map()
global.localStorage = {
    getItem: (k) => _store.has(k) ? _store.get(k) : null,
    setItem: (k, v) => _store.set(k, String(v)),
    removeItem: (k) => _store.delete(k),
    clear: () => _store.clear(),
    key: (i) => [..._store.keys()][i] ?? null,
    get length() { return _store.size }
}

// 연도 대장 3자 병합 (SAMPL-1-217) — BaseSampleManager 가 저장 때 window.YearBucketMerge 를 쓴다.
// 화면에서는 시료별 entry 가 BaseSampleManager 보다 먼저 import 한다
await import('../../src/shared/year-bucket-merge.js')
