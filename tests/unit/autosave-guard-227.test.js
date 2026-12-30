// 자동저장 파일을 덮기 전 확인 (SAMPL-1-227) — 고른 폴더의 백업을 조용히 잃지 않는다
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'

beforeAll(async () => {
    await import('../../src/shared/BaseSampleManager.js')
})

const PATH = '/fake/backup/auto-save-test-2026.json'
const fileOf = (logs) => ({ success: true, content: JSON.stringify({ version: '2.0', data: logs }) })

function setup(readResult) {
    const m = new window.BaseSampleManager({ moduleKey: 'test', moduleName: '테스트', storageKey: 'testSampleLogs', autoSaveFile: 'x.json' })
    m.selectedYear = '2026'
    m.FileAPI = { autoSavePath: PATH, sampleType: 'test' }
    m.showToast = vi.fn()
    window.electronAPI = { readFile: vi.fn(async () => readResult), getAutoSavePath: async () => PATH }
    localStorage.setItem('testAutoSaveEnabled', 'true')
    return m
}

describe('canWriteAutoSave', () => {
    beforeEach(() => { localStorage.clear(); window.isElectron = true })
    afterEach(() => { window.isElectron = undefined; vi.restoreAllMocks() })

    it('사용자가 접수를 모두 지운 빈 목록은 묻지 않고 쓴다', async () => {
        const m = setup(fileOf([{ id: 'a', receptionNumber: '1' }]))
        m.sampleLogs = [{ id: 'a', receptionNumber: '1' }]
        const confirm = vi.spyOn(window, 'confirm')
        expect(await m.canWriteAutoSave()).toBe(true) // 켜진 뒤 첫 저장(로드 직후)
        localStorage.setItem(m.getStorageKey('2026'), '[]')
        m.sampleLogs = []
        expect(await m.canWriteAutoSave()).toBe(true)
        expect(confirm).not.toHaveBeenCalled()
    })

    it('첫 저장 전에 모두 지웠으면 파일에만 남는 접수를 묻는다', async () => {
        const m = setup(fileOf([{ id: 'a', receptionNumber: '1' }]))
        localStorage.setItem(m.getStorageKey('2026'), '[]')
        m.sampleLogs = []
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
        expect(await m.canWriteAutoSave()).toBe(true)
        expect(confirm).toHaveBeenCalledOnce()
    })

    it('저장한 적 없는 빈 목록은 쓰지 않고 파일을 복원한다', async () => {
        const m = setup(fileOf([{ id: 'a', receptionNumber: '1' }]))
        m.sampleLogs = []
        m.restoreFromAutoSave = vi.fn(async () => false)
        expect(await m.canWriteAutoSave()).toBe(false)
        expect(m.restoreFromAutoSave).toHaveBeenCalledOnce()
    })

    it('파일을 못 읽으면(없는 것과 다르게) 쓰지 않는다', async () => {
        const m = setup({ success: false, error: '파일 읽기 중 오류가 발생했습니다.' })
        m.sampleLogs = [{ id: 'a', receptionNumber: '1' }]
        expect(await m.canWriteAutoSave()).toBe(false)
    })

    it('파일이 없으면 쓴다', async () => {
        const m = setup({ success: false, notFound: true })
        m.sampleLogs = [{ id: 'a', receptionNumber: '1' }]
        expect(await m.canWriteAutoSave()).toBe(true)
    })

    it('지금 목록과 같은 파일이면 묻지 않고 쓴다 — ID 없는 옛 접수는 접수번호로 본다', async () => {
        const m = setup(fileOf([{ id: 'a', receptionNumber: '1' }, { receptionNumber: '2' }]))
        m.sampleLogs = [{ id: 'a', receptionNumber: '1' }, { id: 'new-id', receptionNumber: '2' }]
        const confirm = vi.spyOn(window, 'confirm')
        expect(await m.canWriteAutoSave()).toBe(true)
        expect(confirm).not.toHaveBeenCalled()
    })

    it('지금 목록에 없는 접수가 파일에 있으면 묻고, 취소하면 쓰지 않고 자동 저장을 끈다', async () => {
        const m = setup(fileOf([{ id: 'other-pc', receptionNumber: '1' }]))
        m.sampleLogs = [{ id: 'this-pc', receptionNumber: '1' }]
        vi.spyOn(window, 'confirm').mockReturnValue(false)
        expect(await m.canWriteAutoSave()).toBe(false)
        expect(localStorage.getItem('testAutoSaveEnabled')).toBe('false')
    })

    it('같은 접수라도 파일 쪽을 더 나중에 고쳤으면 묻고, 지금 목록이 더 새로우면 묻지 않는다', async () => {
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
        const older = setup(fileOf([{ id: 'a', receptionNumber: '1', updatedAt: '2026-03-02T00:00:00.000Z' }]))
        older.sampleLogs = [{ id: 'a', receptionNumber: '1', updatedAt: '2026-03-01T00:00:00.000Z' }]
        expect(await older.canWriteAutoSave()).toBe(false)
        expect(confirm).toHaveBeenCalledOnce()

        const newer = setup(fileOf([{ id: 'a', receptionNumber: '1', updatedAt: '2026-03-01T00:00:00.000Z' }]))
        newer.sampleLogs = [{ id: 'a', receptionNumber: '1', updatedAt: '2026-03-02T00:00:00.000Z' }]
        expect(await newer.canWriteAutoSave()).toBe(true)
        expect(confirm).toHaveBeenCalledOnce()

        // 지금 목록 쪽에 고친 시각이 없으면(옛 접수) 시각이 있는 파일 쪽을 더 나중으로 본다
        const legacy = setup(fileOf([{ id: 'a', receptionNumber: '1', updatedAt: '2026-03-01T00:00:00.000Z' }]))
        legacy.sampleLogs = [{ id: 'a', receptionNumber: '1' }]
        expect(await legacy.canWriteAutoSave()).toBe(false)
        expect(confirm).toHaveBeenCalledTimes(2)
    })

    it('확인하면 쓰고, 같은 경로는 다시 묻지 않는다', async () => {
        const m = setup(fileOf([{ id: 'other-pc', receptionNumber: '1' }]))
        m.sampleLogs = [{ id: 'this-pc', receptionNumber: '1' }]
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
        expect(await m.canWriteAutoSave()).toBe(true)
        expect(await m.canWriteAutoSave()).toBe(true)
        expect(confirm).toHaveBeenCalledOnce()
    })

    it('겹친 저장이 확인창을 두 번 띄우지 않는다', async () => {
        const m = setup(fileOf([{ id: 'other-pc', receptionNumber: '1' }]))
        m.sampleLogs = [{ id: 'this-pc', receptionNumber: '1' }]
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
        expect(await Promise.all([m.canWriteAutoSave(), m.canWriteAutoSave()])).toEqual([true, true])
        expect(confirm).toHaveBeenCalledOnce()
    })

    it('보고 있는 연도가 아닌 파일은 빈 목록에 복원하지 않는다', async () => {
        const m = setup(fileOf([{ id: 'a', receptionNumber: '1' }]))
        window.electronAPI.getAutoSavePath = async () => '/fake/backup/auto-save-test-2025.json'
        m.sampleLogs = []
        m.restoreFromAutoSave = vi.fn()
        expect(await m.canWriteAutoSave()).toBe(false)
        expect(m.restoreFromAutoSave).not.toHaveBeenCalled()
    })
})

// 리뷰가 지연 응답으로 재현한 두 결함 — 확인을 기다리는 사이 연도가 바뀌거나 목록이 바뀐다
describe('자동 저장 — 확인 응답이 늦을 때', () => {
    const pathOf = (y) => `/fake/backup/auto-save-test-${y}.json`
    const P26 = pathOf('2026'), P27 = pathOf('2027')
    const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r }); return { promise, resolve } }

    /** 파일은 files 에만 있다. gates[path] 가 있으면 그 읽기는 풀어 줄 때까지 기다린다 */
    function harness(year, files) {
        const gates = {}
        const m = new window.BaseSampleManager({ moduleKey: 'test', moduleName: '테스트', storageKey: 'testSampleLogs', autoSaveFile: 'x.json' })
        m.showToast = vi.fn()
        m.filterAndRenderLogs = vi.fn()
        m.updateRecordCount = vi.fn()
        m.triggerAutoSave = vi.fn()
        m.generateNextReceptionNumber = () => ''
        m.FileAPI = {
            sampleType: 'test',
            autoSavePath: pathOf(year),
            autoSave: vi.fn(async (content, path = m.FileAPI.autoSavePath) => {
                const parsed = JSON.parse(content)
                files[path] = Array.isArray(parsed) ? parsed : parsed.data
                return true
            }),
        }
        window.electronAPI = {
            getAutoSavePath: vi.fn(async (t, y) => { if (gates.path) await gates.path.promise; return pathOf(y) }),
            readFile: vi.fn(async (p) => {
                if (gates[p]) await gates[p].promise
                return p in files ? { success: true, content: JSON.stringify({ version: '2.0', data: files[p] }) } : { success: false, notFound: true }
            }),
        }
        localStorage.setItem('testAutoSaveEnabled', 'true')
        m.selectedYear = year
        m._bucketBase = { year }
        return { m, gates }
    }
    /** 연도를 바꾼다 — loadYearData 처럼 연도가 먼저 바뀌고 목록·경로는 그 뒤에 따라온다 */
    function switchYear(m, year) {
        m.selectedYear = year
        m.sampleLogs = m.safeParseArray(m.getStorageKey(year))
        m._bucketBase = { year }
        m.FileAPI.autoSavePath = pathOf(year)
    }

    beforeEach(() => { localStorage.clear(); window.isElectron = true })
    afterEach(() => { window.isElectron = undefined; vi.restoreAllMocks() })

    it('2026 파일을 확인하는 사이 2027 로 바꾸면 확인하지 않은 2027 파일에 쓰지 않는다', async () => {
        const files = { [P27]: [{ id: 'other-pc', receptionNumber: '1' }] } // 2026 파일은 없다 — 2026 확인은 그대로 통과한다
        const { m, gates } = harness('2026', files)
        localStorage.setItem(m.getStorageKey('2026'), JSON.stringify([{ id: 'a', receptionNumber: '1' }]))
        localStorage.setItem(m.getStorageKey('2027'), JSON.stringify([{ id: 'c', receptionNumber: '1' }]))
        m.sampleLogs = m.safeParseArray(m.getStorageKey('2026'))
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
        gates[P26] = deferred()
        const saving = m.performAutoSave()
        await vi.waitFor(() => expect(window.electronAPI.readFile).toHaveBeenCalledWith(P26))
        switchYear(m, '2027')
        gates[P26].resolve()
        await saving
        expect(files[P27]).toEqual([{ id: 'other-pc', receptionNumber: '1' }]) // 2027 파일은 확인 없이 덮이지 않았다
        expect(P26 in files).toBe(false) // 바뀐 뒤의 목록(2027)을 2026 파일에 쓰지도 않는다

        await m.performAutoSave() // 다음 저장은 2027 파일을 따로 확인한다 — 다른 PC 의 접수가 있어 묻고, 취소했다
        expect(confirm).toHaveBeenCalledOnce()
        expect(files[P27]).toEqual([{ id: 'other-pc', receptionNumber: '1' }])
    })

    it('빈 목록 복원을 확인하는 사이 2027 로 바꾸면 2026 백업을 2027 대장에 넣지 않는다', async () => {
        const files = { [P26]: [{ id: 'a', receptionNumber: '1', name: '가짜농가' }] }
        const { m, gates } = harness('2026', files)
        m.sampleLogs = []
        gates.path = deferred() // 복원 직전 「보고 있는 연도의 파일인가」 응답이 늦다 — 확인을 시작하기 전에 건다
        const checking = m.canWriteAutoSave()
        await vi.waitFor(() => expect(window.electronAPI.getAutoSavePath).toHaveBeenCalledWith('test', '2026'))
        switchYear(m, '2027')
        gates.path.resolve()
        expect(await checking).toBe(false)
        expect(localStorage.getItem(m.getStorageKey('2027'))).toBe(null)
        expect(m.sampleLogs).toEqual([])
    })

    it('확인하는 사이 접수했다가 지워도 마지막 파일은 빈 목록이다 — 해시는 실제로 쓴 목록에서', async () => {
        const files = {}
        const { m, gates } = harness('2026', files)
        localStorage.setItem(m.getStorageKey('2026'), '[]') // 저장된 빈 목록
        m.sampleLogs = []
        gates[P26] = deferred()
        const saving = m.performAutoSave()
        await vi.waitFor(() => expect(window.electronAPI.readFile).toHaveBeenCalledWith(P26))
        m.sampleLogs = [{ id: 'b', receptionNumber: '1' }] // 확인을 기다리는 사이 접수 B
        localStorage.setItem(m.getStorageKey('2026'), JSON.stringify(m.sampleLogs))
        gates[P26].resolve()
        await saving
        expect(files[P26]).toEqual([{ id: 'b', receptionNumber: '1' }])

        m.sampleLogs = [] // B 를 지웠다
        localStorage.setItem(m.getStorageKey('2026'), '[]')
        await m.performAutoSave()
        expect(files[P26]).toEqual([])
    })

    it('모두 지우면 실제 파일이 빈 목록으로 바뀐다', async () => {
        const files = { [P26]: [{ id: 'a', receptionNumber: '1' }] }
        const { m } = harness('2026', files)
        localStorage.setItem(m.getStorageKey('2026'), JSON.stringify([{ id: 'a', receptionNumber: '1' }]))
        m.sampleLogs = m.safeParseArray(m.getStorageKey('2026'))
        await m.performAutoSave()
        m.sampleLogs = []
        localStorage.setItem(m.getStorageKey('2026'), '[]')
        await m.performAutoSave()
        expect(files[P26]).toEqual([])
    })

    it('경로를 묻는 사이 2027 로 바꾸면 2027 목록을 2026 파일에 쓰지 않는다', async () => {
        const files = {}
        const { m, gates } = harness('2026', files)
        localStorage.setItem(m.getStorageKey('2026'), JSON.stringify([{ id: 'a', receptionNumber: '1' }]))
        localStorage.setItem(m.getStorageKey('2027'), JSON.stringify([{ id: 'c', receptionNumber: '1' }]))
        m.sampleLogs = m.safeParseArray(m.getStorageKey('2026'))
        gates.path = deferred()
        const saving = m.performAutoSave()
        await vi.waitFor(() => expect(window.electronAPI.getAutoSavePath).toHaveBeenCalledWith('test', '2026'))
        switchYear(m, '2027')
        gates.path.resolve()
        await saving
        expect(files[P26]).toBeUndefined()
        expect(files[P27] ?? [{ id: 'c', receptionNumber: '1' }]).toEqual([{ id: 'c', receptionNumber: '1' }])
    })

    it('확인하는 사이 자동 저장을 끄면 쓰지 않는다', async () => {
        const files = {}
        const { m, gates } = harness('2026', files)
        localStorage.setItem(m.getStorageKey('2026'), JSON.stringify([{ id: 'a', receptionNumber: '1' }]))
        m.sampleLogs = m.safeParseArray(m.getStorageKey('2026'))
        gates.path = deferred()
        const saving = m.performAutoSave()
        await vi.waitFor(() => expect(window.electronAPI.getAutoSavePath).toHaveBeenCalled())
        localStorage.setItem('testAutoSaveEnabled', 'false')
        gates.path.resolve()
        await saving
        expect(files).toEqual({})
    })

    it('연도를 바꾸고 아직 다 읽지 못했으면(메모리는 옛 해 목록) 새 해 파일에 쓰지 않는다', async () => {
        const files = {}
        const { m } = harness('2026', files)
        localStorage.setItem(m.getStorageKey('2026'), JSON.stringify([{ id: 'a', receptionNumber: '1' }]))
        m.sampleLogs = m.safeParseArray(m.getStorageKey('2026'))
        m.selectedYear = '2027' // loadYearData 가 연도만 바꾸고 아직 읽는 중이다 — 목록·기준은 2026 그대로
        await m.performAutoSave()
        expect(files).toEqual({})
    })

    it('복원을 확인하는 사이 접수하면 복원하지 않고, 다음 저장이 그 목록으로 백업을 다시 확인한다', async () => {
        const files = { [P26]: [{ id: 'a', receptionNumber: '1' }] }
        const { m, gates } = harness('2026', files)
        m.sampleLogs = []
        m.restoreFromAutoSave = vi.fn(async () => true)
        gates.path = deferred()
        const checking = m.canWriteAutoSave()
        await vi.waitFor(() => expect(window.electronAPI.getAutoSavePath).toHaveBeenCalledWith('test', '2026'))
        m.sampleLogs = [{ id: 'b', receptionNumber: '2' }]
        localStorage.setItem(m.getStorageKey('2026'), JSON.stringify(m.sampleLogs))
        gates.path.resolve()
        expect(await checking).toBe(false)
        expect(m.restoreFromAutoSave).not.toHaveBeenCalled()

        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
        await m.performAutoSave()
        expect(confirm).toHaveBeenCalledOnce() // 파일에만 있는 a 를 묻는다
        expect(files[P26]).toEqual([{ id: 'a', receptionNumber: '1' }])
    })

    it('빈 새 해의 백업 확인을 기다리는 사이 첫 접수를 저장하면 그 저장은 확인을 따로 해 파일에 쓴다', async () => {
        const files = {}
        const { m, gates } = harness('2026', files)
        m.sampleLogs = []
        gates[P26] = deferred()
        const first = m.performAutoSave() // 빈 목록 — 복원할 것이 있는지 확인 중
        await vi.waitFor(() => expect(window.electronAPI.readFile).toHaveBeenCalledWith(P26))
        m.sampleLogs = [{ id: 'b', receptionNumber: '1' }]
        localStorage.setItem(m.getStorageKey('2026'), JSON.stringify(m.sampleLogs))
        const second = m.performAutoSave() // 첫 접수 뒤의 저장 — 위 확인의 「쓰지 마라」를 물려받으면 다음 변경까지 백업이 비어 있다
        await new Promise(r => setTimeout(r, 0))
        gates[P26].resolve()
        await Promise.all([first, second])
        expect(files[P26]).toEqual([{ id: 'b', receptionNumber: '1' }])
    })

    it('경로를 묻는 사이 2027 로 갔다가 2026 으로 돌아왔는데 2026 을 아직 다 읽지 못했으면(메모리는 2027 목록) 2026 파일에 쓰지 않는다', async () => {
        const files = { [P26]: [{ id: 'a', receptionNumber: '1' }] }
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
        const { m, gates } = harness('2026', files)
        localStorage.setItem(m.getStorageKey('2026'), JSON.stringify([{ id: 'a', receptionNumber: '1' }]))
        localStorage.setItem(m.getStorageKey('2027'), JSON.stringify([{ id: 'c', receptionNumber: '1' }]))
        m.sampleLogs = m.safeParseArray(m.getStorageKey('2026'))
        gates.path = deferred()
        const saving = m.performAutoSave()
        await vi.waitFor(() => expect(window.electronAPI.getAutoSavePath).toHaveBeenCalledWith('test', '2026'))
        switchYear(m, '2027')
        m.selectedYear = '2026' // 다시 2026 — loadYearData 가 아직 읽는 중이라 목록·기준·경로는 2027 그대로
        gates.path.resolve()
        await saving
        expect(confirm).not.toHaveBeenCalled() // 2026 파일을 2027 목록과 견주어 묻지 않는다
        expect(files).toEqual({ [P26]: [{ id: 'a', receptionNumber: '1' }] })
    })

    it('2026 파일을 확인하는 사이 2027 로 갔다가 2026 으로 돌아왔는데 아직 다 읽지 못했으면 쓰지 않는다', async () => {
        const files = { [P26]: [{ id: 'a', receptionNumber: '1' }] }
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
        const { m, gates } = harness('2026', files)
        localStorage.setItem(m.getStorageKey('2026'), JSON.stringify([{ id: 'a', receptionNumber: '1' }]))
        localStorage.setItem(m.getStorageKey('2027'), JSON.stringify([{ id: 'c', receptionNumber: '1' }]))
        m.sampleLogs = m.safeParseArray(m.getStorageKey('2026'))
        gates[P26] = deferred()
        const saving = m.performAutoSave()
        await vi.waitFor(() => expect(window.electronAPI.readFile).toHaveBeenCalledWith(P26))
        switchYear(m, '2027')
        m.selectedYear = '2026'
        m.FileAPI.autoSavePath = P26 // 경로까지 먼저 돌아왔다 — 목록·기준은 아직 2027
        gates[P26].resolve()
        await saving
        expect(confirm).not.toHaveBeenCalled() // 2026 파일을 2027 목록과 견주어 묻지 않는다
        expect(files).toEqual({ [P26]: [{ id: 'a', receptionNumber: '1' }] })
    })

    it('새해 첫 실행(빈 올해 대장)은 올해 파일을 만들지 않고, 2026↔2027 을 오가며 늦은 응답이 와도 각 해의 파일에 그 해 목록만 쓴다', async () => {
        const files = { [P26]: [{ id: 'a', receptionNumber: '1' }] }
        const { m, gates } = harness('2027', files) // 2027-01-01 첫 실행 — 올해 대장 키가 없다
        localStorage.setItem(m.getStorageKey('2026'), JSON.stringify([{ id: 'a', receptionNumber: '1' }, { id: 'a2', receptionNumber: '2' }]))
        m.sampleLogs = []
        await m.performAutoSave()
        expect(P27 in files).toBe(false)

        // 2026 으로 갔다가 2026 확인 응답이 오기 전에 2027 로 돌아온다
        switchYear(m, '2026')
        gates[P26] = deferred()
        const saving = m.performAutoSave()
        await vi.waitFor(() => expect(window.electronAPI.readFile).toHaveBeenCalledWith(P26))
        switchYear(m, '2027')
        gates[P26].resolve()
        await saving
        expect(P27 in files).toBe(false)
        expect(files[P26]).toEqual([{ id: 'a', receptionNumber: '1' }])

        // 2026 에 머물면 2026 파일에 2026 목록이 쓰인다
        switchYear(m, '2026')
        await m.performAutoSave()
        expect(files[P26]).toEqual([{ id: 'a', receptionNumber: '1' }, { id: 'a2', receptionNumber: '2' }])
        expect(P27 in files).toBe(false)
        expect(localStorage.getItem(m.getStorageKey('2027'))).toBe(null)
    })
})
