// SAMPL-1-229 독립 리뷰(codex) 지적 8건의 재현 — 업로드 표시(syncedAt)·시계·캐시 읽기·창 사이 병합·재시도
import { describe, it, expect, beforeAll } from 'vitest'
import { useTwoPcCloud, rec, YEAR } from './helpers/two-pc-cloud.js'

let SyncUtils
beforeAll(async () => { await import('../../src/shared/sync-utils.js'); SyncUtils = window.SyncUtils })

describe('리뷰 지적 — 업로드 표시가 아직 안 올린 수정에 붙지 않는다', () => {
    const t = useTwoPcCloud()

    it('①-b 첫 업로드 성공 표시가 둘째 수정(실패)을 덮지 않는다', async () => {
        const A = t.makePC()
        await t.open(A)
        let release
        t.cloud.state.gate = new Promise(r => { release = r })
        globalThis.localStorage = A.storage
        A.m.sampleLogs.find(l => l.id === '1').testResult = '적합'
        A.m.saveLogs()                                     // 첫 업로드 — 응답 대기(성공할 것)
        t.cloud.state.gate = null
        t.cloud.state.writesFail = true
        A.m.sampleLogs.find(l => l.id === '1').testResult = '부적합'
        A.m.saveLogs()                                     // 둘째 업로드 — 실패
        await t.on(A, async () => { t.cloud.state.writesFail = false; release() })
        const local = A.m.sampleLogs.find(l => l.id === '1')
        expect(local.testResult).toBe('부적합')
        expect(SyncUtils.isPendingUpload(local)).toBe(true)
        await t.reload(A)
        expect(t.cloud.docs.get('1').testResult).toBe('부적합')
    })
})

describe('리뷰 지적 — 시계·캐시 읽기', () => {
    const t = useTwoPcCloud()

    it('② 서버 시각의 소수 초를 버리지 않는다', () => {
        expect(SyncUtils.getTimestamp({ seconds: 100, nanoseconds: 900000000 })).toBe(100900)
        const r = SyncUtils.mergeCloudData(
            [{ id: '1', farmName: '옛', updatedAt: new Date(100100).toISOString(), syncedAt: { seconds: 99, nanoseconds: 0 } }],
            [{ id: '1', farmName: '새', updatedAt: { seconds: 100, nanoseconds: 900000000 }, syncedAt: { seconds: 100, nanoseconds: 900000000 } }])
        expect(r.data[0].farmName).toBe('새')
        expect(r.toUpload).toEqual([])
    })

    it('③ PC 시계가 늦어도, 받은 뒤 아무도 안 고친 기록의 이 PC 수정은 다시 읽을 때 이긴다', async () => {
        const A = t.makePC()
        t.cloud.state.skewMs = 120000 // 서버가 PC 보다 2분 빠르다
        t.cloud.put(rec('1'))
        await t.open(A)
        t.cloud.state.writesFail = true
        await t.edit(A, '1', { farmName: 'A 수정' })
        t.cloud.state.writesFail = false
        await t.reload(A)
        expect(t.field(A, '1', 'farmName')).toBe('A 수정')
        expect(t.cloud.docs.get('1').farmName).toBe('A 수정')
    })

    it('④ SDK 캐시 읽기(fromCache)로 병합했으면 올리지 않는다 — 캐시에 없는 B 의 나중 수정을 덮지 않는다', async () => {
        const A = t.makePC(), B = t.makePC()
        await t.open(A); await t.open(B)
        t.cloud.state.writesFail = true
        await t.edit(A, '1', { farmName: 'A 수정' })
        t.cloud.state.writesFail = false
        const stale = JSON.parse(JSON.stringify([...t.cloud.docs.values()]))
        await t.edit(B, '1', { farmName: 'B 나중' })
        t.cloud.state.cacheOnly = () => stale
        await t.reload(A)
        expect(t.cloud.docs.get('1').farmName).toBe('B 나중')
        t.cloud.state.cacheOnly = null
        await t.reload(A)
        expect(t.cloud.docs.get('1').farmName).toBe('B 나중')
        expect(t.field(A, '1', 'farmName')).toBe('B 나중')
    })
})

describe('리뷰 지적 — 같은 PC 의 다른 창·연도 전환', () => {
    const t = useTwoPcCloud()

    it('⑤ 다른 창이 옛 사본(syncedAt 없음)으로 저장해도 업로드 표시가 지워지지 않는다', async () => {
        const A = t.makePC(), B = t.makePC()
        const A2 = t.sameWindow(A)
        await t.open(A)
        let release
        t.cloud.state.gate = new Promise(r => { release = r })
        globalThis.localStorage = A.storage
        A.m.sampleLogs.push(rec('3', { updatedAt: new Date().toISOString() }))
        A.m.saveLogs()                                    // 업로드 응답 대기
        t.cloud.state.offline = true                      // 다른 창이 3 을 syncedAt 없이 읽는다(클라우드 읽기 실패 — 올리지도 않는다)
        await t.open(A2)
        t.cloud.state.offline = false
        await t.on(A, () => { t.cloud.state.gate = null; release() })
        await t.edit(A2, '1', { farmName: '둘째 창' })
        const s3 = JSON.parse(A.storage.getItem(`testSampleLogs_${YEAR}`)).find(l => l.id === '3')
        expect(s3.syncedAt).toBeTruthy()
        await t.open(B)
        await t.on(B, m => m.deleteSample('3'))
        await t.reload(A2)
        expect(t.cloud.docs.has('3')).toBe(false)
    })

    it('⑥ 업로드 중 연도를 바꿔도 원래 연도 대장에 업로드 표시가 남는다', async () => {
        const A = t.makePC(), B = t.makePC()
        await t.open(A)
        let release
        t.cloud.state.gate = new Promise(r => { release = r })
        globalThis.localStorage = A.storage
        A.m.sampleLogs.push(rec('3', { updatedAt: new Date().toISOString() }))
        A.m.saveLogs()
        await t.on(A, async m => { m.selectedYear = '2025'; await m.loadYearData('2025') })
        await t.on(A, () => { t.cloud.state.gate = null; release() })
        const s3 = JSON.parse(A.storage.getItem(`testSampleLogs_${YEAR}`)).find(l => l.id === '3')
        expect(s3.syncedAt).toBeTruthy()
        await t.open(B)
        await t.on(B, m => m.deleteSample('3'))
        await t.on(A, async m => { m.selectedYear = YEAR })
        await t.reload(A)
        expect(t.cloud.docs.has('3')).toBe(false)
    })
})

describe('리뷰 지적 — 재시도', () => {
    const t = useTwoPcCloud()

    it('⑦ 30초 안의 온라인 복귀 재시도도 올린다', async () => {
        const A = t.makePC()
        A.storage.setItem(`testSampleLogs_${YEAR}`, JSON.stringify([rec('3', { updatedAt: new Date().toISOString() })]))
        t.cloud.state.writesFail = true
        await t.open(A)                                   // 읽기는 됐고(30초 캐시) 3 업로드는 실패
        expect(t.cloud.docs.has('3')).toBe(false)
        t.cloud.state.writesFail = false
        await t.on(A, () => { window.dispatchEvent(new Event('online')) })
        await t.on(A, () => {})
        expect(t.cloud.docs.has('3')).toBe(true)
    })

    it('⑧ 다른 기록의 업로드 성공이 실패한 기록의 재시도를 취소하지 않는다', async () => {
        const A = t.makePC()
        await t.open(A)
        t.cloud.state.writesFail = true
        await t.edit(A, '1', { farmName: '실패한 수정' })
        t.cloud.state.writesFail = false
        await t.edit(A, '2', { farmName: '성공한 수정' })
        await t.on(A, () => { window.dispatchEvent(new Event('online')) })
        await t.on(A, () => {})
        expect(t.cloud.docs.get('1').farmName).toBe('실패한 수정')
    })
})
