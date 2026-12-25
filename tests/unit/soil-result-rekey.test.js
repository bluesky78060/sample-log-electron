// @ts-check
import { describe, it, expect, beforeAll, vi } from 'vitest'

/** @type {any} */
let RK
beforeAll(async () => {
    await import('../../src/soil/soil-result-rekey.js')
    RK = /** @type {any} */ (window).SoilResultRekey
})

const T = '_origRowKey'
/** @param {string} id @param {any} parcel @param {string} [rn] */
const log = (id, parcel, rn = '7') => ({ id, receptionNumber: rn, parcels: [parcel] })
const crop = (/** @type {string} */ name, /** @type {string|undefined} */ tag = undefined) => (tag ? { name, [T]: tag } : { name })

describe('rowsOf — 흙토람 행 키', () => {
    it('상위 작물 → 하위 지번 작물 순, 표시번호는 흙토람·목록과 같이 하위 지번 순번 (SAMPL-1-203)', () => {
        const rows = RK.rowsOf(log('s', { crops: [crop('고추'), crop('배추')], subLots: [
            { lotAddress: 'A', crops: [crop('마늘'), crop('무')] }, { lotAddress: 'B', crops: [crop('파')] }] }))
        expect(rows.map((/** @type {any} */ r) => `${r.key}|${r.display}|${r.lot}`)).toEqual([
            's_0_c0|7|p', 's_0_c1|7|p', 's_0_s0_c0|7-1|s:A#0', 's_0_s0_c1|7-1|s:A#0', 's_0_s1_c0|7-2|s:B#0',
        ])
    })
    it('필지가 없으면 레코드 단위 0_0, 작물이 없으면 빈 행 c0', () => {
        expect(RK.rowsOf({ id: 'x', receptionNumber: '1', parcels: [] }).map((/** @type {any} */ r) => r.key)).toEqual(['x_0_0'])
        expect(RK.rowsOf(log('y', { crops: [], subLots: ['B'] })).map((/** @type {any} */ r) => `${r.key}|${r.placeholder}`))
            .toEqual(['y_0_c0|true', 'y_0_s0_c0|true'])
    })
})

describe('planRekey', () => {
    const res = { s_0_c0: { pH: '1.1' }, s_0_c1: { pH: '2.2' } }
    it('첫 작물을 지우면 남은 작물의 결과를 앞자리로 옮기고 지운 작물 결과는 잃음으로 알린다', () => {
        const oldL = log('s', { crops: [crop('고추'), crop('배추')], subLots: [] })
        const newL = log('s', { crops: [crop('배추', 's_0_c1')], subLots: [] })
        const p = RK.planRekey([oldL], [newL], res)
        expect(p.moves).toEqual([['s_0_c1', 's_0_c0']])
        expect(p.lost.map((/** @type {any} */ l) => l.key)).toEqual(['s_0_c0'])
        expect(RK.applyToMap({ ...res }, p)).toEqual({ s_0_c0: { pH: '2.2' } })
    })
    it('사슬 이동(c1→c0, c2→c1)은 출발 값을 먼저 읽는다', () => {
        const r3 = { s_0_c0: { pH: '1' }, s_0_c1: { pH: '2' }, s_0_c2: { pH: '3' } }
        const oldL = log('s', { crops: [crop('a'), crop('b'), crop('c')], subLots: [] })
        const newL = log('s', { crops: [crop('b', 's_0_c1'), crop('c', 's_0_c2')], subLots: [] })
        expect(RK.applyToMap({ ...r3 }, RK.planRekey([oldL], [newL], r3))).toEqual({ s_0_c0: { pH: '2' }, s_0_c1: { pH: '3' } })
    })
    it('지번이 바뀌어도(상위→하위, 지운 하위 지번→상위) 작물이 남으면 결과가 따라간다', () => {
        const oldL = log('s', { crops: [crop('고추'), crop('배추')], subLots: [{ lotAddress: 'A', crops: [] }] })
        const newL = log('s', { crops: [crop('고추', 's_0_c0')], subLots: [{ lotAddress: 'A', crops: [crop('배추', 's_0_c1')] }] })
        const p = RK.planRekey([oldL], [newL], res)
        expect(p.lost).toEqual([])
        expect(RK.applyToMap({ ...res }, p)).toEqual({ s_0_c0: { pH: '1.1' }, s_0_s0_c0: { pH: '2.2' } })
        const r = { s_0_c0: { pH: '1' }, s_0_s0_c0: { pH: '3' }, s_0_s0_c1: { pH: '4' } }
        const oldS = log('s', { crops: [crop('고추')], subLots: [{ lotAddress: 'A', crops: [crop('마늘'), crop('무')] }] })
        const newS = log('s', { crops: [crop('고추', 's_0_c0'), crop('마늘', 's_0_s0_c0'), crop('무', 's_0_s0_c1')], subLots: [] })
        const q = RK.planRekey([oldS], [newS], r)
        expect(q.lost).toEqual([])
        expect(RK.applyToMap({ ...r }, q)).toEqual({ s_0_c0: { pH: '1' }, s_0_c1: { pH: '3' }, s_0_c2: { pH: '4' } })
    })
    it('같은 표시가 두 작물에 있으면 어느 쪽인지 모르므로 잇지 않고 잃는 결과로 알린다', () => {
        const oldL = log('s', { crops: [crop('고추'), crop('배추')], subLots: [] })
        const newL = log('s', { crops: [crop('배추', 's_0_c1'), crop('배추', 's_0_c1')], subLots: [] })
        const p = RK.planRekey([oldL], [newL], res)
        expect(p.lost.map((/** @type {any} */ l) => l.key).sort()).toEqual(['s_0_c0', 's_0_c1'])
        expect(RK.applyToMap({ ...res }, p)).toEqual({})
    })
    it('하위 지번 순서가 바뀌어도 주소로 같은 지번을 찾는다', () => {
        const r = { s_0_s0_c0: { pH: '3' }, s_0_s1_c0: { pH: '4' } }
        const oldL = log('s', { crops: [], subLots: [{ lotAddress: 'A', crops: [crop('m')] }, { lotAddress: 'B', crops: [crop('n')] }] })
        const newL = log('s', { crops: [], subLots: [{ lotAddress: 'B', crops: [crop('n', 's_0_s1_c0')] }] })
        expect(RK.applyToMap({ ...r }, RK.planRekey([oldL], [newL], r))).toEqual({ s_0_s0_c0: { pH: '4' } })
    })
    it('분할로 바뀌어 새 레코드가 된 작물에 결과를 옮긴다', () => {
        const oldL = log('s', { crops: [crop('고추'), crop('배추')], subLots: [{ lotAddress: 'A', crops: [] }] })
        const newA = log('s', { crops: [crop('고추', 's_0_c0')], subLots: [] })
        const newB = log('n', { crops: [crop('배추', 's_0_c1')], subLots: [] }, '7-1')
        const out = RK.applyToMap({ ...res }, RK.planRekey([oldL], [newA, newB], res))
        expect(out).toEqual({ s_0_c0: { pH: '1.1' }, n_0_c0: { pH: '2.2' } })
    })
    it('작물이 없던 빈 행의 결과는 같은 지번에 새로 넣은 첫 작물이 잇는다', () => {
        const r = { s_0_c0: { pH: '5' } }
        const oldL = log('s', { crops: [], subLots: [] })
        const newL = log('s', { crops: [crop('고추')], subLots: [] })
        const p = RK.planRekey([oldL], [newL], r)
        expect(p.changed).toBe(false)
        expect(p.lost).toEqual([])
    })
    it('새 행 자리에 남은 옛 잔재는 지우고 잃음으로 알린다', () => {
        const r = { ...res, s_0_c2: { pH: '9' } }
        const oldL = log('s', { crops: [crop('a', undefined), crop('b')], subLots: [] })
        const newL = log('s', { crops: [crop('a', 's_0_c0'), crop('b', 's_0_c1'), crop('new')], subLots: [] })
        const p = RK.planRekey([oldL], [newL], r)
        expect(p.lost.map((/** @type {any} */ l) => l.key)).toEqual(['s_0_c2'])
        expect(RK.applyToMap({ ...r }, p)).toEqual(res)
    })
    it('남는 행에 같은 값이 있으면 잃음으로 세지 않는다', () => {
        const r = { s_0_c0: { pH: '6' }, s_0_c1: { pH: '6' } }
        const oldL = log('s', { crops: [crop('a'), crop('b')], subLots: [] })
        const newL = log('s', { crops: [crop('b', 's_0_c1')], subLots: [] })
        expect(RK.planRekey([oldL], [newL], r).lost).toEqual([])
    })
    it('작물 없는 필지 둘 중 앞을 지우면 뒤 필지가 앞 필지 결과를 받지 않는다 (리뷰 MAJOR 1)', () => {
        const r = { s_0_c0: { pH: '5.5' } }
        const oldL = { id: 's', receptionNumber: '7', parcels: [{ crops: [], subLots: [] }, { crops: [], subLots: [] }] }
        const newL = { id: 's', receptionNumber: '7', parcels: [{ crops: [], subLots: [] }] }
        const p = RK.planRekey([oldL], [newL], r)
        expect(p.lost.map((/** @type {any} */ l) => l.key)).toEqual(['s_0_c0'])
        expect(RK.applyToMap({ ...r }, p)).toEqual({})
    })
    it('다른 시료(다른 접수)의 같은 값으로 손실을 상쇄하지 않는다 (리뷰 MAJOR 2)', () => {
        const r = { s_0_s0_c0: { pH: '6.0' }, o_0_c0: { pH: '6.0' } }
        const oldS = log('s', { crops: [crop('고추')], subLots: [{ lotAddress: 'A', crops: [crop('마늘')] }] }, '7')
        const oldO = log('o', { crops: [crop('상추')], subLots: [] }, '8')
        const newS = log('s', { crops: [crop('고추', 's_0_c0')], subLots: [] }, '7')  // 마늘을 지웠다
        const newO = log('o', { crops: [crop('상추', 'o_0_c0')], subLots: [] }, '8')
        const p = RK.planRekey([oldS, oldO], [newS, newO], r)
        expect(p.lost.map((/** @type {any} */ l) => l.key)).toEqual(['s_0_s0_c0'])
    })
    it('결과를 읽지 못해도(null) 이어받지 않은 새 자리는 지운다 — 옛 잔재가 새 작물에 붙지 않게 (리뷰 MAJOR 3)', () => {
        const oldL = log('s', { crops: [crop('고추'), crop('배추')], subLots: [] })
        const newL = log('s', { crops: [crop('고추', 's_0_c0'), crop('상추')], subLots: [] })
        const p = RK.planRekey([oldL], [newL], null)
        expect(p.unknown).toBe(true)
        expect(p.remove).toContain('s_0_c1')
        expect(RK.applyToMap({ s_0_c0: { pH: '1' }, s_0_c1: { pH: '6.5' } }, p)).toEqual({ s_0_c0: { pH: '1' } })
        expect(RK.unclaimedOldRows([oldL], p).map((/** @type {any} */ r) => r.key)).toEqual(['s_0_c1'])
    })
    it('바뀐 것이 없으면 changed=false', () => {
        const oldL = log('s', { crops: [crop('a'), crop('b')], subLots: [] })
        const newL = log('s', { crops: [crop('a', 's_0_c0'), crop('b', 's_0_c1')], subLots: [] })
        const p = RK.planRekey([oldL], [newL], res)
        expect(p.changed).toBe(false)
        expect(RK.touchedKeys(p)).toEqual([])
    })
})

describe('stripRowTags', () => {
    it('표시를 뗀 사본을 돌려주고 원본(폼 상태)은 그대로 둔다', () => {
        const c = crop('a', 's_0_c0')
        const sc = crop('m', 's_0_s0_c0')
        const rec = log('s', { crops: [c], subLots: [{ lotAddress: 'A', crops: [sc] }, 'B'] })
        const out = RK.stripRowTags(rec)
        expect(JSON.stringify(out).includes(T)).toBe(false)
        expect(c[T]).toBe('s_0_c0')
        expect(sc[T]).toBe('s_0_s0_c0')
        expect(out.parcels[0].subLots[1]).toBe('B')
    })
})

describe('applyPlan — 저장소 두 곳', () => {
    const plan = { moves: /** @type {Array<[string, string]>} */ ([['s_0_c1', 's_0_c0']]), remove: [] }
    it('IndexedDB에 없는 출발 값은 localStorage에서 가져와 IndexedDB에도 옮긴다 (리뷰 MAJOR 5)', async () => {
        /** @type {Record<string, any>} */
        const idb = { s_0_c0: { pH: '1' } }
        const W = /** @type {any} */ (window)
        W.AnalysisDB = {
            isReady: () => true, init: async () => {},
            updateKeys: async (/** @type {any} */ _t, /** @type {any} */ _y, /** @type {string[]} */ keys, /** @type {any} */ fn) => {
                const partial = Object.fromEntries(keys.filter(k => k in idb).map(k => [k, idb[k]]))
                const next = fn(partial)
                for (const k of keys) { if (k in next) idb[k] = next[k]; else delete idb[k] }
            },
        }
        localStorage.setItem('soilTestResults_2030', JSON.stringify({ s_0_c0: { pH: '1' }, s_0_c1: { pH: '6.5' } }))
        expect((await RK.applyPlan(plan, 2030)).ok).toBe(true)
        expect(idb).toEqual({ s_0_c0: { pH: '6.5' } })
        expect(JSON.parse(localStorage.getItem('soilTestResults_2030') || '{}')).toEqual({ s_0_c0: { pH: '6.5' } })
        delete W.AnalysisDB
    })
    it('두 저장소 값이 어긋나면 저장소마다 자기 값을 옮긴다 — 한쪽 값으로 덮지 않는다 (독립 리뷰 MAJOR)', async () => {
        /** @type {Record<string, any>} */
        const idb = { s_0_c1: { pH: '2.2' } }
        const W = /** @type {any} */ (window)
        W.AnalysisDB = {
            isReady: () => true, init: async () => {},
            updateKeys: async (/** @type {any} */ _t, /** @type {any} */ _y, /** @type {string[]} */ keys, /** @type {any} */ fn) => {
                const partial = Object.fromEntries(keys.filter(k => k in idb).map(k => [k, idb[k]]))
                const next = fn(partial)
                for (const k of keys) { if (k in next) idb[k] = next[k]; else delete idb[k] }
            },
        }
        localStorage.setItem('soilTestResults_2032', JSON.stringify({ s_0_c1: { pH: '7.0' } }))
        expect((await RK.applyPlan(plan, 2032)).ok).toBe(true)
        expect(idb).toEqual({ s_0_c0: { pH: '2.2' } })
        expect(JSON.parse(localStorage.getItem('soilTestResults_2032') || '{}')).toEqual({ s_0_c0: { pH: '7.0' } })
        delete W.AnalysisDB
    })
    it('IndexedDB가 없고 localStorage 쓰기도 실패하면 ok=false (리뷰 MAJOR 6)', async () => {
        localStorage.setItem('soilTestResults_2031', JSON.stringify({ s_0_c1: { pH: '6.5' } }))
        const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota') })
        try {
            expect((await RK.applyPlan(plan, 2031)).ok).toBe(false)
            expect(spy).toHaveBeenCalled()
        } finally {
            spy.mockRestore()
        }
        expect(JSON.parse(localStorage.getItem('soilTestResults_2031') || '{}')).toEqual({ s_0_c1: { pH: '6.5' } })
    })
})

describe('applyPlan — 계획 뒤 다른 창이 같은 레코드를 옮겼으면 멈춘다 (SAMPL-1-207 MAJOR 1)', () => {
    it('계획 때 없던 이동 기록이 같은 레코드를 건드렸으면 쓰지 않고 conflict', async () => {
        const y = 2033
        localStorage.setItem(`soilTestResults_${y}`, JSON.stringify({ s_0_c0: { pH: '2.2' } }))   // 다른 창이 이미 c1→c0
        localStorage.setItem(`soilResultMoves_${y}`, JSON.stringify([{ id: 'other', moves: [['s_0_c1', 's_0_c0']], remove: ['s_0_c0'], before: { s: 'x' }, after: { s: 'y' } }]))
        const plan = { moves: [['s_0_c1', 's_0_c0']], remove: ['s_0_c0'], before: { s: 'x' }, after: { s: 'y' }, seenMoveIds: [] }
        const r = await RK.applyPlan(plan, y)
        expect(r).toMatchObject({ ok: false, conflict: true })
        expect(JSON.parse(localStorage.getItem(`soilTestResults_${y}`) || '{}')).toEqual({ s_0_c0: { pH: '2.2' } })
        expect(RK.readMoves(y).map((/** @type {any} */ e) => e.id)).toEqual(['other'])
    })
    it('다른 레코드의 기록이나 계획 때 본 기록은 막지 않는다', async () => {
        const y = 2034
        localStorage.setItem(`soilTestResults_${y}`, JSON.stringify({ s_0_c0: { pH: '1.1' }, s_0_c1: { pH: '2.2' } }))
        localStorage.setItem(`soilResultMoves_${y}`, JSON.stringify([
            { id: 'seen', moves: [], remove: [], before: { s: 'w' }, after: { s: 'x' } },
            { id: 'o', moves: [], remove: [], before: { o: 'a' }, after: { o: 'b' } }]))
        const plan = { moves: [['s_0_c1', 's_0_c0']], remove: ['s_0_c0'], before: { s: 'x' }, after: { s: 'y' }, seenMoveIds: ['seen'] }
        expect((await RK.applyPlan(plan, y)).ok).toBe(true)
        expect(JSON.parse(localStorage.getItem(`soilTestResults_${y}`) || '{}')).toEqual({ s_0_c0: { pH: '2.2' } })
    })
})

describe('applyPlan — 백업만 옮기지 못하면 옛 자리 값을 남기지 않는다 (SAMPL-1-207 MAJOR 4)', () => {
    const plan = { moves: /** @type {Array<[string, string]>} */ ([['s_0_c1', 's_0_c0']]), remove: ['s_0_c0'] }
    /** @param {Record<string, any>} idb */
    const mockDB = (idb) => ({
        isReady: () => true, init: async () => {},
        updateKeys: async (/** @type {any} */ _t, /** @type {any} */ _y, /** @type {string[]} */ keys, /** @type {any} */ fn) => {
            const next = fn(Object.fromEntries(keys.filter(k => k in idb).map(k => [k, idb[k]])))
            for (const k of keys) { if (k in next) idb[k] = next[k]; else delete idb[k] }
        },
        getMap: async () => JSON.parse(JSON.stringify(idb)),
    })
    for (const removeFails of [false, true]) it(`백업 쓰기가 실패하면 ${removeFails ? '지우기도 실패 → stale' : '백업을 비운다 → dropped'}`, async () => {
        const y = removeFails ? 2036 : 2035
        const W = /** @type {any} */ (window)
        const idb = { s_0_c0: { pH: '5.0' }, s_0_c1: { pH: '6.0' } }
        W.AnalysisDB = mockDB(idb)
        localStorage.setItem(`soilTestResults_${y}`, JSON.stringify({ s_0_c0: { pH: '5.0' }, s_0_c1: { pH: '6.0' } }))
        const realSet = localStorage.setItem.bind(localStorage)
        const realRemove = localStorage.removeItem.bind(localStorage)
        const set = vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => {
            if (String(k).startsWith('soilTestResults_')) throw new Error('quota')
            return realSet(k, v)
        })
        const rm = vi.spyOn(localStorage, 'removeItem').mockImplementation((k) => {
            if (removeFails && String(k).startsWith('soilTestResults_')) throw new Error('denied')
            return realRemove(k)
        })
        try {
            const r = await RK.applyPlan(plan, y)
            expect(r).toMatchObject({ ok: true, backup: removeFails ? 'stale' : 'dropped' })
        } finally {
            set.mockRestore()
            rm.mockRestore()
            delete W.AnalysisDB
        }
        expect(idb).toEqual({ s_0_c0: { pH: '6.0' } })
        if (!removeFails) expect(localStorage.getItem(`soilTestResults_${y}`)).toBeNull()
    })
})

describe('applyPlan — 백업을 비울 때 백업에만 있는 결과는 지우지 않는다 (SAMPL-1-207 리뷰 MAJOR 2)', () => {
    const plan = { moves: /** @type {Array<[string, string]>} */ ([['s_0_c1', 's_0_c0']]), remove: ['s_0_c0'] }
    /** @param {Record<string, any>} idb */
    const mockDB = (idb) => ({
        isReady: () => true, init: async () => {},
        updateKeys: async (/** @type {any} */ _t, /** @type {any} */ _y, /** @type {string[]} */ keys, /** @type {any} */ fn) => {
            const next = fn(Object.fromEntries(keys.filter(k => k in idb).map(k => [k, idb[k]])))
            for (const k of keys) { if (k in next) idb[k] = next[k]; else delete idb[k] }
        },
        getMap: async () => JSON.parse(JSON.stringify(idb)),
    })
    /** @param {number} y @param {Record<string, any>} idb @param {Record<string, any>} ls @param {number} failWrites 처음 몇 번의 백업 쓰기를 실패시킬지 */
    const run = async (y, idb, ls, failWrites) => {
        const W = /** @type {any} */ (window)
        W.AnalysisDB = mockDB(idb)
        localStorage.setItem(`soilTestResults_${y}`, JSON.stringify(ls))
        const realSet = localStorage.setItem.bind(localStorage)
        let n = 0
        const set = vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => {
            if (String(k).startsWith('soilTestResults_') && n++ < failWrites) throw new Error('quota')
            return realSet(k, v)
        })
        try { return await RK.applyPlan(plan, y) }
        finally { set.mockRestore(); delete W.AnalysisDB }
    }
    it('이동 대상이 아닌 접수의 백업 전용 결과가 있으면 백업을 통째로 지우지 않는다', async () => {
        const y = 2037
        const idb = { s_0_c0: { pH: '5.0' }, s_0_c1: { pH: '6.0' } }
        const r = await run(y, idb, { s_0_c0: { pH: '5.0' }, s_0_c1: { pH: '6.0' }, b_0_c0: { pH: '4.4' } }, 99)
        expect(r).toMatchObject({ ok: true, backup: 'stale' })
        expect(JSON.parse(localStorage.getItem(`soilTestResults_${y}`) || '{}').b_0_c0, '🚨 접수 B 의 유일한 결과가 지워졌다').toEqual({ pH: '4.4' })
    })
    it('줄이는 쓰기는 백업에만 있는 옮긴 값을 새 자리에 남긴다', async () => {
        const y = 2038
        const idb = { s_0_c0: { pH: '5.0' }, s_0_c1: { pH: '6.0' } }
        const r = await run(y, idb, { s_0_c0: { pH: '5.0' }, s_0_c1: { pH: '6.5' } }, 1)
        expect(r).toMatchObject({ ok: true, backup: 'dropped' })
        expect(JSON.parse(localStorage.getItem(`soilTestResults_${y}`) || '{}'), '🚨 백업에만 있던 배추 값 6.5 가 사라졌다').toEqual({ s_0_c0: { pH: '6.5' } })
    })
    it('IndexedDB 와 같은 값만 있으면 줄이는 쓰기는 옮긴 행을 비운다', async () => {
        const y = 2039
        const idb = { s_0_c0: { pH: '5.0' }, s_0_c1: { pH: '6.0' }, b_0_c0: { pH: '4.4' } }
        const r = await run(y, idb, { s_0_c0: { pH: '5.0' }, s_0_c1: { pH: '6.0' }, b_0_c0: { pH: '4.4' } }, 1)
        expect(r).toMatchObject({ ok: true, backup: 'dropped' })
        expect(JSON.parse(localStorage.getItem(`soilTestResults_${y}`) || '{}')).toEqual({ b_0_c0: { pH: '4.4' } })
    })
})

describe('planRekey — 저장소마다 잃는 결과를 본다 (독립 리뷰 MAJOR)', () => {
    it('IndexedDB 행이 비어 있어도 백업에 값이 있으면 지워질 결과로 알린다', () => {
        const oldL = log('s', { crops: [crop('고추'), crop('배추')], subLots: [] })
        const newL = log('s', { crops: [crop('고추', 's_0_c0')], subLots: [] })
        const idb = { s_0_c0: { pH: '1.1' }, s_0_c1: {} }
        const ls = { s_0_c0: { pH: '1.1' }, s_0_c1: { pH: '7.0' } }
        expect(RK.planRekey([oldL], [newL], idb).lost).toEqual([])
        expect(RK.planRekey([oldL], [newL], [idb, ls]).lost.map((/** @type {any} */ l) => l.key)).toEqual(['s_0_c1'])
    })
    it('한 저장소에서만 남는 행에 같은 값이 있으면 그 저장소에서는 잃지 않는다 — 다른 저장소 기준으로 따로 본다', () => {
        const oldL = log('s', { crops: [crop('고추'), crop('배추')], subLots: [] })
        const newL = log('s', { crops: [crop('고추', 's_0_c0')], subLots: [] })
        const idb = { s_0_c0: { pH: '7.0' }, s_0_c1: { pH: '7.0' } }
        const ls = { s_0_c0: { pH: '1.1' }, s_0_c1: { pH: '7.0' } }
        expect(RK.planRekey([oldL], [newL], [idb, ls]).lost.map((/** @type {any} */ l) => l.key)).toEqual(['s_0_c1'])
    })
})

describe('흙토람 저장 패치 (칸 단위)', () => {
    it('바꾼 칸만 쓴다 — 다른 창이 옮긴 행의 다른 칸을 옛 값으로 되돌리지 않는다 (2라운드 MAJOR 2)', () => {
        const base = { c0: { pH: '5.5', testDate: '2026-12-01' }, c1: { pH: '6.5', testDate: '2026-12-01' } }
        const snap = { c0: { pH: '5.5', testDate: '' }, c1: { pH: '6.5', testDate: '' } } // 검정일 전체 삭제
        const ops = RK.diffOps(base, snap)
        const store = { c0: { pH: '6.5', testDate: '2026-12-01' } } // 다른 창이 c1→c0으로 옮긴 뒤
        expect(RK.applyOps(store, ops)).toEqual({ c0: { pH: '6.5', testDate: '' } })
    })
    it('실패한 변경과 다음 변경을 합친다 — 앞 변경이 사라지지 않는다 (2라운드 MAJOR 4)', () => {
        const a = RK.diffOps({ A: { pH: '5' } }, { A: { pH: '5.5' } })
        const b = RK.diffOps({ B: { pH: '6' } }, { B: { pH: '6.5' } })
        expect(RK.applyOps({ A: { pH: '5' }, B: { pH: '6' } }, RK.mergeOps(a, b))).toEqual({ A: { pH: '5.5' }, B: { pH: '6.5' } })
    })
    it('칸을 비우거나 행을 지우는 변경도 옮긴다', () => {
        const ops = RK.diffOps({ A: { pH: '5', ec: '1' }, B: { pH: '6' } }, { A: { pH: '5' } })
        expect(RK.applyOps({ A: { pH: '5', ec: '1' }, B: { pH: '6' } }, ops)).toEqual({ A: { pH: '5' } })
    })
})

describe('remapOps — 옮긴 기록에 맞춰 못 쓴 패치를 옮긴다 (3라운드 MAJOR 1)', () => {
    it('옮겨 간 행의 패치는 새 키로, 지운 행·다른 값이 들어선 행의 패치는 버린다', () => {
        const ops = new Map([
            ['c1', { fields: { pH: '7.0' } }],   // 배추 — c0으로 옮겨 감
            ['c0', { fields: { ec: '1' } }],     // 고추 — 지워지고 배추가 들어섬
            ['c2', { fields: { ec: '2' } }],     // 무 — c1로 옮겨 감
            ['x', { fields: { ec: '3' } }],      // 상관없는 행
        ])
        const out = RK.remapOps(ops, { moves: [['c1', 'c0'], ['c2', 'c1']], remove: [] })
        expect(Object.fromEntries(out)).toEqual({ c0: { fields: { pH: '7.0' } }, c1: { fields: { ec: '2' } }, x: { fields: { ec: '3' } } })
    })
})

describe('applyOps cas — 못 쓴 변경을 다시 쓸 때 (4라운드 MAJOR 1·2)', () => {
    it('그 칸이 바꾸기 전 값이면 쓰고, 다른 작물의 결과가 옮겨 왔으면 덮지 않고 알린다', () => {
        const ops = RK.diffOps({ c1: { pH: '2.2' } }, { c1: { pH: '7.0' } })   // 배추 2.2→7.0, 쓰지 못함
        /** @type {string[]} */
        const conflicts = []
        expect(RK.applyOps({ c1: { pH: '2.2' } }, ops, { cas: true, conflicts })).toEqual({ c1: { pH: '7.0' } })
        expect(conflicts).toEqual([])
        // 이동 기록 없이 c2(무 8.0)가 c1로 옮겨 온 뒤
        expect(RK.applyOps({ c1: { pH: '8.0' } }, ops, { cas: true, conflicts })).toEqual({ c1: { pH: '8.0' } })
        expect(conflicts).toEqual(['c1.pH'])
    })
    it('이미 같은 값이면 충돌로 세지 않는다 (IndexedDB에는 쓰였고 백업만 못 쓴 경우)', () => {
        const ops = RK.diffOps({ c1: { pH: '2.2' } }, { c1: { pH: '7.0' } })
        /** @type {string[]} */
        const conflicts = []
        RK.applyOps({ c1: { pH: '7.0' } }, ops, { cas: true, conflicts })
        expect(conflicts).toEqual([])
    })
    it('합친 변경의 prev는 처음 값이다', () => {
        const a = RK.diffOps({ c1: { pH: '2.2' } }, { c1: { pH: '5' } })
        const b = RK.diffOps({ c1: { pH: '5' } }, { c1: { pH: '7.0' } })
        expect(RK.applyOps({ c1: { pH: '2.2' } }, RK.mergeOps(a, b), { cas: true })).toEqual({ c1: { pH: '7.0' } })
    })
})

describe('remapKey — 입력 중인 칸의 키를 옮긴 기록 한 건에 맞춘다', () => {
    const entry = { moves: /** @type {Array<[string, string]>} */ ([['c1', 'c0'], ['c2', 'c1']]), remove: ['x'] }
    it('옮겨진 키는 새 자리, 사슬도 출발 기준', () => {
        expect(RK.remapKey('c1', entry)).toBe('c0')
        expect(RK.remapKey('c2', entry)).toBe('c1')
    })
    it('지운 키·다른 값이 들어선 키는 null, 기록에 없는 키는 그대로', () => {
        expect(RK.remapKey('x', entry)).toBeNull()
        expect(RK.remapKey('c0', entry)).toBeNull()
        expect(RK.remapKey('z', entry)).toBe('z')
    })
})

describe('traceKey — 입력 중인 칸이 어느 행이 됐는지 옮긴 기록으로만 확정한다', () => {
    const oldL = log('s', { crops: [crop('고추'), crop('배추')], subLots: [] })
    const newL = log('s', { crops: [crop('배추', 's_0_c1')], subLots: [] })
    /** @type {any} */ let entry
    beforeAll(() => {
        const plan = RK.planRekey([oldL], [newL], {})
        entry = { id: 'e1', moves: plan.moves, remove: plan.remove, before: plan.before, after: plan.after }
    })
    const from = (/** @type {string} */ key) => ({ key, logId: 's', fp: RK.fingerprint(oldL), seen: new Set() })
    it('기록이 그린 모양에서 지금 모양까지 이어지면 새 키', () => {
        expect(RK.traceKey(from('s_0_c1'), [entry], [newL])).toEqual({ key: 's_0_c0', logId: 's' })
        expect(RK.traceKey(from('s_0_c0'), [entry], [newL])).toBeNull()
    })
    it('바뀌었는데 기록이 없으면 undefined(기다림), 다른 레코드의 기록은 증거가 아니다', () => {
        expect(RK.traceKey(from('s_0_c1'), [], [newL])).toBeUndefined()
        const other = { id: 'e2', moves: [], remove: [], before: { o: 'x' }, after: { o: 'x' } }
        expect(RK.traceKey(from('s_0_c0'), [other], [newL])).toBeUndefined()
    })
    it('바뀌지 않았으면 기록 없이 같은 키, 이미 본 기록은 건너뛴다', () => {
        expect(RK.traceKey(from('s_0_c0'), [], [oldL])).toEqual({ key: 's_0_c0', logId: 's' })
        expect(RK.traceKey({ ...from('s_0_c1'), seen: new Set(['e1']) }, [entry], [newL])).toBeUndefined()
    })
    it('면적만 바뀌어도 모양이 바뀐 것으로 본다 (reshaped)', () => {
        const a = log('s', { crops: [crop('고추')], subLots: [] })
        const b = log('s', { crops: [{ ...crop('고추', 's_0_c0'), area: '999' }], subLots: [] })
        const p = RK.planRekey([a], [b], {})
        expect(p.changed).toBe(false)
        expect(p.reshaped).toBe(true)
    })
})

describe('markMoving / movingPending — 결과를 옮기는 중 표시', () => {
    it('표시가 있으면 그 연도만 기다리고, 지우면 끝난다', () => {
        const done = RK.markMoving(2033)
        expect(RK.movingPending(2033)).toBe(true)
        expect(RK.movingPending(2034)).toBe(false)
        done()
        expect(RK.movingPending(2033)).toBe(false)
    })
    it('두 저장의 표시는 따로 지워진다', () => {
        const a = RK.markMoving(2033)
        const b = RK.markMoving(2033)
        a()
        expect(RK.movingPending(2033)).toBe(true)
        b()
        expect(RK.movingPending(2033)).toBe(false)
    })
    it('새 표시를 남길 때 오래된 표시는 치운다', () => {
        localStorage.setItem('soilResultMoving_2033:old', String(Date.now() - 20000))
        const done = RK.markMoving(2033)
        expect(localStorage.getItem('soilResultMoving_2033:old')).toBeNull()
        done()
    })
    it('창이 닫혀 남은 표시는 10초 뒤 보지 않는다', () => {
        const done = RK.markMoving(2033)
        expect(RK.movingPending(2033, Date.now() + 9000)).toBe(true)
        expect(RK.movingPending(2033, Date.now() + 10001)).toBe(false)
        done()
    })
})

describe('legacyShiftMessage — 경고가 가리키는 행 (SAMPL-1-207 B)', () => {
    const lot = { lotAddress: '내성리 100-1', crops: [crop('고추')] }
    it('작물이 있는 행은 「접수번호 작물」로 적는다', () => {
        const before = log('s', { crops: [crop('고추'), crop('마늘')], subLots: [lot] })
        const after = log('s', { crops: [crop('마늘')], subLots: [lot] })
        const msg = RK.legacyShiftMessage([{ before, after }], [{ s_0_c0: { pH: '1.1' } }], new Set(), 2026)
        expect(msg).toContain('흙토람에서 7 마늘 행의 결과를 확인하세요')
    })
    it('작물이 없는 상위 행은 작물이 없다고 적는다 — 「7 행」처럼 번호만 쓰지 않는다', () => {
        const before = log('s', { crops: [crop('고추')], subLots: [lot] })
        const after = log('s', { crops: [], subLots: [lot] })
        const msg = RK.legacyShiftMessage([{ before, after }], [{ s_0_c0: { pH: '1.1' } }], new Set(), 2026)
        expect(msg).toContain('흙토람에서 7(작물 없음) 행의 결과를 확인하세요')
    })
})
