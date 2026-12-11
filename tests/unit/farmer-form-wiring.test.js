import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'

// 5개 타입의 실제 submitForm/updateSample이 농가 ID를 붙여 저장하는지 (SAMPL-1-190).
// 결정: docs-internal/ai-pm/SAMPL-1-190/SAMPL-1-190-plan.md
// 스크립트는 DOMContentLoaded에서 init()으로 DOM을 잡는다 — init을 멈춰 두고 인스턴스만 쓴다.

const NEW_AT = Date.UTC(2027, 0, 5, 1, 0, 0)        // KST 2027-01-05 10:00
const OLD_AT = Date.UTC(2026, 11, 31, 14, 59, 59)  // KST 2026-12-31 23:59:59
const FID = /^FM-[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/

const managers = {}

beforeAll(async () => {
    window.SampleUtils = { safeParseJSON: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } } }
    globalThis.SampleUtils = window.SampleUtils
    await import('../../src/shared/farmer-id.js')
    await import('../../src/shared/farmer-registry.js')
    await import('../../src/shared/farmer-link.js')
    await import('../../src/shared/farmer-form-link.js')
    await import('../../src/shared/BaseSampleManager.js')
    await import('../../src/soil/soil-log-record.js')
    await import('../../src/soil/sublot-identity.js')
    window.BaseSampleManager.prototype.init = function () {
        managers[this.moduleKey] = this
        return new Promise(() => {})
    }
    for (const p of ['soil/soil-script.js', 'water/water-script.js', 'compost/compost-script.js',
        'heavy-metal/heavy-metal-script.js', 'pesticide/pesticide-script.js']) {
        await import(`../../src/${p}`)
    }
    document.dispatchEvent(new Event('DOMContentLoaded'))
    expect(Object.keys(managers).sort()).toEqual(['compost', 'heavyMetal', 'pesticide', 'soil', 'water'])
})

let warnSpy
beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NEW_AT)
    warnSpy = vi.spyOn(window.logger, 'warn')
    window.showToast = vi.fn()
    for (const m of Object.values(managers)) prepare(m)
})
afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
})

/** 화면 의존 메서드만 막는다. 저장(saveLogs·persistRecords)은 localStorage 저장만 흉내 낸다 */
function prepare(m) {
    m.sampleLogs = []
    m.selectedYear = '2027'
    m.editingId = null
    m.editingGroupIds = []
    m._submitting = false
    for (const fn of ['showToast', 'filterAndRenderLogs', 'resetForm', 'switchView', 'showRegistrationResult',
        'showMultipleRegistrationResult', 'cancelEditMode', 'addParcel', 'runVerificationForModal',
        'resetRequestItems', 'validateAndMarkLogs']) {
        m[fn] = vi.fn(() => Promise.resolve())
    }
    m.cancelEditMode = vi.fn(() => { m.editingId = null; m.editingGroupIds = [] })
    m.saveLogs = vi.fn()
    m.persistRecords = vi.fn()
    m.generateNextReceptionNumber = () => '900'
    m.receptionNumberInput = { value: '' }
    m.navSubmitBtn = null
    m.dateInput = {}
    m.addressPostcode = {}; m.addressRoad = {}; m.addressDetail = {}; m.addressHidden = {}
    m.fetchCloudReceptionRecords = async () => ({ records: null, unavailable: false })
}

const COMMON = { date: '2027-01-05', address: '봉화군 봉화읍', addressPostcode: '', addressRoad: '', addressDetail: '',
    purpose: '일반', receptionMethod: '방문', note: '' }

/** form에 name·id 같은 input을 만든다 */
function setForm(m, fields, extraHtml = '') {
    const inputs = Object.entries(fields)
        .map(([k, v]) => `<input name="${k}" id="${k}" value="${String(v ?? '').replace(/"/g, '&quot;')}">`).join('')
    document.body.innerHTML = `<form id="f">${inputs}${extraHtml}</form>`
    m.form = document.getElementById('f')
}

/** 타입별 입력·제출. rows = 그룹 행 수(필지·채취장소·의뢰 항목) */
const T = {
    soil: {
        async submit(m, p) {
            setForm(m, { ...COMMON, name: p.name, phoneNumber: p.phone, receptionNumber: p.no || '100',
                subCategory: '논', landClass1: '논' })
            m.parcels = Array.from({ length: p.rows || 1 }, (_, i) => ({ id: `p${i}`, lotAddress: `봉화읍 ${i + 1}`,
                isMountain: false, subLots: [], crops: [{ name: '벼', area: '100' }], category: '', purpose: '', note: '' }))
            await m.submitForm()
        }
    },
    water: {
        async submit(m, p) {
            setForm(m, { ...COMMON, name: p.name, phoneNumber: p.phone, applicantType: p.type ?? '개인',
                receptionNumber: p.no || '', sampleName: '지하수', testItems: '' })
            const rows = Array.from({ length: p.rows || 1 }, (_, i) => `장소${i + 1}`)
            m.getAllSamplingLocations = () => rows
            m.getAllSamplingLocationRows = () => rows
            m.getAllSamplingCrops = () => rows.map(() => '')
            m.getAllSampleNames = () => rows.map(() => '지하수')
            m.getAllSamplingNotes = () => rows.map(() => '')
            m.submitForm()
        }
    },
    compost: {
        async submit(m, p) {
            setForm(m, { ...COMMON, name: p.name, phoneNumber: p.phone, applicantType: p.type ?? '개인',
                receptionNumber: p.no || '1', farmName: '', farmAddressFull: '', farmArea: '', farmAreaUnit: 'm2',
                sampleType: '가축분퇴비', animalType: '소', productionDate: '', sampleCount: '1', rawMaterials: '' })
            m.submitForm()
        }
    },
    heavyMetal: {
        async submit(m, p) {
            const { purpose, ...common } = COMMON
            setForm(m, { ...common, name: p.name, phoneNumber: p.phone, applicantType: p.type ?? '개인',
                receptionNumber: p.no || '1', samplingLocation: '밭', cropName: '사과', samplingDate: '2027-01-04',
                treeAge: '', sampleCount: '1' },
            '<input type="checkbox" name="analysisItems" value="Cd" checked><input type="radio" name="purpose" value="일반" checked>')
            m.submitForm()
        }
    },
    pesticide: {
        async submit(m, p) {
            setForm(m, { ...COMMON, name: p.name, phoneNumber: p.phone, applicantType: p.type ?? '개인',
                receptionNumber: p.no || '1', subCategory: '-', producerName: p.producer ?? '' })
            m.getRequestItems = () => Array.from({ length: p.rows || 1 }, (_, i) =>
                ({ index: i, producerAddress: '봉화군', cropName: `사과${i}` }))
            m.submitForm()
        }
    }
}
const TYPES = Object.keys(T)
const GROUP_TYPES = ['soil', 'water', 'pesticide']

async function register(key, p) {
    const m = managers[key]
    const before = new Set(m.sampleLogs.map((l) => l.id))
    await T[key].submit(m, { name: '김철수', phone: '010-1234-5678', ...p })
    return m.sampleLogs.filter((l) => !before.has(l.id))
}

/** 저장된 레코드 묶음을 편집 상태로 열고 다시 제출 */
async function edit(key, group, p) {
    const m = managers[key]
    // 토양 그룹은 editingGroupIds만, 수질·잔류농약 그룹은 editingId + editingGroupIds
    m.editingId = key === 'soil' && group.length > 1 ? null : group[0].id
    m.editingGroupIds = group.length > 1 ? group.map((l) => String(l.id)) : []
    await T[key].submit(m, { name: group[0].name, phone: group[0].phoneNumber, producer: group[0].producerName,
        rows: group.length, no: key === 'soil' ? group[0].receptionNumber : undefined, ...p })
    const ids = new Set(group.map((l) => l.id))
    return m.sampleLogs.filter((l) => ids.has(l.id) || l.groupId === group[0].groupId && l.groupId)
}

const master = () => JSON.parse(localStorage.getItem('farmers') || '[]')
const farmerFields = (r) => Object.keys(r).filter((k) => k.startsWith('farmer'))

describe.each(TYPES)('%s', (key) => {
    it('신규 → 유효 ID, 마스터에 1건(createdBy는 기기 ID·타입)', async () => {
        const [r] = await register(key)
        expect(r.farmerId).toMatch(FID)
        expect(r.farmerBasis).toBe('applicant')
        expect(master()).toHaveLength(1)
        expect(master()[0].createdBy).toMatchObject({ sampleType: managers[key].sampleType, year: 2027, logId: r.id })
        expect(master()[0].createdBy.device).toMatch(/^DV-[0-9a-f]{32}$/)
    })

    it('같은 신청인 재접수 → 같은 ID, 마스터는 그대로 1건', async () => {
        const [a] = await register(key)
        const [b] = await register(key, { no: '200' })
        expect(b.farmerId).toBe(a.farmerId)
        expect(master()).toHaveLength(1)
    })

    it('2026(KST 경계 전) 신규 → farmer 필드 없음, 마스터를 읽지도 쓰지도 않는다', async () => {
        vi.setSystemTime(OLD_AT)
        const get = vi.spyOn(localStorage, 'getItem')
        const set = vi.spyOn(localStorage, 'setItem')
        const [r] = await register(key)
        expect(farmerFields(r)).toEqual([])
        expect(get.mock.calls.filter(([k]) => k === 'farmers')).toEqual([])
        expect(set.mock.calls.filter(([k]) => k === 'farmers')).toEqual([])
    })

    it('2026 레코드를 2027에 수정(키 변경 포함)해도 farmer 필드가 생기지 않는다', async () => {
        vi.setSystemTime(OLD_AT)
        const old = await register(key)
        vi.setSystemTime(NEW_AT)
        let saved = await edit(key, old, {})
        for (const r of saved) expect(farmerFields(r)).toEqual([])
        saved = await edit(key, saved, { phone: '010-9999-0000' })
        for (const r of saved) expect(farmerFields(r)).toEqual([])
        expect(master()).toEqual([])
    })

    it('수정 키 불변 → linkGroup을 부르지 않고 ID·확인 표시 그대로', async () => {
        // 미연결(마스터 손상 때 저장된 모양) — 중금속은 폼이 빈 전화를 막아 손으로 만든다
        const [u] = await register(key, { no: '250' })
        const unlinked = { ...u, farmerUnlinked: { reason: 'master-corrupt' } }
        delete unlinked.farmerId; delete unlinked.farmerBasis
        managers[key].sampleLogs = managers[key].sampleLogs.map((l) => (l.id === u.id ? unlinked : l))
        const old = [unlinked]
        const [linked] = await register(key, { no: '300' })
        const review = { reasons: ['applicant-type-unknown'], candidateIds: [] }
        managers[key].sampleLogs.forEach((l) => { if (l.id === linked.id) l.farmerReview = review })
        const spy = vi.spyOn(window.FarmerLink, 'linkGroup')
        const [saved] = await edit(key, managers[key].sampleLogs.filter((l) => l.id === linked.id), {})
        expect(spy).not.toHaveBeenCalled()
        expect(saved.farmerId).toBe(linked.farmerId)
        expect(saved.farmerReview).toEqual(review)
        // 미연결 레코드도 키가 그대로면 그대로(T5 몫)
        const [still] = await edit(key, old, {})
        expect(still.farmerUnlinked).toEqual({ reason: 'master-corrupt' })
        expect(still.farmerId).toBeUndefined()
        expect(spy).not.toHaveBeenCalled()
    })

    it('수정 키 변경 → 기존 ID 유지(keep), 판정 차이는 확인 표시로', async () => {
        const [a] = await register(key)
        const [saved] = await edit(key, [a], { phone: '010-5555-6666' })
        expect(saved.farmerId).toBe(a.farmerId)
        expect(saved.farmerReview.reasons).toContain('existing-id-differs')
        expect(master()).toHaveLength(1)
    })

    it('마스터 손상 → 저장은 되고 미연결 + 경고 토스트 1회(이름·전화 없음)', async () => {
        localStorage.setItem('farmers', JSON.stringify([{ id: 'broken' }]))
        const rows = await register(key)
        expect(rows.length).toBeGreaterThan(0)
        for (const r of rows) {
            expect(r.farmerId).toBeUndefined()
            expect(r.farmerUnlinked).toEqual({ reason: 'master-corrupt' })
        }
        const m = managers[key]
        expect(m.showToast.mock.calls.filter(([msg]) => msg === window.FarmerFormLink.NOTICE)).toHaveLength(1)
        expect(JSON.stringify(warnSpy.mock.calls)).not.toMatch(/김철수|1234|5678/)
    })

    it('마스터 쓰기 실패 → 저장은 되고 미연결', async () => {
        const orig = localStorage.setItem
        vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => {
            if (k === 'farmers') throw new Error('QuotaExceededError')
            return orig(k, v)
        })
        const rows = await register(key)
        expect(rows.length).toBeGreaterThan(0)
        for (const r of rows) expect(r.farmerUnlinked).toEqual({ reason: 'storage-write-failed' })
        expect(managers[key].saveLogs.mock.calls.length + managers[key].persistRecords.mock.calls.length).toBeGreaterThan(0)
    })
})

describe.each(GROUP_TYPES)('%s 그룹', (key) => {
    it('한 번 제출한 그룹 전체가 같은 ID', async () => {
        const rows = await register(key, { rows: 3 })
        expect(rows).toHaveLength(3)
        expect(new Set(rows.map((r) => r.farmerId)).size).toBe(1)
        expect(rows[0].farmerId).toMatch(FID)
        expect(master()).toHaveLength(1)
    })

    it('그룹 수정으로 늘어난 멤버도 같은 ID — 키 불변·키 변경 모두', async () => {
        const old = await register(key, { rows: 2 })
        const id = old[0].farmerId
        let saved = await edit(key, old, { rows: 3 })
        expect(saved).toHaveLength(3)
        for (const r of saved) expect(r.farmerId).toBe(id)
        saved = await edit(key, saved, { rows: 4, phone: '010-7777-8888' })
        expect(saved).toHaveLength(4)
        for (const r of saved) {
            expect(r.farmerId).toBe(id)
            expect(r.farmerBasis).toBe('applicant')
        }
        expect(master()).toHaveLength(1)
    })
})

describe('잔류농약 생산자 기준', () => {
    it('생산자가 신청인과 다르면 producer 기준 새 농가. 같은 이름 생산자는 자동 재사용하지 않고 새 ID + 확인 필요', async () => {
        const [r] = await register('pesticide', { producer: '박생산' })
        expect(r.farmerBasis).toBe('producer')
        expect(r.farmerId).toMatch(FID)
        expect(master()[0]).toMatchObject({ basis: 'producer', phoneDigits: '' })
        const [again] = await register('pesticide', { producer: '박생산', no: '20' })
        expect(again.farmerId).toMatch(FID)
        expect(again.farmerId).not.toBe(r.farmerId)
        expect(again.farmerReview.reasons).toContain('producer-name')
        expect(again.farmerReview.candidateIds).toEqual([r.farmerId])
    })

    it('생산자가 비었으면 신청인 기준 — 토양에서 만든 같은 신청인 농가를 재사용', async () => {
        const [s] = await register('soil')
        const [p] = await register('pesticide', { producer: '' })
        expect(p.farmerBasis).toBe('applicant')
        expect(p.farmerId).toBe(s.farmerId)
    })

    it('생산자 기준 레코드를 키 그대로 고쳐 저장해도 확인 표시가 늘거나 ID가 바뀌지 않는다', async () => {
        await register('pesticide', { producer: '박생산' })
        const [r] = await register('pesticide', { producer: '박생산', no: '30' }) // 확인 필요가 붙은 레코드
        expect(r.farmerReview.reasons).toEqual(['producer-name'])
        let saved = (await edit('pesticide', [r], { name: '대리인' }))[0]
        saved = (await edit('pesticide', [saved], {}))[0]
        expect(saved.farmerId).toBe(r.farmerId)
        expect(saved.farmerReview).toEqual(r.farmerReview)
        expect(master()).toHaveLength(2)
    })
})

describe.each(TYPES)('%s — 시험 공백 보강 (SAMPL-1-191)', (key) => {
    // 토양 폼에는 개인/법인 필드가 없어 (a)는 나머지 4타입만 의미가 있다
    it.skipIf(key === 'soil')('현재 동작 고정(소유자 확인 필요): 구분(개인→법인)만 바꾼 수정은 keep 판정 + 확인 표시를 받는다', async () => {
        const [a] = await register(key)
        const [saved] = await edit(key, [a], { type: '법인' })
        expect(saved.applicantType).toBe('법인')
        expect(saved.farmerId).toBe(a.farmerId)
        expect(saved.farmerReview?.reasons).toContain('existing-id-differs')
        expect(master()).toHaveLength(1)
    })

    it('마스터 createdBy.year는 시계가 아니라 selectedYear를 따른다', async () => {
        managers[key].selectedYear = '2028' // 가짜 시계는 2027
        await register(key)
        expect(master()[0].createdBy.year).toBe(2028)
    })
})

describe('토양 그룹 수정 — oldGroupLogs 전달', () => {
    it('확인 표시가 붙은 그룹을 키 불변으로 수정하면 linkGroup 없이 표시가 그대로다', async () => {
        const old = await register('soil', { rows: 2 })
        const review = { reasons: ['applicant-type-unknown'], candidateIds: [] }
        managers.soil.sampleLogs.forEach((l) => { l.farmerReview = review })
        const spy = vi.spyOn(window.FarmerLink, 'linkGroup')
        const saved = await edit('soil', managers.soil.sampleLogs.filter((l) => old.some((o) => o.id === l.id)), {})
        expect(saved).toHaveLength(2)
        expect(spy).not.toHaveBeenCalled()
        for (const r of saved) expect(r.farmerReview).toEqual(review)
    })
})

describe('토양 그룹 수정 — 삭제 확인을 취소하면 마스터를 건드리지 않는다', () => {
    it('confirm 취소 → 원본 복원, 새 농가 없음', async () => {
        // 키 없는 미연결 그룹 — 키를 채운 수정이 연결되면 새 농가가 생기는 경우
        const old = await register('soil', { rows: 2, phone: '' })
        expect(old[0].farmerUnlinked).toEqual({ reason: 'no-key' })
        vi.spyOn(window, 'confirm').mockReturnValue(false)
        // 필지를 줄여(삭제 확인 발생) 취소한다
        await edit('soil', old, { rows: 1, phone: '010-2222-3333' })
        expect(localStorage.getItem('farmers')).toBeNull()
        expect(managers.soil.sampleLogs.map((l) => l.id).sort()).toEqual(old.map((l) => l.id).sort())
    })
})
