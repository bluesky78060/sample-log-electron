// SAMPL-1-217: 저장 실패를 성공으로 알리지 않는다 / 같은 컴퓨터의 다른 창이 저장한 접수를 덮어쓰지 않는다
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'

beforeAll(async () => {
    await import('../../src/shared/sync-utils.js') // 클라우드 읽기 병합(mergeCloudData) — 없으면 클라우드 분기가 예외로 로컬 읽기에 떨어진다
    await import('../../src/shared/BaseSampleManager.js')
})

const KEY = 'testSampleLogs_2026'
const stored = () => JSON.parse(localStorage.getItem(KEY))
const ids = (logs) => logs.map(l => l.id)
const quota = () => Object.assign(new Error('full'), { name: 'QuotaExceededError' })

/** 같은 localStorage 를 쓰는 창 하나 */
async function openWindow() {
    const m = new window.BaseSampleManager({ moduleKey: 'test', moduleName: '테스트', storageKey: 'testSampleLogs', autoSaveFile: 'x.json' })
    m.selectedYear = '2026'
    m.toasts = []
    m.showToast = (msg, type) => m.toasts.push([type, msg])
    m.filterAndRenderLogs = vi.fn()
    m.updateRecordCount = vi.fn()
    m.triggerAutoSave = vi.fn()
    await m.loadYearData('2026')
    return m
}

const rec = (id, extra = {}) => ({ id, receptionNumber: id, farmName: `농가${id}`, ...extra })

beforeEach(() => {
    localStorage.clear()
    window.firebaseConfig = undefined
    window.firestoreDb = undefined
    localStorage.setItem(KEY, JSON.stringify([rec('1'), rec('2')]))
})

describe('결함 2 — 다른 창이 저장한 접수를 이 창의 옛 목록으로 덮지 않는다', () => {
    it('재현: 다른 창이 8번을 저장 → 이 창에서 접수 → 8번이 남는다', async () => {
        const a = await openWindow()
        const b = await openWindow()
        b.sampleLogs.push(rec('8'))
        expect(b.saveLogs()).toBe(true)
        a.sampleLogs.push(rec('3'))
        expect(a.saveLogs()).toBe(true)
        expect(ids(stored())).toEqual(['1', '2', '3', '8'])
        expect(ids(a.sampleLogs)).toContain('8') // 이 창 화면에도 들어온다
        expect(a.toasts.some(([t, msg]) => t === 'info' && msg.includes('저장된 접수 1건'))).toBe(true)
    })

    it('commitFarmerSave(접수 화면 경로)도 같다', async () => {
        const a = await openWindow()
        const b = await openWindow()
        b.sampleLogs.push(rec('8'))
        b.saveLogs()
        const prepared = { commit(h) {
            if (!h.validate().ok) return { aborted: 'x' }
            const r = h.apply([rec('3')])
            return { result: {}, masterReceipt: {}, localSaved: r.localSaved }
        } }
        expect(a.commitFarmerSave(prepared, a.captureSaveSnapshot('new'), (r) => a.sampleLogs.push(...r))).toBe(true)
        expect(ids(stored())).toEqual(['1', '2', '3', '8'])
    })

    it('다른 창에서 지운 접수를 되살리지 않는다', async () => {
        const a = await openWindow()
        const b = await openWindow()
        b.sampleLogs = b.sampleLogs.filter(l => l.id !== '2')
        b.saveLogs()
        a.sampleLogs.push(rec('3'))
        a.saveLogs()
        expect(ids(stored())).toEqual(['1', '3'])
    })

    it('이 창에서 지운 접수가 저장소에서 다시 들어오지 않는다', async () => {
        const a = await openWindow()
        await a.deleteSample('2')
        expect(ids(stored())).toEqual(['1'])
        a.sampleLogs.push(rec('3'))
        a.saveLogs()
        expect(ids(stored())).toEqual(['1', '3'])
    })

    it('다른 창의 수정을 옛 값으로 되돌리지 않는다', async () => {
        const a = await openWindow()
        const b = await openWindow()
        b.sampleLogs.find(l => l.id === '1').farmName = '고친농가'
        b.saveLogs()
        a.sampleLogs.find(l => l.id === '2').isComplete = true
        a.saveLogs()
        const s = stored()
        expect(s.find(l => l.id === '1').farmName).toBe('고친농가')
        expect(s.find(l => l.id === '2').isComplete).toBe(true)
    })

    it('같은 접수를 양쪽이 고쳤으면 덮어쓰지 않고 알린 뒤 다시 읽는다', async () => {
        const a = await openWindow()
        const b = await openWindow()
        b.sampleLogs.find(l => l.id === '1').note = '다른 창'
        b.saveLogs()
        a.loadYearData = vi.fn(async () => {})
        a.sampleLogs.find(l => l.id === '1').note = '이 창'
        expect(a.saveLogs()).toBe(false)
        expect(stored().find(l => l.id === '1').note).toBe('다른 창')
        expect(a.sampleLogs.find(l => l.id === '1').note).toBeUndefined() // 저장 안 된 변경은 되돌린다
        expect(a.toasts.at(-1)[0]).toBe('error')
        expect(a.toasts.at(-1)[1]).toContain('덮어쓰지 않도록')
        await Promise.resolve()
        expect(a.loadYearData).toHaveBeenCalledWith('2026')
    })

    it('다시 읽은 뒤에는 그 접수를 고쳐 저장할 수 있다', async () => {
        const a = await openWindow()
        const b = await openWindow()
        b.sampleLogs.find(l => l.id === '1').note = '다른 창'
        b.saveLogs()
        await a.loadYearData('2026')
        a.sampleLogs.find(l => l.id === '1').note = '이 창'
        expect(a.saveLogs()).toBe(true)
        expect(stored().find(l => l.id === '1').note).toBe('이 창')
    })

    it('JSON 대체 가져오기는 이 창이 알던 접수를 지우고 다른 창의 새 접수는 남긴다', async () => {
        const a = await openWindow()
        const b = await openWindow()
        b.sampleLogs.push(rec('8'))
        b.saveLogs()
        a.applyImportedLogs([rec('5')])
        a.saveLogs()
        expect(ids(stored())).toEqual(['5', '8'])
    })

    it('저장소 키가 지워졌으면(캐시 정리) 이 창 목록으로 다시 쓴다', async () => {
        const a = await openWindow()
        localStorage.removeItem(KEY)
        a.sampleLogs.push(rec('3'))
        a.saveLogs()
        expect(ids(stored())).toEqual(['1', '2', '3'])
    })
})

describe('캐시 정리로 대장이 지워진 뒤 — 이 창의 접수를 「다른 창이 지운 것」으로 읽지 않는다', () => {
    const ts = { seconds: 1800000000, nanoseconds: 0 }
    const cloudMode = (docs) => {
        window.firebaseConfig = { isEnabled: () => true }
        window.firestoreDb = { isEnabled: () => true, batchSave: async () => false, delete: async () => true,
            getAllWithMeta: async () => ({ documents: JSON.parse(JSON.stringify(docs)), fromCache: false }) }
    }

    it('다른 창이 빈 대장에서 새로 저장해도 이 창의 1·2 가 남는다', async () => {
        const b = await openWindow()
        localStorage.removeItem(KEY)
        const c = await openWindow()
        c.sampleLogs.push(rec('3'))
        c.saveLogs()
        b.sampleLogs.push(rec('4'))
        expect(b.saveLogs()).toBe(true)
        expect(ids(stored()).sort()).toEqual(['1', '2', '3', '4'])
    })

    it('지워졌다는 storage 이벤트를 받으면, 클라우드 사본으로 다시 만들어진 대장에서도 이 창의 미업로드 접수가 남는다', async () => {
        cloudMode([rec('1', { updatedAt: ts, syncedAt: ts }), rec('2', { updatedAt: ts, syncedAt: ts })])
        const b = await openWindow()
        b.sampleLogs.push(rec('U'))
        expect(b.saveLogs()).toBe(true) // 업로드는 실패(오프라인) — U 는 이 컴퓨터에만 있다
        localStorage.removeItem(KEY)
        window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: null }))
        await openWindow() // 다른 창이 열리며 클라우드 사본 1·2 로 대장을 다시 쓴다
        b.sampleLogs.push(rec('5'))
        expect(b.saveLogs()).toBe(true)
        expect(ids(stored()).sort()).toEqual(['1', '2', '5', 'U'])
    })

    it('클라우드 사본으로 다시 쓴 대장(꼬리표만 다름)에서 이 창의 수정은 충돌이 아니다', async () => {
        cloudMode([rec('1', { updatedAt: ts, syncedAt: ts }), rec('2', { updatedAt: ts, syncedAt: ts })])
        const a = await openWindow()
        const later = { seconds: 1800000100, nanoseconds: 0 }
        cloudMode([rec('1', { updatedAt: later, syncedAt: later }), rec('2', { updatedAt: later, syncedAt: later })])
        await openWindow() // 다른 창 — 더 새 꼬리표의 사본으로 대장을 다시 쓴다
        a.sampleLogs[1].isComplete = true
        expect(a.saveLogs()).toBe(true)
        expect(stored().find(l => l.id === '2').isComplete).toBe(true)
        expect(a.toasts.some(([t]) => t === 'error')).toBe(false)
    })
})

describe('병합 기준(markBucketSynced)', () => {
    it('다시 읽은 저장소에 메모리에 없는 접수가 끼어 있어도 기준에 넣지 않는다 — 다음 저장에서 지워지지 않는다', async () => {
        const a = await openWindow()
        // 다른 창이 막 8 을 저장한 직후에 이 창이 기준을 다시 잡았다(메모리는 1·2)
        localStorage.setItem(KEY, JSON.stringify([rec('1'), rec('2'), rec('8')]))
        a.markBucketSynced()
        a.sampleLogs.push(rec('3'))
        a.saveLogs()
        expect(ids(stored())).toEqual(['1', '2', '3', '8'])
    })

    it('먼저 읽어 둔 목록으로 메모리를 갈았으면 그 목록을 기준으로 준다 — 그 사이 다른 창의 수정을 덮지 않는다(토양 번호 중복 경로)', async () => {
        const a = await openWindow()
        const b = await openWindow()
        const localLogs = JSON.parse(localStorage.getItem(KEY)) // 읽은 뒤 클라우드를 기다리는 사이에
        b.sampleLogs[0].farmName = '다른 창 수정'
        b.saveLogs()
        a.sampleLogs = localLogs
        a.markBucketSynced({ stored: localLogs })
        a.sampleLogs.push(rec('3'))
        expect(a.saveLogs()).toBe(true)
        expect(stored().find(l => l.id === '1').farmName).toBe('다른 창 수정')
    })

    it('syncWithCloud 도 다른 창이 저장한 접수를 덮지 않는다', async () => {
        const a = await openWindow()
        const b = await openWindow()
        b.sampleLogs.push(rec('8'))
        b.saveLogs()
        window.firebaseConfig = { isEnabled: () => true }
        a.loadFromFirebase = async () => ({ data: [rec('1'), rec('2'), rec('5')], fromCache: true })
        try {
            await a.syncWithCloud('2026', a.sampleLogs)
        } finally { window.firebaseConfig = undefined }
        expect(ids(stored()).sort()).toEqual(['1', '2', '5', '8'])
    })
})

describe('결함 1 — 저장하지 못했으면 성공으로 알리지 않는다', () => {
    it('용량 초과: false, 메모리 되돌림, 성공 토스트 없음', async () => {
        const a = await openWindow()
        const set = localStorage.setItem
        localStorage.setItem = () => { throw quota() }
        try {
            a.sampleLogs.push(rec('3'))
            expect(a.saveLogs()).toBe(false)
        } finally { localStorage.setItem = set }
        expect(ids(a.sampleLogs)).toEqual(['1', '2']) // 저장 안 된 3 이 목록에 남아 다시 누르면 두 번 들어가지 않게
        expect(a.toasts).toEqual([['error', expect.stringContaining('저장 공간')]])
        expect(ids(stored())).toEqual(['1', '2'])
    })

    it('그 밖의 오류도 false — 던지지 않아 호출자가 성공 안내로 넘어가지 않는다', async () => {
        const a = await openWindow()
        const set = localStorage.setItem
        localStorage.setItem = () => { throw new TypeError('denied') }
        try {
            expect(a.saveLogs()).toBe(false)
        } finally { localStorage.setItem = set }
        expect(a.toasts[0][0]).toBe('error')
    })

    it('삭제가 저장되지 않으면 성공 안내도, 클라우드 삭제도 없다', async () => {
        const a = await openWindow()
        const del = vi.fn(() => Promise.resolve(true))
        window.firestoreDb = { isEnabled: () => true, delete: del, batchSave: vi.fn(() => Promise.resolve(true)) }
        const set = localStorage.setItem
        localStorage.setItem = () => { throw quota() }
        try {
            await a.deleteSample('1')
        } finally { localStorage.setItem = set; window.firestoreDb = undefined }
        expect(ids(a.sampleLogs)).toEqual(['1', '2'])
        expect(a.toasts.some(([t]) => t === 'success')).toBe(false)
        expect(del).not.toHaveBeenCalled()
    })

    it('commitFarmerSave 충돌은 용량 문구가 아니라 충돌 문구로 알린다', async () => {
        const a = await openWindow()
        const b = await openWindow()
        b.sampleLogs.find(l => l.id === '1').note = '다른 창'
        b.saveLogs()
        a.loadYearData = vi.fn(async () => {})
        a.sampleLogs.find(l => l.id === '1').note = '이 창' // 메모리에만 남은 이 창의 변경
        const prepared = { commit(h) {
            if (!h.validate().ok) return { aborted: 'x' }
            const r = h.apply([rec('3')])
            return { result: {}, masterReceipt: {}, localSaved: r.localSaved }
        } }
        expect(a.commitFarmerSave(prepared, a.captureSaveSnapshot('new'), (r) => a.sampleLogs.push(...r))).toBe(false)
        expect(a.toasts.at(-1)[1]).toContain('덮어쓰지 않도록')
        expect(ids(stored())).toEqual(['1', '2'])
    })
})
