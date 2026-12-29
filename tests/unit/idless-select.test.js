// SAMPL-1-219: ID 없는 옛 접수를 화면에서 고를 때 — 행 값(rowRef)은 객체마다 다르고 객체에 붙지 않는다
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'

beforeAll(async () => {
    await import('../../src/shared/sync-utils.js')
    await import('../../src/shared/utils.js')
    await import('../../src/shared/BaseSampleManager.js')
    await import('../../src/soil/reception-group.js')
})

const KEY = 'testSampleLogs_2026'
const stored = () => JSON.parse(localStorage.getItem(KEY))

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

beforeEach(() => {
    localStorage.clear()
    window.firebaseConfig = undefined
    window.firestoreDb = undefined
    localStorage.setItem(KEY, JSON.stringify([
        { receptionNumber: '1', name: '갑' },
        { receptionNumber: '2', name: '을' },
        { id: 'a-1', receptionNumber: '3', name: '병' },
    ]))
})

describe('rowRef / findLog', () => {
    it('ID 없는 두 접수는 서로 다른 값을 받고, 그 값으로 각자를 찾는다', async () => {
        const m = await openWindow()
        const [a, b, c] = m.sampleLogs
        expect(m.rowRef(a)).not.toBe(m.rowRef(b))
        expect(m.rowRef(a)).toBe(m.rowRef(a)) // 다시 그려도 같다
        expect(m.rowRef(c)).toBe('a-1')
        expect(m.findLog(m.rowRef(b))).toBe(b)
        expect(m.findLog('a-1')).toBe(c)
        expect(m.findLog('undefined')).toBeUndefined() // 예전 dataset 값으로는 아무것도 고르지 않는다
    })

    it('값은 객체에 붙지 않는다 — 내보내기·저장 문자열에 나가지 않는다', async () => {
        const m = await openWindow()
        m.sampleLogs.forEach(l => m.rowRef(l))
        expect(JSON.stringify(m.sampleLogs)).not.toContain('unnamed/')
        expect(m.sampleLogs.slice(0, 2).every(l => l.id === undefined)).toBe(true)
    })

    it('cloudIds 는 ID 없는 접수의 값과 빈 ID 를 뺀다', async () => {
        const m = await openWindow()
        expect(m.cloudIds([m.rowRef(m.sampleLogs[0]), 'a-1', undefined, '', 0])).toEqual(['a-1', '0'])
    })

    it('실제 ID 가 「unnamed/1」 꼴이어도 ID 없는 접수의 값과 겹치지 않고, 클라우드 삭제에서 빠지지 않는다', async () => {
        localStorage.setItem(KEY, JSON.stringify([{ id: 'unnamed/1', name: '병' }, { name: '갑' }]))
        const m = await openWindow()
        const [real, unnamed] = m.sampleLogs
        expect(m.rowRef(unnamed)).not.toBe(m.rowRef(real))
        expect(m.findLog('unnamed/1')).toBe(real)
        expect(m.cloudIds(['unnamed/1', m.rowRef(unnamed)])).toEqual(['unnamed/1'])
    })
})

describe('deleteSample — 고른 ID 없는 접수만 지운다', () => {
    it('을만 지우면 갑·병이 남는다', async () => {
        const m = await openWindow()
        await m.deleteSample(m.rowRef(m.sampleLogs[1]))
        expect(stored().map(r => r.name)).toEqual(['갑', '병'])
    })
})

describe('idsForEdit — ID 로 계속 가리킬 조작 전에 ID 를 붙여 곧바로 저장한다', () => {
    it('ID 없는 접수에 ID 를 붙여 저장하고 그 ID 를 돌려준다', async () => {
        const m = await openWindow()
        const ref = m.rowRef(m.sampleLogs[1])
        const [id] = m.idsForEdit([ref])
        expect(id).toBeTruthy()
        expect(id.startsWith('unnamed/')).toBe(false)
        expect(stored().find(r => r.name === '을').id).toBe(id)
        expect(m.findLog(id).name).toBe('을')
    })

    it('ID 가 있으면 저장하지 않고 그대로 돌려준다', async () => {
        const m = await openWindow()
        const save = vi.spyOn(m, 'saveLogs')
        expect(m.idsForEdit(['a-1'])).toEqual(['a-1'])
        expect(save).not.toHaveBeenCalled()
    })

    it('그 사이 다른 창이 대장을 바꿨으면 거부되어 null — 저장소·메모리에 ID 가 남지 않는다', async () => {
        const m = await openWindow()
        const ref = m.rowRef(m.sampleLogs[1])
        const other = stored()
        other.push({ id: 'b-9', receptionNumber: '9', name: '정' })
        localStorage.setItem(KEY, JSON.stringify(other))
        expect(m.idForEdit(ref)).toBeNull()
        expect(stored().filter(r => r.id === undefined)).toHaveLength(2)
        await vi.waitFor(() => expect(m.sampleLogs.map(l => l.name)).toContain('정'))
        expect(m.sampleLogs.filter(l => l.id === undefined)).toHaveLength(2)
    })
})

describe('ReceptionGroup.computeBulkTargetIds — keyOf', () => {
    it('행 값으로 견주면 고른 ID 없는 접수만 대상이다', () => {
        const logs = [{ receptionNumber: '1' }, { receptionNumber: '2' }]
        const keys = new Map(logs.map((l, i) => [l, `unnamed/${i}`]))
        const t = window.ReceptionGroup.computeBulkTargetIds(logs, ['unnamed/1'], l => keys.get(l))
        expect([...t]).toEqual(['unnamed/1'])
    })

    it('keyOf 를 주지 않으면 예전처럼 id 로 견준다', () => {
        const t = window.ReceptionGroup.computeBulkTargetIds([{ id: 1, receptionNumber: '5' }, { id: 2, receptionNumber: '6' }], ['2'])
        expect([...t]).toEqual(['2'])
    })
})

describe('저장이 ID 를 붙인 뒤에도 화면의 다른 행을 고를 수 있다', () => {
    it('행 값이 담긴 화면 요소를 저장이 붙인 ID 로 바꾼다', async () => {
        const m = await openWindow()
        m.tableBody = document.createElement('tbody')
        m.tableBody.innerHTML = m.sampleLogs.map(l => `<tr data-id="${m.rowRef(l)}"></tr>`).join('')
        m.sampleLogs[0].done = true
        expect(m.saveLogs()).toBe(true)
        const refs = [...m.tableBody.querySelectorAll('tr')].map(tr => tr.dataset.id)
        expect(refs).toEqual(stored().map(r => r.id))
        await m.deleteSample(refs[1])
        expect(stored().map(r => r.name)).toEqual(['갑', '병'])
    })

    it('열린 우편발송일 창이 기억한 선택도 저장이 붙인 ID 로 바꾼다', async () => {
        const m = await openWindow()
        m.pendingMailDateIds = [m.rowRef(m.sampleLogs[1]), 'a-1']
        expect(m.saveLogs()).toBe(true)
        expect(m.pendingMailDateIds).toEqual([stored()[1].id, 'a-1'])
    })

    it('idsForHandoff: 고르지 않았으면 ID 없는 접수 전부를 저장하고 빈 선택을 넘긴다', async () => {
        const m = await openWindow()
        expect(m.idsForHandoff([])).toEqual([])
        expect(stored().every(r => r.id)).toBe(true)
    })

    it('idsForHandoff: 찾지 못한 이 창의 값은 넘기지 않는다', async () => {
        const m = await openWindow()
        const stale = m.rowRef({ name: '사라진 접수' })
        expect(m.idsForHandoff([stale, 'a-1'])).toEqual(['a-1'])
    })
})
