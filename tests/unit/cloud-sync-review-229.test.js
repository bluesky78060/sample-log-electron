// SAMPL-1-229 독립 리뷰(codex) 지적 8건의 재현 — 업로드 표시(syncedAt)·시계·캐시 읽기·창 사이 병합·재시도
import { describe, it, expect, beforeAll, vi } from 'vitest'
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

describe('2라운드 리뷰 지적', () => {
    const t = useTwoPcCloud()

    it('Ⓐ 업로드 표시를 쓰기 직전 대장이 바뀌었으면 쓰지 않는다 — 다른 창의 새 접수를 지우지 않는다', async () => {
        const A = t.makePC()
        await t.open(A)
        const key = `testSampleLogs_${YEAR}`
        const real = A.storage.getItem
        let armed = false
        A.storage.getItem = (k) => {
            const v = real(k)
            // 업로드 표시를 붙이려 읽은 바로 뒤 다른 창이 새 접수 9 를 저장한다
            if (k === key && armed) { armed = false; A.storage.setItem(key, JSON.stringify([...JSON.parse(v), rec('9')])) }
            return v
        }
        await t.on(A, m => { m.sampleLogs.find(l => l.id === '1').testResult = '적합'; m.saveLogs(); armed = true })
        A.storage.getItem = real
        expect(JSON.parse(A.storage.getItem(key)).map(l => l.id)).toContain('9')
    })

    it('Ⓑ PC 시계가 빨랐다가 바로잡혀도, 그 뒤 수정이 미래 시각을 받아 다른 PC 의 나중 수정을 덮지 않는다', async () => {
        const A = t.makePC(), B = t.makePC()
        await t.open(A); await t.open(B)
        t.cloud.state.skewMs = -600000                     // A 시계가 서버보다 10분 빠르다
        await t.edit(A, '1', { farmName: 'A 첫 수정' })     // 올라감 — A 사본의 syncedAt 은 A 시계
        t.cloud.state.skewMs = 0                           // 시계를 바로잡는다(A 시계 = 서버)
        vi.setSystemTime(Date.now() - 600000 + 1000)
        t.cloud.state.writesFail = true
        await t.on(A, m => {                               // updatedAt 없이 고친다(분석결과 판정 옮기기처럼)
            m.sampleLogs.find(l => l.id === '1').testResult = 'A 둘째'
            return m.saveLogs()
        })
        t.cloud.state.writesFail = false
        vi.setSystemTime(Date.now() + 60000)
        await t.on(B, m => {
            const l = m.sampleLogs.find(x => x.id === '1')
            Object.assign(l, { farmName: 'B 나중', updatedAt: new Date().toISOString() })
            return m.saveLogs()
        })
        vi.setSystemTime(Date.now() + 1000)
        await t.on(A, m => { m._firebaseCache.clear(); return m.loadYearData(YEAR) })
        expect(t.cloud.docs.get('1').farmName).toBe('B 나중')
    })

    it('Ⓒ 다른 창의 옛 업로드 표시(T0)가 새 표시(T1)를 되돌리지 않는다', async () => {
        const A = t.makePC()
        const A2 = t.sameWindow(A)
        await t.open(A)
        let release
        t.cloud.state.gate = new Promise(r => { release = r })
        globalThis.localStorage = A.storage
        t.tick()
        Object.assign(A.m.sampleLogs.find(l => l.id === '1'), { farmName: 'A 수정', updatedAt: new Date().toISOString() })
        A.m.saveLogs()                                     // 업로드 응답 대기
        t.cloud.state.offline = true
        await t.open(A2)                                   // 둘째 창은 1 을 옛 syncedAt 으로 읽는다
        t.cloud.state.offline = false
        await t.on(A, () => { t.cloud.state.gate = null; release() })
        await t.edit(A2, '2', { farmName: '둘째 창' })
        const s1 = JSON.parse(A.storage.getItem(`testSampleLogs_${YEAR}`)).find(l => l.id === '1')
        expect(SyncUtils.isPendingUpload(s1)).toBe(false)
    })

    it('Ⓓ 다른 연도의 업로드 성공이 이 연도의 실패 재시도를 지우지 않는다', async () => {
        const A = t.makePC()
        await t.open(A)
        t.cloud.state.writesFail = true
        await t.edit(A, '1', { farmName: '2026 실패' })
        t.cloud.state.writesFail = false
        await t.on(A, async m => { m.selectedYear = '2025'; await m.loadYearData('2025') })
        await t.on(A, m => { m.sampleLogs.push(rec('x', { updatedAt: new Date().toISOString() })); return m.saveLogs() })
        await t.on(A, async m => { m.selectedYear = YEAR; await m.loadYearData(YEAR) })
        // 2026 으로 돌아와 다시 읽으면 올라간다 — 재시도 리스너도 남아 있어야 한다
        expect(t.cloud.docs.get('1').farmName).toBe('2026 실패')
    })

    it('Ⓓ-b 다른 기록의 성공 뒤에도 온라인 복귀 재시도 리스너가 남는다', async () => {
        const A = t.makePC()
        await t.open(A)
        t.cloud.state.writesFail = true
        await t.edit(A, '1', { farmName: '실패' })
        t.cloud.state.writesFail = false
        await t.on(A, async m => { m.selectedYear = '2025'; await m.loadYearData('2025') })
        await t.on(A, m => { m.sampleLogs.push(rec('x', { updatedAt: new Date().toISOString() })); return m.saveLogs() })
        expect(A.m._retryCloudSyncHandler).toBeTruthy()
    })

    it('Ⓔ 같은 밀리초 안의 서버 시각 차이(나노초)도 나중 쪽이 이긴다', () => {
        const r = SyncUtils.mergeCloudData(
            [{ id: '1', farmName: '옛', updatedAt: new Date(100100).toISOString(), syncedAt: { seconds: 99, nanoseconds: 0 } }],
            [{ id: '1', farmName: '새', updatedAt: { seconds: 100, nanoseconds: 100900000 }, syncedAt: { seconds: 100, nanoseconds: 100900000 } }])
        expect(r.data[0].farmName).toBe('새')
        expect(r.toUpload).toEqual([])
    })
})

describe('3라운드', () => {
    const t = useTwoPcCloud()

    it('㉮ 가져온 기록(옛 syncedAt 이 붙어 있고 클라우드에 없다)이 업로드 실패 뒤 재시도에서 지워지지 않고 올라간다', async () => {
        const A = t.makePC()
        await t.open(A)
        t.cloud.state.writesFail = true
        const old = { seconds: 1700000000, nanoseconds: 0 }
        await t.on(A, m => { m.sampleLogs.push(rec('7', { updatedAt: old, syncedAt: old })); return m.saveLogs() })
        t.cloud.state.writesFail = false
        await t.on(A, () => { window.dispatchEvent(new Event('online')) })
        await t.on(A, () => {})
        expect(t.localIds(A)).toContain('7')
        expect(t.cloud.docs.has('7')).toBe(true)
    })

    it('㉯ 서버 시각이 아직 없는 캐시 사본(SDK 의 대기 중 쓰기)으로 이 PC 수정의 시각을 지우지 않는다 — 그 쓰기가 끝내 안 올라가도 수정이 남는다', async () => {
        const A = t.makePC()
        await t.open(A)
        t.cloud.state.writesFail = true
        await t.edit(A, '1', { farmName: 'A 수정' })
        const mine = JSON.parse(A.storage.getItem(`testSampleLogs_${YEAR}`)).find(l => l.id === '1')
        t.cloud.state.cacheOnly = (docs) => docs.map(d => d.id === '1' ? { ...mine, updatedAt: null, syncedAt: null } : d)
        await t.reload(A)
        t.cloud.state.cacheOnly = null
        t.cloud.state.writesFail = false
        await t.reload(A)
        expect(t.field(A, '1', 'farmName')).toBe('A 수정')
        expect(t.cloud.docs.get('1').farmName).toBe('A 수정')
    })

    it('㉰ 온라인 복귀 읽기가 SDK 캐시였으면 재시도를 다시 건다', async () => {
        const A = t.makePC()
        await t.open(A)
        t.cloud.state.writesFail = true
        await t.edit(A, '1', { farmName: 'A 수정' })
        t.cloud.state.writesFail = false
        const stale = JSON.parse(JSON.stringify([...t.cloud.docs.values()]))
        t.cloud.state.cacheOnly = () => stale
        await t.on(A, () => { window.dispatchEvent(new Event('online')) })
        await t.on(A, () => {})
        t.cloud.state.cacheOnly = null
        await t.on(A, () => { window.dispatchEvent(new Event('online')) })
        await t.on(A, () => {})
        expect(t.cloud.docs.get('1').farmName).toBe('A 수정')
    })

    it('㉰-b 온라인 복귀 읽기가 실패했으면 재시도를 다시 건다', async () => {
        const A = t.makePC()
        await t.open(A)
        t.cloud.state.writesFail = true
        await t.edit(A, '1', { farmName: 'A 수정' })
        t.cloud.state.writesFail = false
        t.cloud.state.offline = true
        await t.on(A, () => { window.dispatchEvent(new Event('online')) })
        await t.on(A, () => {})
        t.cloud.state.offline = false
        await t.on(A, () => { window.dispatchEvent(new Event('online')) })
        await t.on(A, () => {})
        expect(t.cloud.docs.get('1').farmName).toBe('A 수정')
    })

    it('㉱ updatedAt 없는 새 접수(엑셀 가져오기)의 업로드 표시도 다른 창의 저장이 지우지 않는다', async () => {
        const A = t.makePC(), B = t.makePC()
        const A2 = t.sameWindow(A)
        await t.open(A)
        let release
        t.cloud.state.gate = new Promise(r => { release = r })
        globalThis.localStorage = A.storage
        A.m.sampleLogs.push(rec('3'))
        A.m.saveLogs()
        t.cloud.state.offline = true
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
})

describe('4라운드', () => {
    const t = useTwoPcCloud()

    it('㉲ 같은 밀리초의 세 번째 수정이 아직 응답 없는 첫 판의 시각을 다시 쓰지 않는다', async () => {
        const A = t.makePC()
        await t.open(A)
        const real = t.cloud.db.batchSave
        let release, calls = 0
        const gate = new Promise(r => { release = r })
        t.cloud.db.batchSave = async (...a) => (++calls === 1 ? (await gate, real(...a)) : false)
        globalThis.localStorage = A.storage
        for (const v of ['첫째', '둘째', '셋째']) {
            A.m.sampleLogs.find(l => l.id === '1').testResult = v
            A.m.saveLogs()
        }
        await t.on(A, () => { vi.setSystemTime(Date.now() + 100); release() })
        t.cloud.db.batchSave = real
        const local = A.m.sampleLogs.find(l => l.id === '1')
        expect(local.testResult).toBe('셋째')
        expect(SyncUtils.isPendingUpload(local)).toBe(true)
    })

    it('㉲-b 호출자가 같은 밀리초의 updatedAt 을 직접 넣어도 첫 판의 성공 표시가 셋째 판에 붙지 않는다', async () => {
        const A = t.makePC()
        await t.open(A)
        const real = t.cloud.db.batchSave
        let release, calls = 0
        const gate = new Promise(r => { release = r })
        t.cloud.db.batchSave = async (...a) => (++calls === 1 ? (await gate, real(...a)) : false)
        globalThis.localStorage = A.storage
        for (const v of ['첫째', '둘째', '셋째']) {
            Object.assign(A.m.sampleLogs.find(l => l.id === '1'), { testResult: v, updatedAt: new Date().toISOString() })
            A.m.saveLogs()
        }
        await t.on(A, () => { release() })
        t.cloud.db.batchSave = real
        expect(SyncUtils.isPendingUpload(A.m.sampleLogs.find(l => l.id === '1'))).toBe(true)
        const stored = JSON.parse(A.storage.getItem(`testSampleLogs_${YEAR}`)).find(l => l.id === '1')
        expect(stored.testResult).toBe('셋째')
        expect(SyncUtils.isPendingUpload(stored)).toBe(true)
    })

    it('㉵ 응답이 늦게 와도(시계는 같다) 그 사이 다른 PC 의 나중 수정을 덮지 않는다', async () => {
        const A = t.makePC(), B = t.makePC()
        await t.open(A); await t.open(B)
        const real = t.cloud.db.batchSave
        let release
        const gate = new Promise(r => { release = r })
        t.cloud.db.batchSave = async (...a) => { const ok = await real(...a); await gate; return ok } // 커밋은 바로, 응답만 늦다
        globalThis.localStorage = A.storage
        for (const v of ['A1', 'A2']) {
            vi.setSystemTime(Date.now() + 100)
            Object.assign(A.m.sampleLogs.find(l => l.id === '1'), { farmName: v, updatedAt: new Date().toISOString() })
            A.m.saveLogs()
        }
        t.cloud.db.batchSave = real
        vi.setSystemTime(Date.now() + 100)
        await t.on(B, m => {
            Object.assign(m.sampleLogs.find(x => x.id === '1'), { farmName: 'B 나중', updatedAt: new Date().toISOString() })
            return m.saveLogs()
        })
        await t.on(A, () => { vi.setSystemTime(Date.now() + 200); release() })
        await t.reload(A)
        expect(t.cloud.docs.get('1').farmName).toBe('B 나중')
        expect(t.field(A, '1', 'farmName')).toBe('B 나중')
    })

    it('㉳ 업로드 표시를 쓰려는 사이 다른 창이 저장해도 표시가 대장에 남는다 — 다른 PC 가 지운 새 접수를 다시 열 때 되살리지 않는다', async () => {
        const A = t.makePC(), B = t.makePC()
        await t.open(A)
        const key = `testSampleLogs_${YEAR}`
        const real = A.storage.getItem
        let armed = false
        A.storage.getItem = (k) => {
            const v = real(k)
            if (k === key && armed) { armed = false; A.storage.setItem(key, JSON.stringify([...JSON.parse(v), rec('9')])) }
            return v
        }
        await t.on(A, m => { m.sampleLogs.push(rec('3', { updatedAt: new Date().toISOString() })); m.saveLogs(); armed = true })
        A.storage.getItem = real
        const stored = JSON.parse(A.storage.getItem(key))
        expect(stored.map(l => l.id)).toContain('9')
        expect(stored.find(l => l.id === '3').syncedAt).toBeTruthy()
        await t.open(B)
        await t.on(B, m => m.deleteSample('3'))
        t.tick()
        await t.open(A)                                    // 창을 닫고 다시 연다
        expect(t.cloud.docs.has('3')).toBe(false)
    })

    it('㉴ 서버 시각으로 다시 받은 업로드 완료 사본의 표시를, 옛 사본을 든 다른 창의 저장이 지우지 않는다', async () => {
        const A = t.makePC(), B = t.makePC()
        const A2 = t.sameWindow(A)
        await t.open(A)
        let release
        t.cloud.state.gate = new Promise(r => { release = r })
        globalThis.localStorage = A.storage
        A.m.sampleLogs.push(rec('3', { isComplete: false, updatedAt: new Date().toISOString() }))
        A.m.saveLogs()
        t.cloud.state.offline = true
        await t.open(A2)                                   // 둘째 창은 3 을 표시 없이 읽는다
        t.cloud.state.offline = false
        await t.on(A, () => { vi.setSystemTime(Date.now() + 100); t.cloud.state.gate = null; release() })
        await t.reload(A)                                  // 서버 시각 사본을 받는다
        await t.edit(A2, '1', { farmName: '둘째 창' })
        const s3 = JSON.parse(A.storage.getItem(`testSampleLogs_${YEAR}`)).find(l => l.id === '3')
        expect(s3.syncedAt).toBeTruthy()
        await t.open(B)
        await t.on(B, m => m.deleteSample('3'))
        await t.reload(A2)
        expect(t.cloud.docs.has('3')).toBe(false)
    })

    it('㉶ 같은 내용이라도 이 창의 나중 수정에 다른 창의 옛 업로드 표시를 붙이지 않는다 — 그 사이 다른 PC 의 수정에 지지 않고 올라간다', async () => {
        const A = t.makePC(), B = t.makePC()
        const A2 = t.sameWindow(A)
        await t.open(A); await t.open(A2); await t.open(B)
        await t.edit(A, '1', { farmName: 'X' })            // T1 올라감
        await t.edit(B, '1', { farmName: 'Y' })            // T2 다른 PC
        t.cloud.state.writesFail = true
        await t.edit(A2, '1', { farmName: 'X' })           // T3 둘째 창 — 업로드 실패
        t.cloud.state.writesFail = false
        expect(SyncUtils.isPendingUpload(A2.m.sampleLogs.find(l => l.id === '1'))).toBe(true)
        await t.reload(A2)
        expect(t.cloud.docs.get('1').farmName).toBe('X')
    })

    it('㉷ 읽을 때 정규화(isComplete 보충)한 뒤 저장돼도 업로드 표시가 붙는다 — 다른 PC 가 지운 새 접수를 다시 열 때 되살리지 않는다', async () => {
        const A = t.makePC(), B = t.makePC()
        A.storage.setItem(`testSampleLogs_${YEAR}`, JSON.stringify([rec('3', { updatedAt: new Date().toISOString() })]))
        let release
        t.cloud.state.gate = new Promise(r => { release = r })
        await t.open(A)                                    // 3 업로드 — 응답 대기
        await t.edit(A, '1', { farmName: '다른 접수' })     // 정규화된 3 도 대장에 쓰인다
        await t.on(A, () => { t.cloud.state.gate = null; release() })
        expect(t.cloud.docs.has('3')).toBe(true)
        expect(JSON.parse(A.storage.getItem(`testSampleLogs_${YEAR}`)).find(l => l.id === '3').syncedAt).toBeTruthy()
        await t.open(B)
        await t.on(B, m => m.deleteSample('3'))
        t.tick()
        await t.open(A)
        expect(t.cloud.docs.has('3')).toBe(false)
    })
})

describe('6라운드', () => {
    const t = useTwoPcCloud()
    const stored = (pc) => JSON.parse(pc.storage.getItem(`testSampleLogs_${YEAR}`))

    it('㉸ 클라우드를 읽는 사이 저장·업로드한 새 접수를, 그 전에 찍힌 읽기 응답이 「다른 PC 가 지웠다」로 지우지 않는다', async () => {
        const A = t.makePC()
        await t.open(A)
        const real = t.cloud.db.getAllWithMeta
        let release
        const gate = new Promise(r => { release = r })
        t.cloud.db.getAllWithMeta = async (...a) => { const snap = await real(...a); await gate; return snap } // 서버는 바로 읽고 응답만 늦다
        t.tick()
        await t.on(A, async m => {
            const loading = m.loadYearData(YEAR)             // 온라인 복귀 재시도 같은 배경 읽기
            await Promise.resolve()
            m.sampleLogs.push(rec('3', { updatedAt: new Date().toISOString() }))
            m.saveLogs()                                     // 읽는 사이 새 접수 — 업로드 성공·표시까지 끝난다
            await new Promise(r => setTimeout(r, 0))
            release()
            await loading
        })
        t.cloud.db.getAllWithMeta = real
        expect(t.cloud.docs.has('3')).toBe(true)
        expect(t.localIds(A)).toContain('3')
        expect(stored(A).map(l => l.id)).toContain('3')
    })

    it('㉸-b 30초 캐시로 다시 읽을 때, 캐시 뒤에 다른 창이 올린 새 접수를 지우지 않는다', async () => {
        const A = t.makePC()
        const A2 = t.sameWindow(A)
        await t.open(A); await t.open(A2)
        await t.on(A2, m => { m.sampleLogs.push(rec('3', { updatedAt: new Date().toISOString() })); return m.saveLogs() })
        expect(stored(A).find(l => l.id === '3').syncedAt).toBeTruthy()
        await t.on(A, m => m.loadYearData(YEAR))             // 연도를 갔다 온 것 — 30초 안이라 캐시로 병합한다
        expect(stored(A).map(l => l.id)).toContain('3')
    })

    it('㉹ 다른 창의 옛 사본이, 내용이 같아진 이 PC 의 미업로드 수정(되돌린 값)의 「올릴 것」 표시를 지우지 않는다', async () => {
        const A = t.makePC()
        const A2 = t.sameWindow(A)
        await t.open(A); await t.open(A2)
        await t.edit(A, '1', { farmName: 'X' })             // 올라감
        t.cloud.state.writesFail = true
        await t.edit(A, '1', { farmName: '농가1' })          // 처음 값으로 되돌림 — 업로드 실패
        t.cloud.state.writesFail = false
        await t.edit(A2, '2', { farmName: '둘째 창' })       // 옛 사본(농가1, 올린 표시)을 든 창이 다른 접수를 저장
        expect(SyncUtils.isPendingUpload(stored(A).find(l => l.id === '1'))).toBe(true)
        await t.reload(A)
        expect(t.cloud.docs.get('1').farmName).toBe('농가1')
        expect(t.field(A, '1', 'farmName')).toBe('농가1')
    })
})

describe('PR #88 리뷰', () => {
    const t = useTwoPcCloud()

    it('① 캐시 읽기의 같은 내용 사본으로 미업로드 수정의 시각·올릴 것 표시를 지우지 않는다 — 다음 서버 읽기에서 B 의 앞선 수정에 지지 않는다', async () => {
        const A = t.makePC(), B = t.makePC()
        t.cloud.put(rec('1', { isComplete: false }))                           // 앱으로 만든 접수처럼 isComplete 가 있다
        await t.open(A); await t.open(B)
        const stale = JSON.parse(JSON.stringify([...t.cloud.docs.values()]))   // A 가 읽은 X(t0)
        await t.edit(B, '1', { farmName: 'Y' })                                 // t1
        t.cloud.state.writesFail = true
        await t.edit(A, '1', { farmName: 'Z' })
        await t.edit(A, '1', { farmName: '농가1' })                             // t2 — X 로 되돌림, 업로드 실패
        t.cloud.state.writesFail = false
        t.cloud.state.cacheOnly = () => stale
        await t.reload(A)
        expect(SyncUtils.isPendingUpload(A.m.sampleLogs.find(l => l.id === '1'))).toBe(true)
        t.cloud.state.cacheOnly = null
        await t.reload(A)
        expect(t.field(A, '1', 'farmName')).toBe('농가1')
        expect(t.cloud.docs.get('1').farmName).toBe('농가1')
    })

    it('② 빈 클라우드에서 표시 없는 옛 기록(v1.21.1 이 올린 것)을 읽기만으로 올리지 않는다 — 다른 PC 가 지운 접수가 되살아나지 않는다', async () => {
        const A = t.makePC()
        A.storage.setItem(`testSampleLogs_${YEAR}`, JSON.stringify([rec('5', { updatedAt: new Date(Date.now() - 86400000).toISOString() })]))
        t.cloud.docs.clear()                                                    // B 가 그해 마지막 접수까지 지웠다
        await t.open(A)
        expect(t.cloud.state.uploads).toEqual([])
        expect(t.cloud.docs.size).toBe(0)
        expect(t.localIds(A)).toEqual(['5'])                                    // main 처럼 지우지도 않는다
    })
})

