import { describe, it, expect, beforeAll } from 'vitest'

/** @type {any} */
let B

beforeAll(async () => {
    await import('../../src/shared/batch-chunks.js')
    B = /** @type {any} */ (window).BatchChunks
})

const docs = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `d${from + i}` }))

describe('chunkByGroup — 같은 groupId 는 같은 청크', () => {
    it('groupId 가 없으면 크기대로 자른다(기존 동작)', () => {
        const c = B.chunkByGroup(docs(1000), 450)
        expect(c.map(x => x.length)).toEqual([450, 450, 100])
    })
    it('기존 449건 + 같은 그룹 2건이면 두 건이 같은 청크로 간다', () => {
        const all = [...docs(449), { id: 'compost', groupId: 'g' }, { id: 'liquid', groupId: 'g' }]
        const c = B.chunkByGroup(all, 450)
        const where = (id) => c.findIndex(ch => ch.some(d => d.id === id))
        expect(where('compost')).toBe(where('liquid'))
        expect(c.flat()).toHaveLength(451)
        expect(c.every(ch => ch.length <= 450)).toBe(true)
    })
    it('그룹이 떨어져 있어도(사이에 다른 레코드) 같은 청크로 모은다', () => {
        const all = [{ id: 'a', groupId: 'g' }, ...docs(449), { id: 'b', groupId: 'g' }]
        const c = B.chunkByGroup(all, 450)
        expect(c.findIndex(ch => ch.some(d => d.id === 'a'))).toBe(c.findIndex(ch => ch.some(d => d.id === 'b')))
    })
    it('모든 문서가 한 번씩만 들어간다', () => {
        const all = [...docs(900), ...Array.from({ length: 30 }, (_, i) => ({ id: `g${i}`, groupId: `x${i % 7}` }))]
        const ids = B.chunkByGroup(all, 450).flat().map(d => d.id).sort()
        expect(ids).toEqual(all.map(d => d.id).sort())
    })
    it('청크보다 큰 그룹은 어쩔 수 없이 나뉜다', () => {
        const big = Array.from({ length: 10 }, (_, i) => ({ id: `b${i}`, groupId: 'big' }))
        const c = B.chunkByGroup([...docs(2), ...big], 4)
        expect(c.flat()).toHaveLength(12)
        expect(c.every(ch => ch.length <= 4)).toBe(true)
    })
    it('빈 배열', () => expect(B.chunkByGroup([], 450)).toEqual([]))
})
