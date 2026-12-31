// 두 PC 가 같은 클라우드를 쓰는 시험 도구 (SAMPL-1-229).
// PC 마다 localStorage 를 따로 두고, 클라우드는 firestoreDb 와 같은 꼴의 메모리 가짜다.
import { beforeAll, beforeEach, afterEach, vi } from 'vitest'

export const YEAR = '2026'
export const rec = (id, extra = {}) => ({ id, receptionNumber: id, farmName: `농가${id}`, ...extra })
const flush = () => new Promise(r => setTimeout(r, 0))
const copy = (v) => JSON.parse(JSON.stringify(v))

/**
 * 서버 시각(skewMs 만큼 PC 시계와 어긋남)을 붙여 문서를 쓴다. offline 이면 쓰기는 false, 읽기는 오류.
 * writesFail 이면 쓰기만 false. gate(Promise)를 두면 쓰기가 그것을 기다린다. cacheOnly(docs) 를 두면 그 결과를 캐시 읽기로 돌려준다
 */
function fakeCloud() {
    const docs = new Map()
    const state = { offline: false, writesFail: false, gate: null, skewMs: 0, cacheOnly: null, uploads: [] }
    const put = (d) => {
        const ms = Date.now() + state.skewMs
        const t = { seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1e6 }
        docs.set(String(d.id), copy({ ...d, id: String(d.id), updatedAt: t, syncedAt: t }))
    }
    const db = {
        isEnabled: () => true,
        async getAllWithMeta() {
            if (state.cacheOnly) return { documents: copy(state.cacheOnly([...docs.values()])), fromCache: true }
            if (state.offline) return { documents: [], fromCache: false, error: new Error('offline') }
            return { documents: copy([...docs.values()]), fromCache: false }
        },
        async batchSave(_t, _y, list) {
            if (state.gate) await state.gate
            if (state.offline || state.writesFail) return false
            state.uploads.push(list.map(d => String(d.id)))
            list.forEach(put)
            return true
        },
        async save(_t, _y, _id, d) {
            if (state.gate) await state.gate
            if (state.offline || state.writesFail) return false
            state.uploads.push([String(d.id)])
            put(d)
            return true
        },
        async delete(_t, _y, id) {
            if (state.offline) return false
            docs.delete(String(id))
            return true
        }
    }
    return { docs, state, db, put }
}

function storageOf(store) {
    return {
        getItem: (k) => store.has(k) ? store.get(k) : null,
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
        clear: () => store.clear(),
        key: (i) => [...store.keys()][i] ?? null,
        get length() { return store.size }
    }
}

/** describe 안에서 부른다. 매 시험 클라우드에 1·2 가 있고, PC 는 makePC() 로 만든다 */
export function useTwoPcCloud() {
    const t = { cloud: null }
    let savedStorage, clock

    beforeAll(async () => {
        await import('../../../src/shared/sync-utils.js')
        await import('../../../src/shared/BaseSampleManager.js')
    })
    beforeEach(() => {
        savedStorage = globalThis.localStorage
        clock = Date.UTC(2026, 5, 1)
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(clock)
        t.cloud = fakeCloud()
        window.firebaseConfig = { isEnabled: () => true }
        window.firestoreDb = t.cloud.db
        t.cloud.put(rec('1')); t.cloud.put(rec('2'))
        t.tick()
    })
    afterEach(() => {
        vi.useRealTimers()
        globalThis.localStorage = savedStorage
        window.firebaseConfig = { isEnabled: () => false }
        window.firestoreDb = { isEnabled: () => false }
    })

    t.tick = () => vi.setSystemTime(clock += 31000) // 화면의 클라우드 읽기 캐시(30초)를 넘긴다
    t.makePC = () => ({ storage: storageOf(new Map()), m: null })
    /** 이 PC 의 저장소로 바꿔 끼우고 fn 을 돌린 뒤 뒤처리(업로드 then)까지 기다린다 */
    t.on = async (pc, fn) => {
        globalThis.localStorage = pc.storage
        try {
            const r = await fn(pc.m)
            await flush(); await flush()
            return r
        } finally {
            globalThis.localStorage = savedStorage
        }
    }
    /** 같은 PC 의 창 하나 더(저장소를 함께 쓴다) */
    t.sameWindow = (pc) => ({ storage: pc.storage, m: null })
    t.open = (pc, Manager = window.BaseSampleManager) => t.on(pc, async () => {
        const m = new Manager({ moduleKey: 'test', moduleName: '테스트', storageKey: 'testSampleLogs', autoSaveFile: 'x.json' })
        m.selectedYear = YEAR
        m.toasts = []
        m.showToast = (msg, type) => m.toasts.push([type, msg])
        m.filterAndRenderLogs = vi.fn()
        m.updateRecordCount = vi.fn()
        m.triggerAutoSave = vi.fn()
        pc.m = m
        await m.loadYearData(YEAR)
    })
    t.reload = (pc) => { t.tick(); return t.on(pc, m => m.loadYearData(YEAR)) }
    /** 화면의 수정처럼 updatedAt 을 올려 고치고 저장한다 */
    t.edit = (pc, id, fields) => t.on(pc, m => {
        t.tick()
        Object.assign(m.sampleLogs.find(x => x.id === id), fields, { updatedAt: new Date().toISOString() })
        return m.saveLogs()
    })
    t.field = (pc, id, k) => pc.m.sampleLogs.find(x => x.id === id)?.[k]
    t.localIds = (pc) => pc.m.sampleLogs.map(l => l.id).sort()
    return t
}
