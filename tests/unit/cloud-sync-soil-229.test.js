// SAMPL-1-229 감사 11 — 토양: 오프라인에서 고친 기록이 다시 연결된 뒤에도 올라가지 않았다
import { describe, it, expect, beforeAll } from 'vitest'
import { useTwoPcCloud, rec } from './helpers/two-pc-cloud.js'

let Soil
beforeAll(async () => {
    window.SampleUtils = { safeParseJSON: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } } }
    globalThis.SampleUtils = window.SampleUtils
    await import('../../src/shared/sync-utils.js')
    await import('../../src/shared/BaseSampleManager.js')
    for (const p of ['shared/farmer-id.js', 'shared/farmer-registry.js', 'shared/farmer-link.js', 'shared/farmer-form-link.js',
        'soil/soil-log-record.js', 'soil/sublot-identity.js', 'soil/sample-bundle.js', 'soil/soil-result-rekey.js']) {
        await import(`../../src/${p}`)
    }
    const init = window.BaseSampleManager.prototype.init
    window.BaseSampleManager.prototype.init = function () { Soil = this.constructor; return new Promise(() => {}) }
    await import('../../src/soil/soil-script.js')
    document.dispatchEvent(new Event('DOMContentLoaded'))
    window.BaseSampleManager.prototype.init = init
    expect(Soil?.name).toBe('SoilSampleManager')
})

describe('토양 — 오프라인 수정·다른 PC 삭제', () => {
    const t = useTwoPcCloud()
    /** 토양 화면의 수정처럼 고친 기록만 저장·개별 업로드한다(persistRecords) */
    const soilEdit = (pc, id, fields) => t.on(pc, m => {
        t.tick()
        const l = m.sampleLogs.find(x => x.id === id)
        Object.assign(l, fields, { updatedAt: new Date().toISOString() })
        return m.persistRecords([l])
    })

    it('오프라인에서 고친 1번이 다시 열 때 올라가 B 에 보인다', async () => {
        const A = t.makePC(), B = t.makePC()
        await t.open(A, Soil); await t.open(B, Soil)
        t.cloud.state.offline = true
        await soilEdit(A, '1', { farmName: '오프라인 수정' })
        t.cloud.state.offline = false
        await t.reload(A)
        expect(t.cloud.docs.get('1').farmName).toBe('오프라인 수정')
        await t.reload(B)
        expect(t.field(B, '1', 'farmName')).toBe('오프라인 수정')
    })

    it('온라인 복귀 재시도가 그해 전체를 올리지 않는다 — B 가 지운 2번이 되살아나지 않는다', async () => {
        const A = t.makePC(), B = t.makePC()
        await t.open(A, Soil); await t.open(B, Soil)
        t.cloud.state.offline = true
        await soilEdit(A, '1', { farmName: '오프라인 수정' })
        t.cloud.state.offline = false
        await t.on(B, m => m.firebaseDeleteRecords(['2']))
        await t.on(A, () => { window.dispatchEvent(new Event('online')) })
        await t.on(A, () => {})
        expect(t.cloud.docs.has('2')).toBe(false)
        expect(t.cloud.docs.get('1').farmName).toBe('오프라인 수정')
    })

    it('올린 기록에 syncedAt 을 남겨, B 가 지운 뒤 A 가 다시 열어도 되살리지 않는다', async () => {
        const A = t.makePC(), B = t.makePC()
        await t.open(A, Soil)
        await soilEdit(A, '1', { farmName: 'A 수정' })
        await t.open(B, Soil)
        await t.on(B, m => m.firebaseDeleteRecords(['1']))
        await t.reload(A)
        expect(t.cloud.docs.has('1')).toBe(false)
        expect(t.localIds(A)).toEqual(['2'])
    })

    it('새로 올린 기록도 업로드 표시가 대장에 남아, B 가 지운 뒤 A 가 다시 열어도 되살리지 않는다', async () => {
        const A = t.makePC(), B = t.makePC()
        await t.open(A, Soil)
        await t.on(A, m => {
            const l = rec('3', { updatedAt: new Date().toISOString() })
            m.sampleLogs.push(l)
            return m.persistRecords([l])
        })
        expect(t.cloud.docs.has('3')).toBe(true)
        await t.open(B, Soil)
        await t.on(B, m => m.firebaseDeleteRecords(['3']))
        t.tick()
        await t.open(A, Soil)
        expect(t.cloud.docs.has('3')).toBe(false)
    })
})

describe('토양 — 가져오기(감사 10)', () => {
    const t = useTwoPcCloud()

    it('가져오기 뒤 일괄 업로드가 그해 전체를 올리지 않는다 — B 의 수정·삭제가 남는다', async () => {
        const A = t.makePC(), B = t.makePC()
        await t.open(A, Soil); await t.open(B, Soil)
        await t.on(B, m => {
            t.tick()
            const l = m.sampleLogs.find(x => x.id === '1')
            Object.assign(l, { farmName: 'B가 고침', updatedAt: new Date().toISOString() })
            return m.persistRecords([l], [])
        })
        await t.on(B, m => m.firebaseDeleteRecords(['2']))
        await t.on(A, m => { // 엑셀 가져오기 onImportComplete 와 같은 순서
            m.sampleLogs.push(rec('3', { updatedAt: new Date().toISOString() }))
            if (m.saveLogs()) m.firebaseBatchSync()
        })
        expect(t.cloud.state.uploads.at(-1)).toEqual(['3'])
        expect(t.cloud.docs.get('1').farmName).toBe('B가 고침')
        expect(t.cloud.docs.has('2')).toBe(false)
    })
})

describe('토양 — 주소 검증 결과(PR #88 리뷰 ③)', () => {
    const t = useTwoPcCloud()

    it('주소 검증 결과의 업로드가 실패하면 온라인 복귀 재시도가 올린다', async () => {
        const A = t.makePC()
        t.cloud.put(rec('1', { lotAddress: '경상북도 봉화군 봉화읍 1' }))
        await t.open(A, Soil)
        A.m.validateParcelAddress = async () => false
        t.cloud.state.writesFail = true
        await t.on(A, m => m.validateAndMarkLogs([m.sampleLogs.find(l => l.id === '1')]))
        expect(t.field(A, '1', 'addressVerified')).toBe(false)
        t.cloud.state.writesFail = false
        await t.on(A, () => { window.dispatchEvent(new Event('online')) })
        await t.on(A, () => {})
        expect(t.cloud.docs.get('1').addressVerified).toBe(false)
    })
})

