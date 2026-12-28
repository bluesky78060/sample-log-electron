// SAMPL-1-217: 저장 실패를 성공으로 알리지 않는다 / 같은 컴퓨터의 다른 창이 저장한 접수를 덮어쓰지 않는다
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'

beforeAll(async () => {
    await import('../../src/shared/sync-utils.js') // 클라우드 읽기 병합(mergeCloudData) — 없으면 클라우드 분기가 예외로 로컬 읽기에 떨어진다
    await import('../../src/shared/utils.js') // SampleUtils — JSON 불러오기 핸들러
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

describe('PR #76 리뷰 — 경계 사례', () => {
    const pageshow = () => {
        const e = new Event('pageshow')
        Object.defineProperty(e, 'persisted', { value: true })
        window.dispatchEvent(e)
    }

    it('뒤로 가기 캐시에서 돌아온 뒤의 첫 삭제가 저장된다(지운 접수를 다시 들이지 않는다)', async () => {
        const a = await openWindow()
        pageshow()
        a.sampleLogs = a.sampleLogs.filter(l => l.id !== '1')
        expect(a.saveLogs()).toBe(true)
        expect(ids(stored())).toEqual(['2'])
    })

    it('뒤로 가기 캐시에서 돌아온 뒤 JSON 대체 가져오기는 가져온 목록만 남긴다', async () => {
        const a = await openWindow()
        pageshow()
        a.applyImportedLogs([rec('3')], [rec('3')])
        expect(a.saveLogs()).toBe(true)
        expect(ids(stored())).toEqual(['3'])
    })

    it('대장이 지워졌다는 이벤트 뒤 같은 내용으로 다시 만들어졌어도 이 창의 삭제가 저장된다', async () => {
        const a = await openWindow()
        window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: null }))
        a.sampleLogs = a.sampleLogs.filter(l => l.id !== '1')
        expect(a.saveLogs()).toBe(true)
        expect(ids(stored())).toEqual(['2'])
    })

    it('ID 없는 옛 접수를 두 창이 각각 저장해도 한 건으로 남는다', async () => {
        localStorage.setItem(KEY, JSON.stringify([{ receptionNumber: '1', farmName: '옛' }, { receptionNumber: '1', farmName: '옛' }, rec('2')]))
        const a = await openWindow()
        const b = await openWindow()
        b.sampleLogs.push(rec('8'))
        expect(b.saveLogs()).toBe(true)
        a.sampleLogs.push(rec('3'))
        expect(a.saveLogs()).toBe(true)
        const s = stored()
        expect(s.filter(l => l.farmName === '옛')).toHaveLength(2) // 내용이 같은 두 건은 합치지도 않는다
        expect(s.map(l => l.receptionNumber).sort()).toEqual(['1', '1', '2', '3', '8'])
    })

    it('다른 창이 지운 접수가 든 백업을 대체로 가져오면 조용히 빼지 않고 충돌로 알린다', async () => {
        const a = await openWindow()
        const backup = JSON.parse(JSON.stringify(a.sampleLogs))
        const b = await openWindow()
        b.sampleLogs = b.sampleLogs.filter(l => l.id !== '1')
        b.saveLogs()
        a.loadYearData = vi.fn(async () => {})
        a.applyImportedLogs(backup, backup)
        expect(a.saveLogs()).toBe(false)
        expect(a._saveFailure).toBe('conflict')
        expect(a.toasts.at(-1)[1]).toContain('덮어쓰지 않도록')
        expect(ids(stored())).toEqual(['2'])
    })

    it('JSON 불러오기 핸들러는 파일에서 들인 접수를 setData 둘째 인자로 넘긴다', async () => {
        const input = document.createElement('input')
        const setData = vi.fn()
        const loaded = [{ receptionNumber: '5', farmName: 'ID 없음' }, rec('1')]
        const conf = window.confirm
        window.confirm = () => true // 기존 목록에 추가
        try {
            window.SampleUtils.setupJSONLoadHandler({ inputElement: input, getData: () => [rec('1')], setData,
                saveData: () => true, renderData: () => {}, deduplicateById: true })
            Object.defineProperty(input, 'files', { value: [{ text: async () => JSON.stringify(loaded) }] })
            input.dispatchEvent(new Event('change'))
            await vi.waitFor(() => expect(setData).toHaveBeenCalled())
        } finally { window.confirm = conf }
        const [next, imported] = setData.mock.calls[0]
        expect(next.map(l => l.receptionNumber)).toEqual(['5', '1'])
        expect(imported).toHaveLength(1) // 이미 있던 1 은 들이지 않았다
        expect(imported[0].id).toBeTruthy() // ID 없는 접수엔 ID 를 붙여 넘긴다(곧이어 저장한다)
    })

    it('뒤로 가기 캐시 복귀 뒤에도, 다른 창이 지운 접수가 든 백업 대체 가져오기는 충돌로 알린다', async () => {
        const a = await openWindow()
        const backup = JSON.parse(JSON.stringify(a.sampleLogs))
        pageshow()
        const b = await openWindow()
        b.sampleLogs = b.sampleLogs.filter(l => l.id !== '1')
        b.saveLogs()
        a.loadYearData = vi.fn(async () => {})
        a.applyImportedLogs(backup, backup)
        expect(a.saveLogs()).toBe(false)
        expect(a._saveFailure).toBe('conflict')
        expect(ids(stored())).toEqual(['2'])
    })

    it('두 창이 같은 ID 의 다른 판을 각각 들여 저장하면 뒤의 저장은 앞의 것을 덮지 않고 충돌로 알린다', async () => {
        const a = await openWindow()
        const b = await openWindow()
        a.applyImportedLogs([...a.sampleLogs, rec('9', { farmName: '판 A' })], [rec('9')])
        expect(a.saveLogs()).toBe(true)
        b.applyImportedLogs([...b.sampleLogs, rec('9', { farmName: '판 B' })], [rec('9')])
        expect(b.saveLogs()).toBe(false)
        expect(b._saveFailure).toBe('conflict')
        expect(stored().find(l => l.id === '9').farmName).toBe('판 A')
    })

    it('연도 전환 중이라 저장하지 못하면 메모리도 되돌린다(저장 안 된 접수가 목록에 남지 않는다)', async () => {
        const a = await openWindow()
        a.selectedYear = '2027' // 목록을 아직 읽지 못했다
        a.sampleLogs.push(rec('9'))
        expect(a.saveLogs()).toBe(false)
        expect(ids(a.sampleLogs)).toEqual(['1', '2'])
        expect(a.toasts.at(-1)[1]).toContain('다 불러오지 못해')
    })

    it('연도를 바꾸고 다 읽기 전에는 저장하지 않는다 — 옛 연도 목록이 새 연도에 섞이지 않는다', async () => {
        localStorage.setItem('testSampleLogs_2025', JSON.stringify([rec('old1'), rec('old2')]))
        const a = new window.BaseSampleManager({ moduleKey: 'test', moduleName: '테스트', storageKey: 'testSampleLogs', autoSaveFile: 'x.json' })
        a.toasts = []
        a.showToast = (msg, type) => a.toasts.push([type, msg])
        a.filterAndRenderLogs = vi.fn(); a.updateRecordCount = vi.fn(); a.triggerAutoSave = vi.fn()
        a.selectedYear = '2025'
        await a.loadYearData('2025')
        let release
        window.firebaseConfig = { isEnabled: () => true }
        window.firestoreDb = { isEnabled: () => true, batchSave: async () => true, delete: async () => true,
            getAllWithMeta: () => new Promise(r => { release = () => r({ documents: [rec('1'), rec('2')], fromCache: false }) }) }
        try {
            a.syncYearSelects('2026')
            const loading = a.loadYearData('2026')
            a.sampleLogs.push(rec('new'))
            expect(a.saveLogs()).toBe(false)
            expect(a._saveFailure).toBe('year-mismatch')
            expect(ids(stored())).toEqual(['1', '2'])
            expect(JSON.parse(localStorage.getItem('testSampleLogs_2025')).map(l => l.id)).toEqual(['old1', 'old2'])
            release()
            await loading
            a.sampleLogs.push(rec('3'))
            expect(a.saveLogs()).toBe(true)
            expect(ids(stored())).toEqual(['1', '2', '3'])
        } finally { window.firebaseConfig = undefined; window.firestoreDb = undefined }
    })
})

describe('수정 폼 — 연 뒤 다른 창이 같은 접수를 고쳤으면 폼의 옛 값으로 덮지 않는다', () => {
    it('그 사이 이 창의 다른 저장이 다른 창의 수정을 들였어도 제출을 멈춘다', async () => {
        const a = await openWindow()
        const b = await openWindow()
        a.editingId = '1'
        a.rememberEditOrigin() // 수정 폼을 연다(화면에서는 enterEditModeUI 가 부른다)
        b.sampleLogs.find(l => l.id === '1').farmName = '다른 창 수정'
        b.saveLogs()
        a.sampleLogs.find(l => l.id === '2').isComplete = true
        expect(a.saveLogs()).toBe(true) // 다른 창의 1번 수정이 이 창 메모리에 들어온다
        const snap = a.captureSaveSnapshot('edit', [a.sampleLogs.find(l => l.id === '1')], '1')
        expect(a.validateSnapshot(snap)).toEqual({ ok: false, reason: 'changed-since-open' })
    })

    it('폼을 연 뒤 아무도 바꾸지 않았으면 제출할 수 있다', async () => {
        const a = await openWindow()
        a.editingId = '1'
        a.rememberEditOrigin()
        const snap = a.captureSaveSnapshot('edit', [a.sampleLogs.find(l => l.id === '1')], '1')
        expect(a.validateSnapshot(snap)).toEqual({ ok: true })
    })
})

describe('메타데이터 차이 — 키 순서·syncedAt 만 다른 사본은 정상 수정을 거부하지 않는다', () => {
    it('대기 중 다른 창이 꼬리표만 다른 사본으로 대장을 다시 써도 stale-window 가 아니다(토양 저장 대기 검사)', async () => {
        const a = await openWindow()
        a.guardStoredTargets = true
        const target = a.sampleLogs.find(l => l.id === '1')
        const snap = a.captureSaveSnapshot('edit', [target], '1')
        const ts = { seconds: 1800000000, nanoseconds: 0 }
        localStorage.setItem(KEY, JSON.stringify([{ syncedAt: ts, farmName: '농가1', receptionNumber: '1', id: '1', updatedAt: ts }, rec('2')]))
        expect(a.validateSnapshot(snap)).toEqual({ ok: true })
    })

    it('내용이 실제로 바뀌었으면 여전히 stale-window', async () => {
        const a = await openWindow()
        a.guardStoredTargets = true
        const snap = a.captureSaveSnapshot('edit', [a.sampleLogs.find(l => l.id === '1')], '1')
        localStorage.setItem(KEY, JSON.stringify([rec('1', { farmName: '다른 창' }), rec('2')]))
        expect(a.validateSnapshot(snap).reason).toBe('stale-window')
    })
})

describe('같은 ID·다른 내용 — 조용히 버리거나 한 문서에 덮지 않는다', () => {
    /** 불러오기 핸들러로 파일을 들인다. confirms: 차례로 돌려줄 확인 답 */
    async function importFile(m, loaded, { dedup, confirms = [true] }) {
        const input = document.createElement('input')
        const conf = window.confirm
        const answers = [...confirms]
        window.confirm = () => answers.shift() ?? false
        const setData = vi.fn((data, imported) => m.applyImportedLogs(data, imported))
        try {
            window.SampleUtils.setupJSONLoadHandler({ inputElement: input, getData: () => m.sampleLogs, setData,
                saveData: () => m.saveLogs(), renderData: () => {}, showToast: m.showToast, deduplicateById: dedup })
            Object.defineProperty(input, 'files', { value: [{ text: async () => JSON.stringify(loaded) }] })
            input.dispatchEvent(new Event('change'))
            await vi.waitFor(() => expect(input.value).toBe(''))
        } finally { window.confirm = conf }
        return setData
    }
    const legacyLedger = () => [{ receptionNumber: '7', farmName: '같은농가' }]

    for (const dedup of [true, false]) {
        it(`독립된 두 대장의 ID 없는 같은 접수는 다른 ID 를 받는다 — B 에서 고친 것을 A 에 추가하면 둘 다 남는다 (중복 제거 ${dedup})`, async () => {
            localStorage.setItem(KEY, JSON.stringify(legacyLedger()))
            const a = await openWindow()
            const b = window.YearBucketMerge.assignLegacyIds(legacyLedger()) // 다른 컴퓨터의 대장 B
            expect(b[0].id).not.toBe(a.sampleLogs[0].id)
            Object.assign(b[0], { receptionNumber: '8', farmName: '고친농가' })
            await importFile(a, b, { dedup })
            const s = stored()
            expect(s.map(l => l.farmName).sort()).toEqual(['같은농가', '고친농가'])
            expect(new Set(s.map(l => l.id)).size).toBe(2)
            expect(s.find(l => l.farmName === '같은농가').id).toBe(a.sampleLogs.find(l => l.farmName === '같은농가').id)
        })
    }

    it('같은 파일을 두 번 추가해도 늘지 않는다', async () => {
        const a = await openWindow()
        const file = [rec('9', { farmName: '파일' })]
        await importFile(a, JSON.parse(JSON.stringify(file)), { dedup: false })
        await importFile(a, JSON.parse(JSON.stringify(file)), { dedup: false })
        expect(ids(stored()).sort()).toEqual(['1', '2', '9'])
    })

    it('클라우드 배치에 같은 ID 의 두 행을 넘기지 않는다', async () => {
        localStorage.setItem(KEY, JSON.stringify([rec('5', { farmName: '같은농가' })]))
        const batchSave = vi.fn(async () => true)
        window.firestoreDb = { isEnabled: () => true, batchSave }
        const a = await openWindow()
        await importFile(a, [rec('5', { farmName: '고친농가' }), rec('6')], { dedup: false, confirms: [true, true] })
        const docs = batchSave.mock.calls.at(-1)[2]
        expect(docs.map(d => d.id).sort()).toEqual(['5', '6'])
        expect(docs.find(d => d.id === '5').farmName).toBe('같은농가')
    })

    it('UUID 가 같은데 내용이 다르면 묻는다 — 취소하면 아무것도 바꾸지 않는다', async () => {
        const a = await openWindow()
        const setData = await importFile(a, [rec('1', { farmName: '파일의 1' }), rec('9')], { dedup: true, confirms: [true, false] })
        expect(setData).not.toHaveBeenCalled()
        expect(ids(stored())).toEqual(['1', '2'])
        expect(stored()[0].farmName).toBe('농가1')
        expect(a.toasts.some(([t, msg]) => t === 'info' && msg.includes('불러오지 않았습니다'))).toBe(true)
    })

    it('UUID 가 같은데 내용이 다른 것을 확인하면 지금 것을 두고 나머지만 추가하고, 몇 건을 뺐는지 알린다', async () => {
        const a = await openWindow()
        await importFile(a, [rec('1', { farmName: '파일의 1' }), rec('9')], { dedup: false, confirms: [true, true] })
        expect(ids(stored()).sort()).toEqual(['1', '2', '9'])
        expect(stored().find(l => l.id === '1').farmName).toBe('농가1')
        expect(a.toasts.some(([t, msg]) => t === 'success' && msg.includes('1건'))).toBe(true)
        expect(a.toasts.some(([, msg]) => msg.includes('내용이 다른 1건'))).toBe(true)
    })

    it('중복 제거를 하지 않는 시료도 내용까지 같은 접수는 한 번만 둔다', async () => {
        const a = await openWindow()
        const exported = JSON.parse(JSON.stringify(a.sampleLogs[0])) // 이 대장에서 내보낸 사본(읽기 마이그레이션 뒤)
        await importFile(a, [{ ...exported, syncedAt: 5 }, rec('9')], { dedup: false })
        expect(ids(stored()).sort()).toEqual(['1', '2', '9'])
    })

    it('클라우드 문서 경로처럼 앞뒤 공백을 뺀 ID 로 비교한다 — " 1" 은 1 과 같은 접수로 보고 묻는다', async () => {
        const a = await openWindow()
        const setData = await importFile(a, [rec(' 1', { farmName: '공백 ID' })], { dedup: false, confirms: [true, false] })
        expect(setData).not.toHaveBeenCalled()
        expect(ids(stored())).toEqual(['1', '2'])
    })

    it('ID 0 은 ID 없는 접수가 아니다 — 새 ID 로 바꾸지 않는다', () => {
        const x = window.YearBucketMerge.assignLegacyIds([rec(0), { ...rec(0), id: '0', syncedAt: 1 }, { ...rec(0), id: ' 0', farmName: '다른 0' }])
        expect(x.map(l => l.id).slice(0, 2)).toEqual([0, '0'])
        expect(String(x[2].id).trim()).not.toBe('0')
    })

    it('겹친 ID 로 갈라낸 사본은 묶음(groupId·sampleBundleId)도 갈라내고, 함께 갈라낸 사본끼리는 같은 묶음이다', async () => {
        const g = (id, extra) => rec(id, { groupId: 'g', sampleBundleId: 'b', ...extra })
        localStorage.setItem(KEY, JSON.stringify([g('1'), g('2'), g('1', { farmName: '사본1' }), g('2', { farmName: '사본2' }), g('3', { groupId: 'h' })]))
        const a = await openWindow()
        const copies = a.sampleLogs.filter(l => String(l.farmName).startsWith('사본'))
        expect(copies).toHaveLength(2)
        expect(new Set(copies.map(l => l.groupId)).size).toBe(1)
        expect(copies[0].groupId).not.toBe('g')
        expect(copies[0].sampleBundleId).not.toBe('b')
        expect(copies[0].sampleBundleId).toBe(copies[1].sampleBundleId)
        expect(a.sampleLogs.filter(l => l.groupId === 'g').map(l => l.farmName)).toEqual(['농가1', '농가2'])
        expect(a.sampleLogs.find(l => l.id === '3').groupId).toBe('h')
        expect(stored().map(l => l.groupId)).toEqual(a.sampleLogs.map(l => l.groupId)) // 곧바로 썼다
    })

    it('ID 0 인 접수를 저장해도 새 ID 로 바꾸지 않는다 — 두 창이 같은 파일을 들여도 한 건', async () => {
        localStorage.setItem(KEY, '[]')
        const a = await openWindow()
        const b = await openWindow()
        for (const w of [a, b]) {
            w.applyImportedLogs([rec(0)], [rec(0)])
            expect(w.saveLogs()).toBe(true)
        }
        expect(stored().map(l => l.id)).toEqual([0])
    })

    it('이미 저장된 대장에 같은 ID·다른 내용이 둘 있으면 읽을 때 뒤의 것에 새 ID 를 주고 곧바로 쓴다(다른 창도 그 ID 를 읽는다)', async () => {
        localStorage.setItem(KEY, JSON.stringify([rec('1'), rec('1', { farmName: '다른 1' }), rec('1', { syncedAt: 5 }), rec('2')]))
        const a = await openWindow()
        const x = a.sampleLogs.map(l => l.id)
        expect(x[0]).toBe('1')
        expect(x[1]).not.toBe('1')
        expect(x[2]).toBe('1') // 꼬리표만 다른 사본은 같은 접수
        expect(ids(stored())).toEqual(x)
        const b = await openWindow()
        expect(b.sampleLogs.map(l => l.id)).toEqual(x)
    })
})

describe('ID 없는 옛 접수 — 읽는 자리에서 무작위 ID 를 붙여 곧바로 저장한다', () => {
    const old = () => ({ receptionNumber: '1', farmName: '옛' })
    /** 다음 n 번의 setItem 을 용량 초과로 실패시킨다 */
    function failWrites(n) {
        const set = localStorage.setItem
        let left = n
        localStorage.setItem = function (k, v) { if (left > 0) { left--; throw quota() } return set.call(this, k, v) }
        return () => { localStorage.setItem = set }
    }

    beforeEach(() => {
        window.YearBucketMerge._forgetIds()
        localStorage.setItem(KEY, JSON.stringify([old(), rec('2')]))
    })

    it('먼저 연 창이 붙인 ID 가 저장되고, 둘째 창은 그 ID 를 읽는다', async () => {
        const a = await openWindow()
        expect(stored()[0].id).toBe(a.sampleLogs[0].id)
        window.YearBucketMerge._forgetIds() // 다른 창은 이 창의 기억을 모른다
        const b = await openWindow()
        expect(b.sampleLogs[0].id).toBe(a.sampleLogs[0].id)
    })

    it('ID 를 쓰지 못한 창(용량 초과)도 다음 저장에서 그 접수를 한 건으로, 고친 내용 그대로 쓴다', async () => {
        const restore = failWrites(1)
        let a
        try { a = await openWindow() } finally { restore() }
        expect(stored()[0].id).toBeUndefined() // 아직 못 썼다
        a.sampleLogs[0] = { ...a.sampleLogs[0], farmName: '옛(고침)' }
        expect(a.saveLogs()).toBe(true)
        const s = stored()
        expect(s.filter(l => l.receptionNumber === '1')).toHaveLength(1)
        expect(s[0]).toMatchObject({ id: a.sampleLogs[0].id, farmName: '옛(고침)' })
    })

    it('두 창 모두 ID 를 쓰지 못해 서로 다른 ID 를 붙였어도, 각자 저장한 뒤 그 접수는 한 건이다', async () => {
        const restore = failWrites(2)
        let a, b
        try {
            a = await openWindow()
            window.YearBucketMerge._forgetIds()
            b = await openWindow()
            window.YearBucketMerge._forgetIds()
        } finally { restore() }
        expect(a.sampleLogs[0].id).not.toBe(b.sampleLogs[0].id)
        b.sampleLogs.push(rec('8'))
        expect(b.saveLogs()).toBe(true)
        a.sampleLogs.push(rec('3'))
        expect(a.saveLogs()).toBe(true)
        const s = stored()
        expect(s.filter(l => l.farmName === '옛')).toHaveLength(1)
        expect(s.map(l => l.receptionNumber).sort()).toEqual(['1', '2', '3', '8'])
    })

    it('클라우드 모드로 읽을 때 — 올리는 로컬 전용 접수와 저장한 대장의 ID 가 같다', async () => {
        const ts = { seconds: 1800000000, nanoseconds: 0 }
        const batchSave = vi.fn(async () => true)
        window.firebaseConfig = { isEnabled: () => true }
        window.firestoreDb = { isEnabled: () => true, batchSave, delete: async () => true,
            getAllWithMeta: async () => ({ documents: [{ ...rec('2'), syncedAt: ts }], fromCache: false }) }
        let a
        try { a = await openWindow() } finally { window.firebaseConfig = undefined; window.firestoreDb = undefined }
        const up = batchSave.mock.calls.flatMap(c => c[2]).filter(d => d.farmName === '옛')
        expect(up).toHaveLength(1)
        expect(up[0].id).toBeTruthy()
        expect(stored().find(l => l.farmName === '옛').id).toBe(up[0].id)
        expect(a.sampleLogs.find(l => l.farmName === '옛').id).toBe(up[0].id)
    })

    it('두 창 모두 못 써서 갈라낸 사본의 ID·묶음이 창마다 달라도, 각자 저장한 뒤 사본은 한 건·한 묶음이고 두 창이 같은 값을 본다', async () => {
        const g = (id, extra) => rec(id, { groupId: 'g', sampleBundleId: 'b', ...extra })
        localStorage.setItem(KEY, JSON.stringify([g('1'), g('2'), g('1', { farmName: '사본1' }), g('2', { farmName: '사본2' })]))
        const restore = failWrites(2)
        let a, b
        try {
            a = await openWindow()
            window.YearBucketMerge._forgetIds()
            b = await openWindow()
            window.YearBucketMerge._forgetIds()
        } finally { restore() }
        const copyGroup = (w) => w.sampleLogs.find(l => l.farmName === '사본1').groupId
        expect(copyGroup(a)).not.toBe(copyGroup(b))
        b.sampleLogs.push(rec('8'))
        expect(b.saveLogs()).toBe(true)
        a.sampleLogs.push(rec('3'))
        expect(a.saveLogs()).toBe(true)
        b.sampleLogs.push(rec('9'))
        expect(b.saveLogs()).toBe(true)
        const s = stored()
        const copies = s.filter(l => String(l.farmName).startsWith('사본'))
        expect(copies).toHaveLength(2)
        expect(new Set(copies.map(l => l.groupId)).size).toBe(1)
        expect(new Set(copies.map(l => l.sampleBundleId)).size).toBe(1)
        expect(s.filter(l => l.groupId === 'g').map(l => l.farmName).sort()).toEqual(['농가1', '농가2'])
        for (const w of [a, b]) expect(w.sampleLogs.filter(l => String(l.farmName).startsWith('사본')).map(l => [l.id, l.groupId]).sort())
            .toEqual(copies.map(l => [l.id, l.groupId]).sort())
    })

    it('자동저장 복원 — 파일을 기다리는 사이 다른 창이 대장을 채웠으면 복원하지 않고 그 대장을 읽는다', async () => {
        localStorage.setItem(KEY, '[]')
        const a = await openWindow()
        const b = await openWindow()
        const file = () => [old(), { receptionNumber: '5', farmName: '파일' }]
        expect(await b.restoreFromAutoSave(file())).toBe(true)
        expect(await a.restoreFromAutoSave(file())).toBe(true)
        expect(stored()).toHaveLength(2)
        expect(ids(a.sampleLogs)).toEqual(ids(stored()))
    })

    it('자동저장 복원은 ID 를 붙여 곧바로 저장한다 — 저장하지 못하면 false, 목록도 비운다', async () => {
        localStorage.setItem(KEY, '[]')
        const a = await openWindow()
        const restore = failWrites(1)
        try { expect(await a.restoreFromAutoSave([old()])).toBe(false) } finally { restore() }
        expect(a.sampleLogs).toEqual([])
        expect(await a.restoreFromAutoSave([old()])).toBe(true)
        expect(stored()[0].id).toBe(a.sampleLogs[0].id)
    })
})
