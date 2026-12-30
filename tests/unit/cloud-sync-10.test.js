// SAMPL-1-229 감사 10 — 저장할 때마다 그해 전체를 올려 다른 PC 의 수정이 되돌아가고 지운 건이 되살아났다
import { describe, it, expect } from 'vitest'
import { useTwoPcCloud, rec } from './helpers/two-pc-cloud.js'

describe('감사 10 — 저장할 때 바뀐 기록만 올린다', () => {
    const t = useTwoPcCloud()

    it('A 가 2번만 고쳐 저장해도 B 가 고친 1번이 클라우드에서 되돌아가지 않는다', async () => {
        const A = t.makePC(), B = t.makePC()
        await t.open(A); await t.open(B)
        await t.edit(B, '1', { farmName: 'B가 고침' })
        await t.edit(A, '2', { farmName: 'A가 고침' })
        expect(t.cloud.docs.get('1').farmName).toBe('B가 고침')
        expect(t.cloud.docs.get('2').farmName).toBe('A가 고침')
        expect(t.cloud.state.uploads.at(-1)).toEqual(['2'])
        await t.reload(A)
        expect(t.field(A, '1', 'farmName')).toBe('B가 고침')
    })

    it('B 가 지운 2번이 A 의 저장으로 되살아나지 않는다', async () => {
        const A = t.makePC(), B = t.makePC()
        await t.open(A); await t.open(B)
        await t.on(B, m => m.deleteSample('2'))
        expect(t.cloud.docs.has('2')).toBe(false)
        await t.edit(A, '1', { farmName: 'A가 고침' })
        expect(t.cloud.docs.has('2')).toBe(false)
        await t.reload(A)
        expect(t.localIds(A)).toEqual(['1'])
    })

    it('updatedAt 을 올리지 않은 수정(분석결과 판정 옮기기 등)도 그 기록은 올라간다', async () => {
        const A = t.makePC()
        await t.open(A)
        await t.on(A, m => { m.sampleLogs.find(l => l.id === '1').testResult = '적합'; return m.saveLogs() })
        expect(t.cloud.docs.get('1').testResult).toBe('적합')
        expect(t.cloud.state.uploads.at(-1)).toEqual(['1'])
    })

    it('새로 접수한 기록은 올라가 다른 PC 에 보인다', async () => {
        const A = t.makePC(), B = t.makePC()
        await t.open(A)
        await t.on(A, m => { m.sampleLogs.push(rec('3', { updatedAt: new Date().toISOString() })); return m.saveLogs() })
        expect(t.cloud.state.uploads.at(-1)).toEqual(['3'])
        await t.open(B)
        expect(t.localIds(B)).toEqual(['1', '2', '3'])
    })
})
