// SAMPL-1-221: 분석결과 저장소 쓰기 — 실패는 알리고 false, 되돌리기는 그 키만
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'

/** @type {any} */
let ResultStore

beforeAll(async () => {
    await import('../../src/shared/result-store.js')
    ResultStore = /** @type {any} */ (window).ResultStore
})

/** @returns {Storage & { data: Record<string, string> }} */
function memStorage(failKey = '') {
    const data = /** @type {Record<string, string>} */ ({})
    return /** @type {any} */ ({
        data,
        getItem: (k) => (k in data ? data[k] : null),
        setItem: (k, v) => {
            if (failKey && k === failKey) throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' })
            data[k] = String(v)
        },
    })
}

describe('ResultStore', () => {
    beforeEach(() => { /** @type {any} */ (window).showToast = vi.fn() })

    it('쓰면 true, 저장 형식은 JSON 맵 그대로', () => {
        const s = memStorage()
        expect(ResultStore.write('waterTestResults_2026', { a: { pH: '7' } }, s)).toBe(true)
        expect(JSON.parse(s.data.waterTestResults_2026)).toEqual({ a: { pH: '7' } })
        expect(/** @type {any} */ (window).showToast).not.toHaveBeenCalled()
    })

    it('용량 초과면 false 와 용량 안내 한 번', () => {
        const s = memStorage('k')
        expect(ResultStore.write('k', { a: 1 }, s)).toBe(false)
        expect(/** @type {any} */ (window).showToast).toHaveBeenCalledTimes(1)
        expect(/** @type {any} */ (window).showToast).toHaveBeenCalledWith(ResultStore.FAIL_QUOTA, 'error')
    })

    it('그 밖의 실패는 일반 안내', () => {
        expect(ResultStore.failMessage(new Error('x'))).toBe(ResultStore.FAIL_OTHER)
        expect(ResultStore.failMessage(null)).toBe(ResultStore.FAIL_OTHER)
    })

    it('되돌리기는 그 키만 — 다른 창이 그 사이 쓴 키는 남긴다', () => {
        const s = memStorage()
        s.setItem('k', JSON.stringify({ mine: { pH: 'new', totalColiform: '7' }, other: { pH: 'theirs' } }))
        expect(ResultStore.revertOne('k', 'mine', { pH: 'old', totalColiform: '7' }, JSON.stringify({ pH: 'new', totalColiform: '7' }), s)).toBe(true)
        expect(JSON.parse(s.data.k)).toEqual({ mine: { pH: 'old', totalColiform: '7' }, other: { pH: 'theirs' } })
    })

    it('없던 결과는 되돌리면 지운다', () => {
        const s = memStorage()
        s.setItem('k', JSON.stringify({ mine: { pH: 'new' }, other: {} }))
        expect(ResultStore.revertOne('k', 'mine', undefined, JSON.stringify({ pH: 'new' }), s)).toBe(true)
        expect(JSON.parse(s.data.k)).toEqual({ other: {} })
    })

    it('되돌리지 못하면 false 와 경고', () => {
        const s = memStorage()
        s.data.k = JSON.stringify({ mine: { pH: 'new' } })
        const failing = /** @type {any} */ ({ getItem: s.getItem, setItem: () => { throw new Error('x') } })
        expect(ResultStore.revertOne('k', 'mine', undefined, JSON.stringify({ pH: 'new' }), failing)).toBe(false)
        expect(/** @type {any} */ (window).showToast).toHaveBeenCalledWith(ResultStore.REVERT_FAILED, 'warning')
    })

    it('그 키를 다른 창이 그 뒤에 저장했으면 건드리지 않고 알린다', () => {
        const s = memStorage()
        const theirs = { mine: { pH: 'theirs' } }
        s.setItem('k', JSON.stringify(theirs))
        expect(ResultStore.revertOne('k', 'mine', { pH: 'old' }, JSON.stringify({ pH: 'new' }), s)).toBe(false)
        expect(JSON.parse(s.data.k)).toEqual(theirs)
        expect(/** @type {any} */ (window).showToast).toHaveBeenCalledWith(ResultStore.REVERT_SKIPPED, 'warning')
    })
})
