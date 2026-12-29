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
