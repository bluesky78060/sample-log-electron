// @ts-check
// SAMPL-1-217: ID 없는 옛 접수를 클라우드로 옮길 때 — 붙인 ID 를 로컬에 먼저 쓰고, 못 쓰면 올리지 않는다.
import { describe, it, expect, beforeAll, beforeEach } from 'vitest'

const KEY = 'soilSampleLogs_2026'
/** @type {any[]} */ let sets

describe('firestoreDb.migrate — 로컬에 ID 를 쓴 뒤에만 올린다', () => {
    beforeAll(async () => {
        await import('firebase/compat/app')
        await import('firebase/compat/firestore')
        const db = {
            collection: () => ({ doc: (/** @type {string} */ id) => ({ id }) }),
            batch: () => ({ set: (/** @type {any} */ ref, /** @type {any} */ data) => sets.push({ id: ref.id, data }), commit: async () => {} }),
        }
        const w = /** @type {any} */ (window)
        w.firebaseConfig = { isEnabled: () => true, getDb: () => db }
        await import('../../src/shared/firestore-db.js')
    })
    beforeEach(() => { sets = []; localStorage.clear() })

    it('올린 문서와 로컬 접수의 ID 가 같다', async () => {
        localStorage.setItem(KEY, JSON.stringify([{ receptionNumber: '1', name: '옛' }, { id: 'k', receptionNumber: '2' }]))
        const r = await /** @type {any} */ (window).firestoreDb.migrate('soil', 2026, KEY)
        expect(r.success).toBe(true)
        const local = JSON.parse(localStorage.getItem(KEY) || '[]')
        expect(local[0].id).toBeTruthy()
        expect(sets.map(s => s.id).sort()).toEqual(local.map((/** @type {any} */ l) => l.id).sort())
    })

    it('로컬에 못 쓰면 아무것도 올리지 않는다', async () => {
        const before = JSON.stringify([{ receptionNumber: '1', name: '옛' }])
        localStorage.setItem(KEY, before)
        const set = localStorage.setItem
        localStorage.setItem = () => { throw new DOMException('full', 'QuotaExceededError') }
        let r
        try { r = await /** @type {any} */ (window).firestoreDb.migrate('soil', 2026, KEY) } finally { localStorage.setItem = set }
        expect(r.success).toBe(false)
        expect(sets).toEqual([])
        expect(localStorage.getItem(KEY)).toBe(before)
    })

    it('모두 ID 가 있으면 로컬을 다시 쓰지 않는다', async () => {
        const before = JSON.stringify([{ id: 'k', receptionNumber: '2' }])
        localStorage.setItem(KEY, before)
        await /** @type {any} */ (window).firestoreDb.migrate('soil', 2026, KEY)
        expect(localStorage.getItem(KEY)).toBe(before)
        expect(sets.map(s => s.id)).toEqual(['k'])
    })
})
