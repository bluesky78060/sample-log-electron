// SAMPL-1-229 감사 11 — 다른 PC 가 지운 건이 다시 올라가고, 오프라인 수정이 나중에도 올라가지 않았다
import { describe, it, expect } from 'vitest'
import { useTwoPcCloud, rec } from './helpers/two-pc-cloud.js'

describe('감사 11 — 지운 건을 다시 올리지 않는다', () => {
    const t = useTwoPcCloud()

    it('A 가 접수해 올린 3번을 B 가 지우면, A 가 다시 열어도 3번이 클라우드에 되살아나지 않는다', async () => {
        const A = t.makePC(), B = t.makePC()
        await t.open(A)
        await t.on(A, m => { m.sampleLogs.push(rec('3', { updatedAt: new Date().toISOString() })); return m.saveLogs() })
        expect(t.cloud.docs.has('3')).toBe(true)
        await t.open(B)
        await t.on(B, m => m.deleteSample('3'))
        t.tick()
        await t.reload(A)
        expect(t.cloud.docs.has('3')).toBe(false)
        expect(t.localIds(A)).toEqual(['1', '2'])
    })

    it('예전 판이 올린 기록(PC 사본에 syncedAt 없음, PC 시계가 빠름)도 B 가 지우면 되살리지 않는다', async () => {
        const A = t.makePC(), B = t.makePC()
        await t.open(A)
        t.cloud.put(rec('3'))
        // v1.21.1 은 올린 뒤 PC 사본에 syncedAt 을 남기지 않았다. PC 시계가 서버보다 빠르면 다시 읽어도 PC 사본이 남는다
        A.storage.setItem('testSampleLogs_2026', JSON.stringify([...JSON.parse(A.storage.getItem('testSampleLogs_2026')),
            rec('3', { updatedAt: new Date(Date.now() + 3600e3).toISOString() })]))
        await t.reload(A)
        expect(t.cloud.state.uploads).toEqual([])
        await t.open(B)
        await t.on(B, m => m.deleteSample('3'))
        await t.reload(A)
        expect(t.cloud.docs.has('3')).toBe(false)
        expect(t.localIds(A)).toEqual(['1', '2'])
    })

    it('캐시 읽기(일부만 옴)에서 빠진 기록은 남겨 두되 올리지 않는다', async () => {
        const A = t.makePC(), B = t.makePC()
        await t.open(A); await t.open(B)
        await t.on(B, m => m.deleteSample('2'))
        t.cloud.state.cacheOnly = (docs) => docs.filter(d => d.id === '1')
        await t.reload(A)
        expect(t.cloud.docs.has('2')).toBe(false)
        expect(t.localIds(A)).toEqual(['1', '2']) // 캐시 읽기로는 지웠다고 단정하지 않는다
        t.cloud.state.cacheOnly = null
        await t.reload(A)
        expect(t.localIds(A)).toEqual(['1'])
    })
})

describe('감사 11 — 오프라인 수정은 다시 연결되면 올라간다', () => {
    const t = useTwoPcCloud()

    it('오프라인에서 고친 1번이 다시 열 때 올라가 B 에 보인다', async () => {
        const A = t.makePC(), B = t.makePC()
        await t.open(A); await t.open(B)
        t.cloud.state.offline = true
        await t.edit(A, '1', { farmName: '오프라인 수정' })
        expect(t.cloud.docs.get('1').farmName).toBe('농가1')
        t.cloud.state.offline = false
        t.tick()
        await t.reload(A)
        expect(t.cloud.docs.get('1').farmName).toBe('오프라인 수정')
        await t.reload(B)
        expect(t.field(B, '1', 'farmName')).toBe('오프라인 수정')
    })

    it('온라인 복귀 이벤트만으로도 올라간다', async () => {
        const A = t.makePC()
        await t.open(A)
        t.cloud.state.offline = true
        await t.edit(A, '1', { farmName: '오프라인 수정' })
        t.cloud.state.offline = false
        await t.on(A, () => { window.dispatchEvent(new Event('online')) })
        await t.on(A, () => {})
        expect(t.cloud.docs.get('1').farmName).toBe('오프라인 수정')
    })

    it('오프라인 수정보다 나중에 B 가 고쳤으면 B 의 수정이 남는다(나중 수정이 이긴다)', async () => {
        const A = t.makePC(), B = t.makePC()
        await t.open(A); await t.open(B)
        t.cloud.state.offline = true
        await t.edit(A, '1', { farmName: 'A 오프라인' })
        t.cloud.state.offline = false
        await t.edit(B, '1', { farmName: 'B 나중' })
        await t.reload(A)
        expect(t.cloud.docs.get('1').farmName).toBe('B 나중')
        expect(t.field(A, '1', 'farmName')).toBe('B 나중')
    })

    it('오프라인에서 고친 1번을 그동안 B 가 지웠으면 되살리지 않는다(삭제가 이긴다)', async () => {
        const A = t.makePC(), B = t.makePC()
        await t.open(A); await t.open(B)
        t.cloud.state.offline = true
        await t.edit(A, '1', { farmName: 'A 오프라인' })
        t.cloud.state.offline = false
        await t.on(B, m => m.deleteSample('1'))
        await t.reload(A)
        expect(t.cloud.docs.has('1')).toBe(false)
        expect(t.localIds(A)).toEqual(['2'])
    })

    it('오프라인에서 새로 접수한 3번은 다시 열 때 올라간다', async () => {
        const A = t.makePC(), B = t.makePC()
        await t.open(A)
        t.cloud.state.offline = true
        await t.on(A, m => { m.sampleLogs.push(rec('3', { updatedAt: new Date().toISOString() })); return m.saveLogs() })
        t.cloud.state.offline = false
        await t.reload(A)
        expect(t.cloud.docs.has('3')).toBe(true)
        await t.open(B)
        expect(t.localIds(B)).toEqual(['1', '2', '3'])
    })
})
