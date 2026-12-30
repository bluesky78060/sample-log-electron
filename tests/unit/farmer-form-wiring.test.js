import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'

/** 경고에 개인정보가 없다 — 숫자 조각은 난수 UUID에도 나오므로 전화 전체와 필드 이름으로 본다 */
function expectNoPii(calls) {
    expect(JSON.stringify(calls)).not.toMatch(/김철수|010-?1234-?5678|010-?9999-?0000/)
    for (const args of calls) {
        for (const a of args) {
            if (a && typeof a === 'object') expect(Object.keys(a).filter((k) => /name|phone|key|address/i.test(k))).toEqual([])
        }
    }
}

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
    await import('../../src/soil/sample-bundle.js')
    await import('../../src/soil/soil-result-rekey.js')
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
    window.confirm = vi.fn(() => true) // 접수일자 해 확인창(SAMPL-1-225)은 농가 연결과 무관하다 — 따로 시험한다
    // 후보 화면 기본 = Esc(직원 결정 없음). T3 시험은 바꿔 끼운다
    window.FarmerCandidatePicker = { pick: vi.fn(async () => ({ choice: 'auto', confirmed: false })) }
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
    // 중금속 onAfterSave가 자동 파일 저장(SampleUtils.performAutoSave — 시험 환경에 없음)을 부른다
    if (typeof m.autoSaveToFile === 'function') m.autoSaveToFile = vi.fn(async () => {})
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
            // 그룹 수정 폼은 카드마다 연 레코드(origLogIds)를 기억한다 — 시험도 카드 i가 그룹 i번째 레코드를 연 것으로 둔다 (SAMPL-1-201)
            const opened = m.editingGroupIds || []
            m.parcels = Array.from({ length: p.rows || 1 }, (_, i) => ({ id: `p${i}`, lotAddress: `봉화읍 ${i + 1}`,
                isMountain: false, subLots: [], crops: [{ name: '벼', area: '100' }], category: '', purpose: '', note: '',
                ...(opened[i] ? { origLogIds: [opened[i]] } : {}) }))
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
            await m.submitForm()
        }
    },
    compost: {
        async submit(m, p) {
            setForm(m, { ...COMMON, name: p.name, phoneNumber: p.phone, applicantType: p.type ?? '개인',
                receptionNumber: p.no || '1', farmName: p.farm ?? '', farmAddressFull: '', farmArea: '', farmAreaUnit: 'm2',
                sampleType: '가축분퇴비', animalType: '소', productionDate: '', sampleCount: '1', rawMaterials: '' })
            await m.submitForm()
        }
    },
    heavyMetal: {
        async submit(m, p) {
            const { purpose, ...common } = COMMON
            setForm(m, { ...common, name: p.name, phoneNumber: p.phone, applicantType: p.type ?? '개인',
                receptionNumber: p.no || '1', samplingLocation: '밭', cropName: '사과', samplingDate: '2027-01-04',
                treeAge: '', sampleCount: '1' },
            '<input type="checkbox" name="analysisItems" value="Cd" checked><input type="radio" name="purpose" value="일반" checked>')
            await m.submitForm()
        }
    },
    pesticide: {
        async submit(m, p) {
            setForm(m, { ...COMMON, name: p.name, phoneNumber: p.phone, applicantType: p.type ?? '개인',
                receptionNumber: p.no || '1', subCategory: '-', producerName: p.producer ?? '' })
            m.getRequestItems = () => Array.from({ length: p.rows || 1 }, (_, i) =>
                ({ index: i, producerAddress: '봉화군', cropName: `사과${i}` }))
            await m.submitForm()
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
        expectNoPii(warnSpy.mock.calls)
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
        // T3 전환 폼(잔류농약)은 스텁이 아니라 실제 연도 버킷에 동기 저장한다
        const m = managers[key]
        const bucket = JSON.parse(localStorage.getItem(m.getStorageKey('2027')) || '[]')
        expect(m.saveLogs.mock.calls.length + m.persistRecords.mock.calls.length + bucket.length).toBeGreaterThan(0)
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

// ── SAMPL-1-193 M1: 잔류농약 후보 선택 ─────────────────────────────
describe('잔류농약 T3 — 후보 선택·별칭·대기 중 경쟁', () => {
    const P = () => managers.pesticide
    const A = 'FM-AAAAA-AAAAA'
    const B = 'FM-BBBBB-BBBBB'
    const fm = (id, over = {}) => ({ id, basis: 'applicant', name: '김철수', phoneDigits: '01099990000', applicantType: '개인',
        address: '경북 봉화군 봉화읍 내성리 1', aliases: [], mergedInto: null, createdAt: '2027-01-02T00:00:00.000Z', ...over })
    const setMaster = (list) => localStorage.setItem('farmers', JSON.stringify(list))
    const bucketKey = () => P().getStorageKey('2027')
    const bucket = () => JSON.parse(localStorage.getItem(bucketKey()) || '[]')
    const toasts = () => P().showToast.mock.calls.map((c) => c[0])
    const farmersWrites = (spy) => spy.mock.calls.filter(([k]) => k === 'farmers').length
    /** 직원 응답을 손으로 넘기는 picker */
    function deferredPick() {
        let resolve
        const pick = vi.fn(() => new Promise((r) => { resolve = r }))
        window.FarmerCandidatePicker = { pick }
        return { pick, answer: (v) => resolve(v) }
    }
    const answerWith = (v) => { window.FarmerCandidatePicker = { pick: vi.fn(async () => v) } }
    const quotaOn = (key) => {
        const real = localStorage.setItem
        return vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => {
            if (k === key) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' })
            return real(k, v)
        })
    }
    const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }

    it('생산자 없음·생산자=신청인 → 신청인 기준, 모달 없음 / 생산자 다름·같은 이름 생산자 없음 → 모달 없이 새 ID', async () => {
        const [a] = await register('pesticide', { producer: '' })
        const [b] = await register('pesticide', { producer: '김철수', no: '10' })
        expect(a.farmerBasis).toBe('applicant')
        expect(b.farmerBasis).toBe('applicant')
        expect(b.farmerId).toBe(a.farmerId)
        const [c] = await register('pesticide', { producer: '박생산', no: '20' })
        expect(c.farmerBasis).toBe('producer')
        expect(window.FarmerCandidatePicker.pick).not.toHaveBeenCalled()
    })

    it('같은 이름 생산자 있음 → 모달. 「새 농가」 확인 → 새 ID·이번 표시 없음 / 후보 → 그 ID(별칭 없음)', async () => {
        const [first] = await register('pesticide', { producer: '박생산' })
        answerWith({ choice: 'new', confirmed: true })
        const [n] = await register('pesticide', { producer: '박생산', no: '20' })
        expect(window.FarmerCandidatePicker.pick).toHaveBeenCalledTimes(1)
        expect(n.farmerId).not.toBe(first.farmerId)
        expect(n.farmerReview).toBeUndefined()
        answerWith({ choice: first.farmerId, confirmed: true })
        const [c] = await register('pesticide', { producer: '박생산', no: '30' })
        expect(c.farmerId).toBe(first.farmerId)
        expect(c.farmerReview).toBeUndefined()
        expect(master().find((f) => f.id === first.farmerId).aliases).toEqual([])
        expect(toasts()).toContain(`선택한 농가(${first.farmerId})에 묶어 저장했습니다.`)
    })

    it('이름만 일치 → 후보 선택 → 별칭 → 다음 접수(새 번호)는 모달 없이 같은 ID', async () => {
        setMaster([fm(A)])
        answerWith({ choice: A, confirmed: true })
        const [r] = await register('pesticide', { producer: '' })
        expect(r.farmerId).toBe(A)
        expect(master()[0].aliases).toEqual([{ name: '김철수', phoneDigits: '01012345678', until: null }])
        const pick = vi.fn()
        window.FarmerCandidatePicker = { pick }
        const [again] = await register('pesticide', { producer: '', no: '40' })
        expect(pick).not.toHaveBeenCalled()
        expect(again.farmerId).toBe(A)
    })

    it('이름만 일치 → 「새 농가」 확인 → 새 ID, 표시 없음', async () => {
        setMaster([fm(A)])
        answerWith({ choice: 'new', confirmed: true })
        const [r] = await register('pesticide', { producer: '' })
        expect(r.farmerId).not.toBe(A)
        expect(r.farmerReview).toBeUndefined()
        expect(master()).toHaveLength(2)
    })

    it('Esc → 새 ID + 확인 표시 / 돌아가기 → 저장 안 됨·폼 값 유지, 다시 저장하면 처음부터', async () => {
        setMaster([fm(A)])
        const [esc] = await register('pesticide', { producer: '' })
        expect(esc.farmerReview).toEqual({ reasons: ['name-only'], candidateIds: [A] })
        localStorage.clear(); setMaster([fm(A)]); P().sampleLogs = []
        P().resetRequestItems.mockClear()
        answerWith({ cancelled: true })
        const rows = await register('pesticide', { producer: '', no: '50' })
        expect(rows).toEqual([])
        expect(localStorage.getItem(bucketKey())).toBeNull()
        expect(master()).toHaveLength(1)
        expect(P().form.querySelector('[name="name"]').value).toBe('김철수')
        expect(P().resetRequestItems).not.toHaveBeenCalled()
        answerWith({ choice: A, confirmed: true })
        await P().submitForm()
        expect(window.FarmerCandidatePicker.pick).toHaveBeenCalledTimes(1)
        expect(P().sampleLogs[0].farmerId).toBe(A)
    })

    it('후보 화면 실패 → 저장됨 + 확인 표시 + 「후보 화면을 열지 못해」', async () => {
        setMaster([fm(A)])
        window.FarmerCandidatePicker = { pick: async () => { throw new Error('ui') } }
        const [r] = await register('pesticide', { producer: '' })
        expect(r.farmerReview).toEqual({ reasons: ['name-only'], candidateIds: [A] })
        expect(toasts()).toContain(window.FarmerFormLink.NOTICES.uiFailed)
    })

    it('이중 제출 — 대기 중 다시 눌러도 picker 1회·저장 1회, 끝나면 가드 해제', async () => {
        setMaster([fm(A)])
        const d = deferredPick()
        const p1 = register('pesticide', { producer: '' })
        await flush()
        await P().submitForm()
        expect(d.pick).toHaveBeenCalledTimes(1)
        d.answer({ choice: 'new', confirmed: true })
        await p1
        expect(bucket()).toHaveLength(1)
        expect(P()._submitting).toBe(false)
    })

    it('2026 경계: 14:59:59.999Z 모달·필드 없음 / 15:00:00Z 모달', async () => {
        setMaster([fm(A)])
        vi.setSystemTime(Date.UTC(2026, 11, 31, 14, 59, 59, 999))
        const [before] = await register('pesticide', { producer: '' })
        expect(farmerFields(before)).toEqual([])
        expect(window.FarmerCandidatePicker.pick).not.toHaveBeenCalled()
        vi.setSystemTime(Date.UTC(2026, 11, 31, 15, 0, 0))
        await register('pesticide', { producer: '', no: '60' })
        expect(window.FarmerCandidatePicker.pick).toHaveBeenCalledTimes(1)
    })

    describe('N1 — 이름만 일치 후보의 구분 × 별칭 성공 × 시료 용량 초과', () => {
        it.each([
            ['same', '개인', 'exact', false],
            ['unknown', null, 'applicant-type-unknown', true], // M1b: 구분 모름도 모달
            ['different', '법인', 'applicant-type-mismatch', true]
        ])('%s: 별칭은 남고 시료는 없음·폼 보존, 재시도 판정·모달이 실제 registry와 같다', async (_, type, nextReason, modalAgain) => {
            setMaster([fm(A, { applicantType: type })])
            answerWith({ choice: A, confirmed: true })
            const q = quotaOn(bucketKey())
            await register('pesticide', { producer: '' })
            q.mockRestore()
            expect(P().sampleLogs).toEqual([])
            expect(localStorage.getItem(bucketKey())).toBeNull()
            expect(master()[0].aliases).toHaveLength(1)
            expect(P().form.querySelector('[name="phoneNumber"]').value).toBe('010-1234-5678')
            const msgs = toasts()
            expect(msgs).toHaveLength(1)
            expect(msgs[0]).toContain('고른 농가에 새 번호만 기록됐습니다')
            expect(msgs[0]).not.toMatch(/묶입니다/)
            // 다시 저장 — 실제 registry 판정
            const link = window.FarmerId.resolveFarmerLink(
                { name: '김철수', phoneNumber: '010-1234-5678', applicantType: '개인' }, '잔류농약')
            const next = window.FarmerRegistry.decideFarmerLink(link, '개인', master(), { mode: 'form' })
            expect(next.reason).toBe(nextReason)
            const pick = vi.fn(async () => ({ choice: A, confirmed: true }))
            window.FarmerCandidatePicker = { pick }
            await P().submitForm()
            expect(pick).toHaveBeenCalledTimes(modalAgain ? 1 : 0)
            expect(P().sampleLogs[0].farmerId).toBe(A)
        })
    })

    describe('시료 저장 실패 × 마스터 영수증 (§1.7) — 안내 1회, 기록 주장은 영수증으로만', () => {
        it('별칭 쓰기도 실패 → 「모두 기록되지 않았습니다」, 별칭 경고는 내지 않는다', async () => {
            setMaster([fm(A)])
            answerWith({ choice: A, confirmed: true })
            const real = localStorage.setItem
            vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => {
                if (k === 'farmers' || k === bucketKey()) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' })
                return real(k, v)
            })
            await register('pesticide', { producer: '' })
            expect(toasts()).toHaveLength(1)
            expect(toasts()[0]).toContain('접수와 새 번호 모두 기록되지 않았습니다')
            expect(master()[0].aliases).toEqual([])
        })

        it('별칭 없는 선택(생산자) × 용량 초과 → 기록 주장 없이 정리 안내', async () => {
            const [first] = await register('pesticide', { producer: '박생산' })
            P().showToast.mockClear()
            P().showRegistrationResult.mockClear()
            answerWith({ choice: first.farmerId, confirmed: true })
            const q = quotaOn(bucketKey())
            const before = P().sampleLogs.slice()
            await register('pesticide', { producer: '박생산', no: '20' })
            q.mockRestore()
            expect(P().sampleLogs).toEqual(before)
            expect(toasts()).toEqual([`${window.FarmerFormLink.NOTICES.saveFailed} 공간을 정리한 뒤 다시 저장해 주세요.`])
            expect(P().showRegistrationResult).not.toHaveBeenCalled()
        })

        it('저장 후 훅(sessionStorage) 실패는 저장 성공으로 남는다', async () => {
            // jsdom Storage는 인스턴스 속성 대입을 키 저장으로 처리하고, 전역 Storage와 realm이 다를 수 있다
            // — 실제 sessionStorage 객체의 prototype에 건다
            const proto = Object.getPrototypeOf(sessionStorage)
            const realSet = proto.setItem
            const ss = vi.spyOn(proto, 'setItem').mockImplementation(function (k, v) {
                if (this === sessionStorage) throw new Error('ss')
                return realSet.call(this, k, v)
            })
            const hook = vi.spyOn(P(), 'onAfterSave')
            const rows = await register('pesticide', { producer: '' })
            expect(ss.mock.contexts).toContain(sessionStorage)
            ss.mockRestore()
            expect(rows).toHaveLength(1)
            expect(bucket()).toHaveLength(1)
            expect(toasts()).toContain('1건의 시료가 접수되었습니다.')
            expect(hook).toHaveBeenCalled()
            expect(hook.mock.results[0].type).toBe('throw')
        })
    })

    describe('대기 중 경쟁(R1) — 쓰기 전에 중단, A·B·마스터 무변경', () => {
        /** 키 없이 저장된(미연결) 그룹 → 번호를 채워 수정하면 이름만 일치 모달 */
        async function unlinkedGroup(rows) {
            setMaster([fm(A)])
            const g = await register('pesticide', { producer: '', phone: '', rows })
            expect(g[0].farmerUnlinked).toEqual({ reason: 'no-key' })
            return g
        }
        async function editWhileWaiting(group, inject, p = {}) {
            const d = deferredPick()
            const m = P()
            m.editingId = group[0].id
            m.editingGroupIds = group.map((l) => String(l.id))
            const run = T.pesticide.submit(m, { name: '김철수', phone: '010-1234-5678', producer: '', rows: group.length, ...p })
            await flush()
            expect(d.pick).toHaveBeenCalledTimes(1)
            const setSpy = vi.spyOn(localStorage, 'setItem')
            inject(m)
            const snapshot = JSON.stringify(m.sampleLogs)
            d.answer({ choice: A, confirmed: true })
            await run
            return { m, setSpy, snapshot }
        }
        const expectAborted = ({ m, setSpy, snapshot }, msgPart) => {
            expect(JSON.stringify(m.sampleLogs)).toBe(snapshot)
            expect(farmersWrites(setSpy)).toBe(0)
            expect(setSpy.mock.calls.filter(([k]) => k === bucketKey())).toEqual([])
            expect(master()[0].aliases).toEqual([])
            if (msgPart) expect(toasts().some((t) => t.includes(msgPart))).toBe(true)
            expect(m.cancelEditMode).not.toHaveBeenCalled()
        }

        it('그룹 멤버 삭제', async () => {
            const g = await unlinkedGroup(2)
            expectAborted(await editWhileWaiting(g, (m) => { m.sampleLogs = m.sampleLogs.filter((l) => l.id !== g[1].id) }),
                '다른 곳에서 이 접수가 바뀌었습니다')
        })
        it('같은 ID 내용 변경', async () => {
            const g = await unlinkedGroup(2)
            expectAborted(await editWhileWaiting(g, (m) => {
                m.sampleLogs = m.sampleLogs.map((l) => (l.id === g[1].id ? { ...l, note: '다른 창' } : l))
            }), '다른 곳에서 이 접수가 바뀌었습니다')
        })
        it('멤버 증가', async () => {
            const g = await unlinkedGroup(2)
            expectAborted(await editWhileWaiting(g, (m) => {
                m.sampleLogs = [...m.sampleLogs, { ...g[0], id: 'other-window', receptionNumber: '99' }]
            }), '다른 곳에서 이 접수가 바뀌었습니다')
        })
        it('1행 그룹(같은 groupId) 멤버 증가 → 중단(F1)', async () => {
            const g = await unlinkedGroup(1)
            expect(g[0].groupId).toBeTruthy()
            expectAborted(await editWhileWaiting(g, (m) => {
                m.sampleLogs = [...m.sampleLogs, { ...g[0], id: 'other-window', receptionNumber: '99' }]
            }), '다른 곳에서 이 접수가 바뀌었습니다')
        })
        it('1행 그룹 대상 내용 변경 → 중단(F1)', async () => {
            const g = await unlinkedGroup(1)
            expectAborted(await editWhileWaiting(g, (m) => {
                m.sampleLogs = m.sampleLogs.map((l) => ({ ...l, note: '다른 창' }))
            }), '다른 곳에서 이 접수가 바뀌었습니다')
        })
        it('1행 그룹 앞에 다른 행이 끼어 위치가 바뀌어도 ID로 찾아 저장한다(F1 경계)', async () => {
            const g = await unlinkedGroup(1)
            const other = { ...g[0], id: 'other-row', groupId: 'other-group', receptionNumber: '98' }
            const { m } = await editWhileWaiting(g, (mm) => { mm.sampleLogs = [other, ...mm.sampleLogs] })
            expect(m.sampleLogs.find((l) => l.id === g[0].id).farmerId).toBe(A)
            expect(m.sampleLogs.find((l) => l.id === 'other-row').farmerId).toBeUndefined()
            expect(m.cancelEditMode).toHaveBeenCalled()
        })
        it('groupId 없는 옛 단건은 집합 검사 대상이 아니다(경계)', async () => {
            const g = await unlinkedGroup(1)
            const legacy = { ...g[0] }
            delete legacy.groupId
            P().sampleLogs = [legacy]
            const { m } = await editWhileWaiting([legacy], (mm) => {
                mm.sampleLogs = [...mm.sampleLogs, { ...legacy, id: 'unrelated', receptionNumber: '97' }]
            })
            expect(m.sampleLogs.find((l) => l.id === legacy.id).farmerId).toBe(A)
        })
        it('1행 그룹이 실제 동기화(syncWithCloud)로 대기 중 커지면 중단 — 쓰기 0·폼·편집 보존(F1, 리뷰 D01 뒤집음)', async () => {
            await import('../../src/shared/sync-utils.js')
            const [old] = await unlinkedGroup(1)
            const m = P()
            m.sampleLogs = [{ ...old, syncedAt: '2027-01-05T01:00:00.000Z' }]
            const enabled = window.firebaseConfig
            window.firebaseConfig = { isEnabled: () => true }
            let cloudResolve
            m.loadFromFirebase = () => new Promise((r) => { cloudResolve = r })
            try {
                const sync = m.syncWithCloud('2027', m.sampleLogs)
                const d = deferredPick()
                m.editingId = old.id
                m.editingGroupIds = [String(old.id)]
                const run = T.pesticide.submit(m, { name: '김철수', phone: '010-1234-5678', producer: '', rows: 1 })
                await flush()
                expect(d.pick).toHaveBeenCalledTimes(1)
                cloudResolve({ data: [...m.sampleLogs, { ...m.sampleLogs[0], id: 'remote-added', receptionNumber: '77' }],
                    fromCache: false })
                await sync
                expect(m.sampleLogs.map((l) => l.id).sort()).toEqual([old.id, 'remote-added'].sort())
                const setSpy = vi.spyOn(localStorage, 'setItem')
                const snapshot = JSON.stringify(m.sampleLogs)
                d.answer({ choice: A, confirmed: true })
                await run
                expectAborted({ m, setSpy, snapshot }, '다른 곳에서 이 접수가 바뀌었습니다')
                expect(m.sampleLogs.every((l) => l.farmerId === undefined)).toBe(true)
                expect(m.editingId).toBe(old.id)
                expect(m.form.querySelector('[name="phoneNumber"]').value).toBe('010-1234-5678')
            } finally {
                window.firebaseConfig = enabled
                delete m.loadFromFirebase
            }
        })
        it('연도 전환', async () => {
            const g = await unlinkedGroup(2)
            expectAborted(await editWhileWaiting(g, (m) => { m.selectedYear = '2028' }), '연도가 바뀌었습니다')
            P().selectedYear = '2027'
        })
        it('단건 수정 대상 삭제 → 편집 대상 사라짐 안내', async () => {
            const g = await unlinkedGroup(1)
            expectAborted(await editWhileWaiting(g, (m) => { m.sampleLogs = [] }),
                window.BaseSampleManager.EDIT_TARGET_MISSING_MESSAGE)
        })
        it('앞쪽 다른 행이 지워져도 대상은 ID로 다시 찾아 바르게 적용한다', async () => {
            const other = await register('pesticide', { name: '이영희', phone: '010-3333-4444', no: '5' })
            const g = await unlinkedGroup(2)
            const { m } = await editWhileWaiting(g, (mm) => { mm.sampleLogs = mm.sampleLogs.filter((l) => l.id !== other[0].id) })
            expect(m.sampleLogs.map((l) => l.id).sort()).toEqual(g.map((l) => l.id).sort())
            for (const l of m.sampleLogs) expect(l.farmerId).toBe(A)
            expect(bucket().map((l) => l.id).sort()).toEqual(g.map((l) => l.id).sort())
        })
        it('그룹 축소 확인 취소 → 모달·쓰기 없음', async () => {
            const g = await unlinkedGroup(2)
            vi.spyOn(window, 'confirm').mockReturnValue(false)
            const pick = vi.fn()
            window.FarmerCandidatePicker = { pick }
            const before = JSON.stringify(P().sampleLogs)
            P().editingId = g[0].id
            P().editingGroupIds = g.map((l) => String(l.id))
            await T.pesticide.submit(P(), { name: '김철수', phone: '010-1234-5678', producer: '', rows: 1 })
            expect(pick).not.toHaveBeenCalled()
            expect(JSON.stringify(P().sampleLogs)).toBe(before)
        })
    })

    describe('F2 — 후보 화면이 닫히면 가드가 풀린 뒤 실제 제출 버튼으로 포커스가 돌아온다', () => {
        let realPicker
        beforeAll(async () => {
            await import('../../src/shared/farmer-candidate-picker.js')
            realPicker = window.FarmerCandidatePicker
        })
        async function openWithButton() {
            const m = P()
            setForm(m, { ...COMMON, name: '김철수', phoneNumber: '010-1234-5678', applicantType: '개인',
                receptionNumber: '1', subCategory: '-', producerName: '' }, '<button type="submit" id="go">접수</button>')
            m.navSubmitBtn = m.form.querySelector('#go')
            m.getRequestItems = () => [{ index: 0, producerAddress: '봉화군', cropName: '사과' }]
            // setup의 저장소 mock에는 key()가 없다 — 최근 접수 읽기만 비운다
            window.FarmerCandidatePicker = { pick: (ev, ctx) => realPicker.pick(ev, { ...ctx, readRecords: () => [] }) }
            m.navSubmitBtn.focus()
            const run = m.submitForm()
            await flush()
            expect(m.navSubmitBtn.disabled).toBe(true)
            expect(document.querySelector('[role="dialog"]')).not.toBeNull()
            return { m, run }
        }
        const dialog = () => document.querySelector('[role="dialog"]')
        it.each([
            ['돌아가기', () => dialog().querySelector('.btn-cancel').click()],
            ['Esc', () => dialog().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))],
            ['후보 선택 저장', () => {
                dialog().querySelector(`input[type="radio"][value="${A}"]`).click()
                dialog().querySelector('.btn-confirm').click()
            }],
            ['저장 실패(용량 초과)', () => {
                quotaOn(bucketKey())
                dialog().querySelector('.btn-confirm').click()
            }]
        ])('%s', async (_, act) => {
            setMaster([fm(A)])
            const { m, run } = await openWithButton()
            act()
            await run
            expect(dialog()).toBeNull()
            expect(m.navSubmitBtn.disabled).toBe(false)
            expect(document.activeElement).toBe(m.navSubmitBtn)
        })
    })

    it('F4 — 시료 버킷만 SecurityError면 공간 부족이라 하지 않는다(리뷰 D04 뒤집음)', async () => {
        const real = localStorage.setItem
        vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => {
            if (k === bucketKey()) throw Object.assign(new Error('denied'), { name: 'SecurityError' })
            return real(k, v)
        })
        await register('pesticide', { producer: '' })
        expect(P().sampleLogs).toEqual([])
        expect(toasts()).toEqual([`${window.FarmerFormLink.NOTICES.saveFailedOther} 저장소 접근 상태를 확인한 뒤 다시 저장해 주세요.`])
        expect(P().form.querySelector('[name="name"]').value).toBe('김철수')
    })

    describe('M1b — 구분 모름·정확 일치 여럿에도 모달, 기본 = 자동 연결 농가', () => {
        const at = (d) => `2027-01-0${d}T00:00:00.000Z`
        const exact = (id, over = {}) => fm(id, { phoneDigits: '01012345678', ...over })
        const evOf = () => window.FarmerCandidatePicker.pick.mock.calls[0][0].current

        describe('신청인 구분 모름', () => {
            // 잔류농약 폼은 빈 구분을 '개인'으로 저장한다(collectCommonFormData) — 폼 쪽 구분 없음은 이 폼에서 생기지 않는다
            it('마스터 구분 없음·폼 개인 → 모달, 자동 농가 기본', async () => {
                setMaster([exact(A, { applicantType: null })])
                const [r] = await register('pesticide', { producer: '', type: '' })
                expect(window.FarmerCandidatePicker.pick).toHaveBeenCalledTimes(1)
                expect(evOf()).toMatchObject({ reason: 'applicant-type-unknown', action: 'reuse', autoId: A })
                expect(r.farmerId).toBe(A) // 기본 mock = Esc
                expect(r.farmerReview).toEqual({ reasons: ['applicant-type-unknown'], candidateIds: [A] })
            })
            it('Enter(자동 농가 확인) → 같은 ID, 구분 모름 표시 제거(Q-a), 마스터 쓰기 없음', async () => {
                setMaster([exact(A, { applicantType: null })])
                answerWith({ choice: A, confirmed: true })
                const setSpy = vi.spyOn(localStorage, 'setItem')
                const [r] = await register('pesticide', { producer: '' })
                expect(r.farmerId).toBe(A)
                expect(r.farmerReview).toBeUndefined()
                expect(farmersWrites(setSpy)).toBe(0)
            })
            it('「새 농가」 → 새 ID', async () => {
                setMaster([exact(A, { applicantType: null })])
                answerWith({ choice: 'new', confirmed: true })
                const [r] = await register('pesticide', { producer: '' })
                expect(r.farmerId).not.toBe(A)
                expect(master()).toHaveLength(2)
                expect(r.farmerReview).toBeUndefined()
            })
            it('다른 후보 선택 → 그 ID', async () => {
                const X = 'FM-XXXXX-XXXXX'
                setMaster([exact(X, { applicantType: '법인', createdAt: at(1) }), exact(A, { applicantType: null, createdAt: at(2) })])
                answerWith({ choice: X, confirmed: true })
                const [r] = await register('pesticide', { producer: '' })
                expect(evOf()).toMatchObject({ autoId: A, candidateIds: [X, A] })
                expect(r.farmerId).toBe(X)
            })
            it('picker 실패 → 자동 농가 + 확인 표시 + 「자동 연결된 농가로」 안내', async () => {
                setMaster([exact(A, { applicantType: null })])
                window.FarmerCandidatePicker = { pick: vi.fn(async () => { throw new Error('ui') }) }
                const [r] = await register('pesticide', { producer: '' })
                expect(r.farmerId).toBe(A)
                expect(r.farmerReview.reasons).toEqual(['applicant-type-unknown'])
                expect(toasts()).toContain(window.FarmerFormLink.NOTICES.uiFailedReuse)
            })
            it('기존 ID 수정은 구분 모름이어도 모달 없음', async () => {
                setMaster([exact(A, { applicantType: null })])
                const [r] = await register('pesticide', { producer: '' })
                window.FarmerCandidatePicker.pick.mockClear()
                await edit('pesticide', [r], { phone: '010-1234-5678', producer: '' })
                expect(window.FarmerCandidatePicker.pick).not.toHaveBeenCalled()
            })
        })

        describe('정확 일치 여럿(같은 구분 2건)', () => {
            it.each([
                ['createdAt이 다름 — 이른 쪽', [exact(B, { createdAt: at(3) }), exact(A, { createdAt: at(2) })]],
                ['createdAt이 같음 — id 순', [exact(B, { createdAt: at(2) }), exact(A, { createdAt: at(2) })]]
            ])('%s이 기본, Esc → 그 ID + exact-multiple 표시(Q-b)', async (_, list) => {
                setMaster(list)
                const [r] = await register('pesticide', { producer: '' })
                expect(evOf()).toMatchObject({ reason: 'exact-multiple', autoId: A })
                expect(r.farmerId).toBe(A)
                expect(r.farmerReview).toEqual({ reasons: ['exact-multiple'], candidateIds: [A, B] })
            })
            it('다른 후보 B 선택 → B, 표시 없음', async () => {
                setMaster([exact(B, { createdAt: at(3) }), exact(A, { createdAt: at(2) })])
                answerWith({ choice: B, confirmed: true })
                const [r] = await register('pesticide', { producer: '' })
                expect(r.farmerId).toBe(B)
                expect(r.farmerReview).toBeUndefined()
            })
            it('같은 신청인 재접수 → 모달이 다시 뜬다(Q-c, 별칭 없음)', async () => {
                setMaster([exact(B, { createdAt: at(3) }), exact(A, { createdAt: at(2) })])
                answerWith({ choice: A, confirmed: true })
                await register('pesticide', { producer: '' })
                await register('pesticide', { producer: '', no: '2' })
                expect(window.FarmerCandidatePicker.pick).toHaveBeenCalledTimes(2)
                expect(master().every((f) => f.aliases.length === 0)).toBe(true)
            })
        })

        it('정확 일치 1건(구분 같음)은 모달 없음(회귀)', async () => {
            setMaster([exact(A)])
            const [r] = await register('pesticide', { producer: '' })
            expect(window.FarmerCandidatePicker.pick).not.toHaveBeenCalled()
            expect(r.farmerId).toBe(A)
        })

        it('2026 경계: 23:59:59.999 KST는 모달·필드 없음 / 2027-01-01 00:00 KST는 모달', async () => {
            setMaster([exact(A, { applicantType: null })])
            vi.setSystemTime(Date.UTC(2026, 11, 31, 14, 59, 59, 999))
            const [before] = await register('pesticide', { producer: '' })
            expect(farmerFields(before)).toEqual([])
            expect(window.FarmerCandidatePicker.pick).not.toHaveBeenCalled()
            vi.setSystemTime(Date.UTC(2026, 11, 31, 15, 0, 0))
            await register('pesticide', { producer: '', no: '60' })
            expect(window.FarmerCandidatePicker.pick).toHaveBeenCalledTimes(1)
        })
    })

    describe('N2 — picker·동기화 resolve 순서는 실행 trace로 판정', () => {
        /** 동기화 흉내: resolve되면 목록을 새 배열로 바꾸며 대상 그룹 첫 행을 지운다 */
        async function race(order) {
            setMaster([fm(A)])
            const g = await register('pesticide', { producer: '', phone: '', rows: 2 })
            const m = P()
            const trace = []
            const realValidate = m.validateSnapshot.bind(m)
            m.validateSnapshot = (s) => { trace.push('validate'); return realValidate(s) }
            const realLocal = m.saveLogsLocal.bind(m)
            m.saveLogsLocal = () => { trace.push('setItem'); return realLocal() }
            const masterSpy = vi.spyOn(localStorage, 'setItem')
            let cloudResolve
            const cloud = new Promise((r) => { cloudResolve = r }).then(() => {
                trace.push('cloud')
                m.sampleLogs = m.sampleLogs.filter((l) => l.id !== g[0].id)
            })
            const d = deferredPick()
            m.editingId = g[0].id
            m.editingGroupIds = g.map((l) => String(l.id))
            const run = T.pesticide.submit(m, { name: '김철수', phone: '010-1234-5678', producer: '', rows: 2 })
            await flush()
            if (order === 'picker-first') { d.answer({ choice: A, confirmed: true }); cloudResolve() }
            else if (order === 'cloud-first') { cloudResolve(); d.answer({ choice: A, confirmed: true }) }
            else { d.answer({ choice: A, confirmed: true }) }
            await run
            if (order === 'after-commit') { cloudResolve() }
            await cloud
            return { trace, writes: farmersWrites(masterSpy), g, m }
        }
        it.each(['picker-first', 'cloud-first', 'after-commit'])('%s', async (order) => {
            const { trace, writes } = await race(order)
            const cloudBeforeValidate = trace.indexOf('cloud') < trace.indexOf('validate')
            if (order !== 'after-commit') expect(trace.indexOf('cloud')).toBeGreaterThanOrEqual(0)
            if (cloudBeforeValidate) {
                expect(trace).not.toContain('setItem')
                expect(writes).toBe(0)
            } else {
                expect(trace.slice(0, 2)).toEqual(['validate', 'setItem'])
                expect(writes).toBe(1)
            }
        })
    })
})

// ── SAMPL-1-193 M2: 토양 후보 선택 ─────────────────────────────────
describe('토양 T3 — 후보 선택·번호 재검사(§1.6.1)·대기 중 경쟁', () => {
    const S = () => managers.soil
    const A = 'FM-AAAAA-AAAAA'
    const fm = (id, over = {}) => ({ id, basis: 'applicant', name: '김철수', phoneDigits: '01099990000', applicantType: '개인',
        address: '경북 봉화군 봉화읍 내성리 1', aliases: [], mergedInto: null, createdAt: '2027-01-02T00:00:00.000Z', ...over })
    const setMaster = (list) => localStorage.setItem('farmers', JSON.stringify(list))
    const bucketKey = () => S().getStorageKey('2027')
    const bucket = () => JSON.parse(localStorage.getItem(bucketKey()) || '[]')
    const toasts = () => S().showToast.mock.calls.map((c) => c[0])
    const farmersWrites = (spy) => spy.mock.calls.filter(([k]) => k === 'farmers').length
    function deferredPick() {
        let resolve
        const pick = vi.fn(() => new Promise((r) => { resolve = r }))
        window.FarmerCandidatePicker = { pick }
        return { pick, answer: (v) => resolve(v) }
    }
    const answerWith = (v) => { window.FarmerCandidatePicker = { pick: vi.fn(async () => v) } }
    const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }
    const other = (over = {}) => ({ id: 'other-' + Math.random().toString(36).slice(2), groupId: 'other-group',
        receptionNumber: '100', landClass1: '논', name: '이영희', ...over })
    beforeEach(() => { S().landClass1Select = { value: '논' } })

    /** 제출하고 picker 앞에서 멈춘다 → inject → 답 */
    async function submitWhileWaiting(p, inject, answer = { choice: A, confirmed: true }) {
        const d = deferredPick()
        const m = S()
        const run = T.soil.submit(m, { name: '김철수', phone: '010-1234-5678', ...p })
        await flush()
        expect(d.pick).toHaveBeenCalledTimes(1)
        const setSpy = vi.spyOn(localStorage, 'setItem')
        inject(m)
        const snapshot = JSON.stringify(m.sampleLogs)
        d.answer(answer)
        await run
        return { m, setSpy, snapshot }
    }
    const expectAborted = ({ m, setSpy, snapshot }, msgPart) => {
        expect(JSON.stringify(m.sampleLogs)).toBe(snapshot)
        expect(farmersWrites(setSpy)).toBe(0)
        expect(setSpy.mock.calls.filter(([k]) => k === bucketKey())).toEqual([])
        expect(master().find((f) => f.id === A).aliases).toEqual([])
        if (msgPart) expect(toasts().some((t) => t.includes(msgPart))).toBe(true)
        expect(m.cancelEditMode).not.toHaveBeenCalled()
        expect(m.runVerificationForModal).not.toHaveBeenCalled()
    }
    /** 키 없이 저장된(미연결) 묶음 → 번호를 채워 수정하면 이름만 일치 모달 */
    async function unlinked(rows) {
        setMaster([fm(A)])
        const g = await register('soil', { phone: '', rows })
        expect(g[0].farmerUnlinked).toEqual({ reason: 'no-key' })
        S().showToast.mockClear()
        S().runVerificationForModal.mockClear()
        return g
    }
    const openEdit = (g) => {
        S().editingId = g.length > 1 ? null : g[0].id
        S().editingGroupIds = g.length > 1 ? g.map((l) => String(l.id)) : []
    }

    describe('신규', () => {
        it('이름만 일치 → 후보 선택 → 모든 필지가 그 ID·별칭, 주소 검증은 저장 뒤', async () => {
            setMaster([fm(A)])
            answerWith({ choice: A, confirmed: true })
            const rows = await register('soil', { rows: 2 })
            expect(rows.map((r) => r.farmerId)).toEqual([A, A])
            expect(master()[0].aliases).toEqual([{ name: '김철수', phoneDigits: '01012345678', until: null }])
            expect(bucket().map((r) => r.farmerId)).toEqual([A, A])
            expect(S().runVerificationForModal).toHaveBeenCalledTimes(1)
            expect(S().runVerificationForModal.mock.calls[0][0].map((r) => r.id)).toEqual(rows.map((r) => r.id))
        })
        it('돌아가기 → 저장·마스터 무변경, 폼·필지 보존, 결과 모달·검증 없음', async () => {
            setMaster([fm(A)])
            answerWith({ cancelled: true })
            const rows = await register('soil', {})
            expect(rows).toEqual([])
            expect(localStorage.getItem(bucketKey())).toBeNull()
            expect(master()).toHaveLength(1)
            expect(S().form.querySelector('[name="name"]').value).toBe('김철수')
            expect(S().addParcel).not.toHaveBeenCalled()
            expect(S().showRegistrationResult).not.toHaveBeenCalled()
            expect(S().runVerificationForModal).not.toHaveBeenCalled()
        })
        it('대기 중 다른 접수가 같은 번호(같은 경지구분)를 차지 → 무쓰기 중단, 자동 재부여 없음', async () => {
            setMaster([fm(A)])
            const r = await submitWhileWaiting({ no: '100' }, (m) => { m.sampleLogs = [...m.sampleLogs, other()] })
            expectAborted(r, '기다리는 동안 접수번호 100')
            expect(S().receptionNumberInput.value).toBe('')
            expect(S().form.querySelector('[name="receptionNumber"]').value).toBe('100')
        })
        it('대기 중 하위번호(100-1)로 차지해도 기준번호로 충돌', async () => {
            setMaster([fm(A)])
            expectAborted(await submitWhileWaiting({ no: '100' },
                (m) => { m.sampleLogs = [...m.sampleLogs, other({ receptionNumber: '100-1' })] }), '접수번호 100')
        })
        it('경계: 다른 경지구분·F번호·다른 번호는 충돌이 아니다 → 저장', async () => {
            setMaster([fm(A)])
            const { m } = await submitWhileWaiting({ no: '100' }, (mm) => {
                mm.sampleLogs = [...mm.sampleLogs, other({ landClass1: '밭' }), other({ receptionNumber: 'F100' }),
                    other({ receptionNumber: '101' })]
            })
            expect(m.sampleLogs.filter((l) => l.name === '김철수').map((l) => l.farmerId)).toEqual([A])
        })
        it('대기 중 연도 전환 → 중단', async () => {
            setMaster([fm(A)])
            expectAborted(await submitWhileWaiting({}, (m) => { m.selectedYear = '2028' }), '연도가 바뀌었습니다')
            S().selectedYear = '2027'
        })
        it('시료 용량 초과 → 목록 복원·별칭 안내 1회, 폼 보존, 결과 모달·검증 없음', async () => {
            setMaster([fm(A)])
            answerWith({ choice: A, confirmed: true })
            const real = localStorage.setItem
            vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => {
                if (k === bucketKey()) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' })
                return real.call(localStorage, k, v)
            })
            const rows = await register('soil', {})
            expect(rows).toEqual([])
            expect(S().sampleLogs).toEqual([])
            expect(toasts()).toEqual([window.FarmerFormLink.saveFailureNotice(
                { newFarmer: false, aliasAdded: true, aliasFailed: false }, true)])
            expect(S().addParcel).not.toHaveBeenCalled()
            expect(S().runVerificationForModal).not.toHaveBeenCalled()
            expect(S().showRegistrationResult).not.toHaveBeenCalled()
        })
        it('저장 후 sessionStorage 실패는 저장 실패가 아니다', async () => {
            const ss = vi.fn(() => { throw new Error('blocked') })
            vi.stubGlobal('sessionStorage', { setItem: ss })
            try {
                const rows = await register('soil', {})
                expect(ss).toHaveBeenCalled()
                expect(rows).toHaveLength(1)
                expect(bucket()).toHaveLength(1)
                expect(S().runVerificationForModal).toHaveBeenCalledTimes(1)
                expect(toasts()).toContain('1건의 시료가 접수되었습니다.')
            } finally { vi.unstubAllGlobals() }
        })
        it('이중 제출 — 대기 중 다시 눌러도 picker 1회·저장 1회, 끝나면 가드 해제', async () => {
            setMaster([fm(A)])
            const d = deferredPick()
            const p1 = register('soil', {})
            await flush()
            await S().submitForm()
            expect(d.pick).toHaveBeenCalledTimes(1)
            d.answer({ choice: 'new', confirmed: true })
            await p1
            expect(bucket()).toHaveLength(1)
            expect(S()._submitting).toBe(false)
        })
        it('클라우드 쓰기는 로컬 저장 뒤 이번 레코드만(id 포함), 삭제 없음', async () => {
            const save = vi.fn(async () => true)
            const del = vi.fn(async () => true)
            const prev = window.firestoreDb
            window.firestoreDb = { isEnabled: () => true, save, delete: del }
            try {
                const rows = await register('soil', { rows: 2 })
                expect(save.mock.calls.map((c) => c[2]).sort()).toEqual(rows.map((r) => String(r.id)).sort())
                expect(save.mock.calls.every((c) => c[0] === 'soil' && c[1] === 2027)).toBe(true)
                expect(del).not.toHaveBeenCalled()
            } finally { window.firestoreDb = prev }
        })
    })

    describe('Q-c — 구분 입력이 없는 토양의 「구분 모름」 반복', () => {
        it('구분이 있는 마스터(다른 시료에서 생성)와 같은 신청인 → 접수마다 모달, 기본 = 그 농가', async () => {
            setMaster([fm(A, { phoneDigits: '01012345678' })])
            answerWith({ choice: A, confirmed: true })
            const [r1] = await register('soil', {})
            const [r2] = await register('soil', { no: '200' })
            expect(window.FarmerCandidatePicker.pick).toHaveBeenCalledTimes(2)
            const ev = window.FarmerCandidatePicker.pick.mock.calls[0][0].current
            expect(ev.reason).toBe('applicant-type-unknown')
            expect(ev.autoId).toBe(A)
            expect([r1.farmerId, r2.farmerId]).toEqual([A, A])
            expect(r1.farmerReview).toBeUndefined()
        })
        it('Esc → 같은 ID + 확인 표시(지금 동작과 같다)', async () => {
            setMaster([fm(A, { phoneDigits: '01012345678' })])
            const [r] = await register('soil', {})
            expect(r.farmerId).toBe(A)
            expect(r.farmerReview?.reasons).toEqual(['applicant-type-unknown'])
        })
        it('토양에서 처음 만든 농가(구분 없음)끼리는 모달 없음', async () => {
            const [r1] = await register('soil', {})
            const [r2] = await register('soil', { no: '200' })
            expect(window.FarmerCandidatePicker.pick).not.toHaveBeenCalled()
            expect(r2.farmerId).toBe(r1.farmerId)
        })
    })

    describe('단건 수정', () => {
        it('대기 중 다른 접수가 같은 번호 차지 → 중단 / 자기 레코드는 제외', async () => {
            const [g] = await unlinked(1)
            openEdit([g])
            expectAborted(await submitWhileWaiting({ no: g.receptionNumber },
                (m) => { m.sampleLogs = [...m.sampleLogs, other({ receptionNumber: g.receptionNumber })] }),
            `기다리는 동안 접수번호 ${g.receptionNumber}`)
        })
        it('경계: 번호 그대로·충돌 없음 → 그 레코드만 ID로 찾아 교체, addressVerified 초기화', async () => {
            const lead = await register('soil', { name: '이영희', phone: '010-3333-4444', no: '5' })
            const [g] = await unlinked(1)
            S().sampleLogs.find((l) => l.id === g.id).addressVerified = true
            const before = S().sampleLogs.find((l) => l.id === g.id)
            openEdit([before])
            const { m } = await submitWhileWaiting({ no: g.receptionNumber },
                (mm) => { mm.sampleLogs = mm.sampleLogs.filter((l) => l.id !== lead[0].id) })
            const saved = m.sampleLogs.find((l) => l.id === g.id)
            expect(saved.farmerId).toBe(A)
            expect(saved.addressVerified).toBeUndefined()
            expect(m.sampleLogs.map((l) => l.id)).toEqual([g.id])
            expect(m.cancelEditMode).toHaveBeenCalled()
        })
        it('경계: 편집을 연 뒤(제출 전) 같은 그룹에 행이 붙어도 단건 저장은 그 행만 바꾸고 막히지 않는다', async () => {
            const [g] = await unlinked(1)
            openEdit([g])
            S().sampleLogs.push({ ...g, id: 'joined-before-submit', receptionNumber: '99' })
            answerWith({ choice: A, confirmed: true })
            await T.soil.submit(S(), { name: '김철수', phone: '010-1234-5678', no: g.receptionNumber })
            expect(S().sampleLogs.find((l) => l.id === g.id).farmerId).toBe(A)
            expect(S().sampleLogs.find((l) => l.id === 'joined-before-submit').farmerId).toBeUndefined()
            expect(S().cancelEditMode).toHaveBeenCalled()
        })
        it('대상 삭제 → 편집 대상 사라짐 안내', async () => {
            const [g] = await unlinked(1)
            openEdit([g])
            expectAborted(await submitWhileWaiting({ no: g.receptionNumber }, (m) => { m.sampleLogs = [] }),
                window.BaseSampleManager.EDIT_TARGET_MISSING_MESSAGE)
        })
        it('대상 내용 변경 → 중단', async () => {
            const [g] = await unlinked(1)
            openEdit([g])
            expectAborted(await submitWhileWaiting({ no: g.receptionNumber },
                (m) => { m.sampleLogs = m.sampleLogs.map((l) => ({ ...l, note: '다른 창' })) }), '다른 곳에서 이 접수가 바뀌었습니다')
        })
        it('돌아가기 → 원본·저장소 그대로, 편집 상태 유지', async () => {
            const [g] = await unlinked(1)
            openEdit([g])
            const before = JSON.stringify(S().sampleLogs)
            const stored = localStorage.getItem(bucketKey())
            answerWith({ cancelled: true })
            await T.soil.submit(S(), { name: '김철수', phone: '010-1234-5678', no: g.receptionNumber })
            expect(JSON.stringify(S().sampleLogs)).toBe(before)
            expect(localStorage.getItem(bucketKey())).toBe(stored)
            expect(S().editingId).toBe(g.id)
        })
    })

    describe('그룹 수정', () => {
        it('대기 중 목록을 건드리지 않는다(초안은 목록 밖) → 후보 선택 후 한 번 적용', async () => {
            const g = await unlinked(2)
            openEdit(g)
            const before = JSON.stringify(S().sampleLogs)
            let during
            const { m } = await submitWhileWaiting({ rows: 2, no: g[0].receptionNumber }, (mm) => { during = JSON.stringify(mm.sampleLogs) })
            expect(during).toBe(before)
            expect(m.sampleLogs.map((l) => l.id).sort()).toEqual(g.map((l) => l.id).sort())
            for (const l of m.sampleLogs) expect(l.farmerId).toBe(A)
            expect(bucket().map((l) => l.farmerId)).toEqual([A, A])
        })
        it('대기 중 다른 접수가 같은 번호 차지 → 중단 / 자기 그룹 번호는 제외', async () => {
            const g = await unlinked(2)
            openEdit(g)
            expectAborted(await submitWhileWaiting({ rows: 2, no: g[0].receptionNumber },
                (m) => { m.sampleLogs = [...m.sampleLogs, other({ receptionNumber: g[1].receptionNumber })] }),
            `기다리는 동안 접수번호 ${g[1].receptionNumber}`)
        })
        it('대기 중 같은 그룹 멤버 증가 → 중단', async () => {
            const g = await unlinked(2)
            openEdit(g)
            expectAborted(await submitWhileWaiting({ rows: 2, no: g[0].receptionNumber },
                (m) => { m.sampleLogs = [...m.sampleLogs, { ...g[0], id: 'other-window', receptionNumber: '99' }] }),
            '다른 곳에서 이 접수가 바뀌었습니다')
        })
        it('편집을 연 뒤(제출 전) 붙은 같은 그룹 멤버는 막지 않는다 — 지금처럼 그룹째 갈아 끼운다(경계)', async () => {
            const g = await unlinked(2)
            openEdit(g)
            S().sampleLogs.push({ ...g[0], id: 'joined-before-submit', receptionNumber: '99' })
            answerWith({ choice: A, confirmed: true })
            await T.soil.submit(S(), { name: '김철수', phone: '010-1234-5678', rows: 2, no: g[0].receptionNumber })
            expect(S().sampleLogs.map((l) => l.id).sort()).toEqual(g.map((l) => l.id).sort())
            expect(S().cancelEditMode).toHaveBeenCalled()
        })
        it('삭제 확인 취소 → 모달·쓰기 없음, 목록 그대로', async () => {
            const g = await unlinked(2)
            openEdit(g)
            vi.spyOn(window, 'confirm').mockReturnValue(false)
            const pick = vi.fn()
            window.FarmerCandidatePicker = { pick }
            const before = JSON.stringify(S().sampleLogs)
            await T.soil.submit(S(), { name: '김철수', phone: '010-1234-5678', rows: 1, no: g[0].receptionNumber })
            expect(pick).not.toHaveBeenCalled()
            expect(JSON.stringify(S().sampleLogs)).toBe(before)
        })
        it('축소 확인 → 선택 → 줄어든 멤버는 클라우드에서 지운다', async () => {
            const g = await unlinked(2)
            openEdit(g)
            vi.spyOn(window, 'confirm').mockReturnValue(true)
            const save = vi.fn(async () => true)
            const del = vi.fn(async () => true)
            const prev = window.firestoreDb
            window.firestoreDb = { isEnabled: () => true, save, delete: del }
            try {
                answerWith({ choice: A, confirmed: true })
                await T.soil.submit(S(), { name: '김철수', phone: '010-1234-5678', rows: 1, no: g[0].receptionNumber })
                expect(S().sampleLogs.map((l) => l.id)).toEqual([g[0].id])
                expect(del.mock.calls.map((c) => c[2])).toEqual([String(g[1].id)])
                expect(save.mock.calls.map((c) => c[2])).toEqual([String(g[0].id)])
            } finally { window.firestoreDb = prev }
        })
        it('시료 용량 초과 → 목록을 적용 전으로, 편집 상태 유지', async () => {
            const g = await unlinked(2)
            openEdit(g)
            const before = JSON.stringify(S().sampleLogs)
            answerWith({ choice: A, confirmed: true })
            const real = localStorage.setItem
            vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => {
                if (k === bucketKey()) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' })
                return real.call(localStorage, k, v)
            })
            await T.soil.submit(S(), { name: '김철수', phone: '010-1234-5678', rows: 2, no: g[0].receptionNumber })
            expect(JSON.stringify(S().sampleLogs)).toBe(before)
            expect(S().cancelEditMode).not.toHaveBeenCalled()
            expect(S().validateAndMarkLogs).not.toHaveBeenCalled()
        })
    })
})

// ── SAMPL-1-193 M3: 수질 후보 선택 ─────────────────────────────────
describe('수질 T3 — 후보 선택·대기 중 경쟁·가드', () => {
    const W = () => managers.water
    const A = 'FM-AAAAA-AAAAA'
    const fm = (id, over = {}) => ({ id, basis: 'applicant', name: '김철수', phoneDigits: '01099990000', applicantType: '개인',
        address: '경북 봉화군 봉화읍 내성리 1', aliases: [], mergedInto: null, createdAt: '2027-01-02T00:00:00.000Z', ...over })
    const setMaster = (list) => localStorage.setItem('farmers', JSON.stringify(list))
    const bucketKey = () => W().getStorageKey('2027')
    const bucket = () => JSON.parse(localStorage.getItem(bucketKey()) || '[]')
    const toasts = () => W().showToast.mock.calls.map((c) => c[0])
    const farmersWrites = (spy) => spy.mock.calls.filter(([k]) => k === 'farmers').length
    function deferredPick() {
        let resolve
        const pick = vi.fn(() => new Promise((r) => { resolve = r }))
        window.FarmerCandidatePicker = { pick }
        return { pick, answer: (v) => resolve(v) }
    }
    const answerWith = (v) => { window.FarmerCandidatePicker = { pick: vi.fn(async () => v) } }
    const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }
    const quotaOn = () => {
        const real = localStorage.setItem
        return vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => {
            if (k === bucketKey()) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' })
            return real.call(localStorage, k, v)
        })
    }
    const withCloud = async (fn) => {
        const cloud = { isEnabled: () => true, batchSave: vi.fn(async () => true), delete: vi.fn(async () => true) }
        const prev = window.firestoreDb
        window.firestoreDb = cloud
        try { await fn(cloud) } finally { window.firestoreDb = prev }
    }

    async function submitWhileWaiting(p, inject, answer = { choice: A, confirmed: true }) {
        const d = deferredPick()
        const m = W()
        const run = T.water.submit(m, { name: '김철수', phone: '010-1234-5678', ...p })
        await flush()
        expect(d.pick).toHaveBeenCalledTimes(1)
        const setSpy = vi.spyOn(localStorage, 'setItem')
        inject(m)
        const snapshot = JSON.stringify(m.sampleLogs)
        d.answer(answer)
        await run
        return { m, setSpy, snapshot }
    }
    const expectAborted = ({ m, setSpy, snapshot }, msgPart) => {
        expect(JSON.stringify(m.sampleLogs)).toBe(snapshot)
        expect(farmersWrites(setSpy)).toBe(0)
        expect(setSpy.mock.calls.filter(([k]) => k === bucketKey())).toEqual([])
        expect(master().find((f) => f.id === A).aliases).toEqual([])
        if (msgPart) expect(toasts().some((t) => t.includes(msgPart))).toBe(true)
        expect(m.resetForm).not.toHaveBeenCalled()
    }
    async function unlinked(rows) {
        setMaster([fm(A)])
        const g = await register('water', { phone: '', rows })
        expect(g[0].farmerUnlinked).toEqual({ reason: 'no-key' })
        W().showToast.mockClear()
        W().resetForm.mockClear()
        W().showRegistrationResult.mockClear()
        return g
    }
    const openEdit = (g) => {
        W().editingId = g[0].id
        W().editingGroupIds = g.length > 1 ? g.map((l) => String(l.id)) : []
    }

    describe('신규', () => {
        it('이름만 일치 → 후보 선택 → 모든 행이 그 ID·별칭, 결과 모달은 저장된 레코드로', async () => {
            setMaster([fm(A)])
            answerWith({ choice: A, confirmed: true })
            const rows = await register('water', { rows: 2 })
            expect(rows.map((r) => r.farmerId)).toEqual([A, A])
            expect(master()[0].aliases).toEqual([{ name: '김철수', phoneDigits: '01012345678', until: null }])
            expect(bucket().map((r) => r.farmerId)).toEqual([A, A])
            expect(W().showRegistrationResult.mock.calls[0][0].farmerId).toBe(A)
            expect(W().resetForm).toHaveBeenCalledTimes(1)
        })
        it('돌아가기 → 저장·마스터 무변경, 폼 보존(초기화 없음), 결과 모달 없음', async () => {
            setMaster([fm(A)])
            answerWith({ cancelled: true })
            const rows = await register('water', {})
            expect(rows).toEqual([])
            expect(localStorage.getItem(bucketKey())).toBeNull()
            expect(master()).toHaveLength(1)
            expect(W().form.querySelector('[name="name"]').value).toBe('김철수')
            expect(W().resetForm).not.toHaveBeenCalled()
            expect(W().showRegistrationResult).not.toHaveBeenCalled()
        })
        it('대기 중 연도 전환 → 무쓰기 중단', async () => {
            setMaster([fm(A)])
            expectAborted(await submitWhileWaiting({}, (m) => { m.selectedYear = '2028' }), '연도가 바뀌었습니다')
            W().selectedYear = '2027'
        })
        it('대기 중 다른 접수가 같은 번호로 들어와도 막지 않는다(수질은 번호 중복 검사가 원래 없다)', async () => {
            setMaster([fm(A)])
            const { m } = await submitWhileWaiting({ no: '7' }, (mm) => {
                mm.sampleLogs = [...mm.sampleLogs, { id: 'other', groupId: 'g2', receptionNumber: '7', name: '이영희' }]
            })
            expect(m.sampleLogs.filter((l) => l.receptionNumber === '7')).toHaveLength(2)
        })
        it('시료 용량 초과 → 목록 복원·안내 1회, 폼 보존·결과 모달 없음', async () => {
            setMaster([fm(A)])
            answerWith({ choice: A, confirmed: true })
            quotaOn()
            const rows = await register('water', {})
            expect(rows).toEqual([])
            expect(W().sampleLogs).toEqual([])
            expect(toasts()).toEqual([window.FarmerFormLink.saveFailureNotice(
                { newFarmer: false, aliasAdded: true, aliasFailed: false }, true)])
            expect(W().resetForm).not.toHaveBeenCalled()
            expect(W().showRegistrationResult).not.toHaveBeenCalled()
        })
        it('이중 제출 — 대기 중 submitForm·updateSample 직접 진입 모두 무시, picker 1회·저장 1회, 가드 해제', async () => {
            setMaster([fm(A)])
            const d = deferredPick()
            const p1 = register('water', {})
            await flush()
            await W().submitForm()
            await W().updateSample()
            expect(d.pick).toHaveBeenCalledTimes(1)
            d.answer({ choice: 'new', confirmed: true })
            await p1
            expect(bucket()).toHaveLength(1)
            expect(W()._submitting).toBe(false)
        })
        it('클라우드: 로컬 저장 뒤 batchSave, 삭제 없음', async () => {
            await withCloud(async (cloud) => {
                await register('water', { rows: 2 })
                expect(cloud.batchSave).toHaveBeenCalledTimes(1)
                expect(cloud.delete).not.toHaveBeenCalled()
            })
        })
    })

    describe('Q-c — 구분 빈 마스터(토양에서 생성)', () => {
        it('토양에서 만든 농가가 수질에 오면 접수마다 「구분 모름」 모달, 기본 = 그 농가, Enter → 같은 ID·표시 없음', async () => {
            const [s] = await register('soil', {})
            answerWith({ choice: s.farmerId, confirmed: true })
            const [w1] = await register('water', { no: '10' })
            const [w2] = await register('water', { no: '20' })
            expect(window.FarmerCandidatePicker.pick).toHaveBeenCalledTimes(2)
            const ev = window.FarmerCandidatePicker.pick.mock.calls[0][0].current
            expect(ev.reason).toBe('applicant-type-unknown')
            expect(ev.autoId).toBe(s.farmerId)
            expect([w1.farmerId, w2.farmerId]).toEqual([s.farmerId, s.farmerId])
            expect(w1.farmerReview).toBeUndefined()
        })
        it('Esc → 같은 ID + 확인 표시', async () => {
            const [s] = await register('soil', {})
            const [w] = await register('water', { no: '10' })
            expect(w.farmerId).toBe(s.farmerId)
            expect(w.farmerReview?.reasons).toEqual(['applicant-type-unknown'])
        })
        it('수질에서 만든 농가끼리는 모달 없음', async () => {
            const [a] = await register('water', {})
            const [b] = await register('water', { no: '30' })
            expect(window.FarmerCandidatePicker.pick).not.toHaveBeenCalled()
            expect(b.farmerId).toBe(a.farmerId)
        })
    })

    describe('수정(단건·그룹)', () => {
        it('그룹: 대기 중 목록을 건드리지 않는다(초안은 목록 밖) → 한 번 적용, id·createdAt 보존', async () => {
            const g = await unlinked(2)
            openEdit(g)
            const before = JSON.stringify(W().sampleLogs)
            let during
            const { m } = await submitWhileWaiting({ rows: 2 }, (mm) => { during = JSON.stringify(mm.sampleLogs) })
            expect(during).toBe(before)
            expect(m.sampleLogs.map((l) => l.id).sort()).toEqual(g.map((l) => l.id).sort())
            for (const l of m.sampleLogs) expect(l.farmerId).toBe(A)
            expect(m.sampleLogs.map((l) => l.createdAt)).toEqual(g.map((l) => l.createdAt))
            expect(bucket().map((l) => l.farmerId)).toEqual([A, A])
            expect(m.editingId).toBeNull()
        })
        it.each([
            ['멤버 삭제', (g) => (m) => { m.sampleLogs = m.sampleLogs.filter((l) => l.id !== g[1].id) }, '다른 곳에서 이 접수가 바뀌었습니다'],
            ['같은 ID 내용 변경', (g) => (m) => { m.sampleLogs = m.sampleLogs.map((l) => (l.id === g[1].id ? { ...l, sampleNote: '다른 창' } : l)) }, '다른 곳에서 이 접수가 바뀌었습니다'],
            ['같은 그룹 멤버 증가', (g) => (m) => { m.sampleLogs = [...m.sampleLogs, { ...g[0], id: 'other-window' }] }, '다른 곳에서 이 접수가 바뀌었습니다'],
            ['연도 전환', () => (m) => { m.selectedYear = '2028' }, '연도가 바뀌었습니다']
        ])('그룹 대기 중 %s → 무쓰기 중단, 편집 유지', async (_, make, msg) => {
            const g = await unlinked(2)
            openEdit(g)
            const r = await submitWhileWaiting({ rows: 2 }, make(g))
            expectAborted(r, msg)
            expect(r.m.editingId).toBe(g[0].id)
            W().selectedYear = '2027'
        })
        it('수정 대기 중 updateSample 직접 진입은 가드에 막힌다 — picker 1회·적용 1회', async () => {
            const g = await unlinked(2)
            openEdit(g)
            const d = deferredPick()
            const run = T.water.submit(W(), { name: '김철수', phone: '010-1234-5678', rows: 2 })
            await flush()
            await W().updateSample()
            expect(d.pick).toHaveBeenCalledTimes(1)
            d.answer({ choice: A, confirmed: true })
            await run
            expect(W().sampleLogs.map((l) => l.id).sort()).toEqual(g.map((l) => l.id).sort())
            expect(W()._submitting).toBe(false)
        })
        it('단건(1행 그룹) 대기 중 같은 그룹 행 증가 → 중단(F1)', async () => {
            const [g] = await unlinked(1)
            openEdit([g])
            expectAborted(await submitWhileWaiting({}, (m) => { m.sampleLogs = [...m.sampleLogs, { ...g, id: 'other-window' }] }),
                '다른 곳에서 이 접수가 바뀌었습니다')
        })
        it('단건 대상 삭제 → 편집 대상 사라짐 안내', async () => {
            const [g] = await unlinked(1)
            openEdit([g])
            expectAborted(await submitWhileWaiting({}, (m) => { m.sampleLogs = [] }),
                window.BaseSampleManager.EDIT_TARGET_MISSING_MESSAGE)
        })
        it('앞쪽 다른 행이 지워져도 대상은 ID로 찾아 바르게 적용', async () => {
            const other = await register('water', { name: '이영희', phone: '010-3333-4444', no: '5' })
            const g = await unlinked(2)
            openEdit(g)
            const { m } = await submitWhileWaiting({ rows: 2 }, (mm) => { mm.sampleLogs = mm.sampleLogs.filter((l) => l.id !== other[0].id) })
            expect(m.sampleLogs.map((l) => l.id).sort()).toEqual(g.map((l) => l.id).sort())
            for (const l of m.sampleLogs) expect(l.farmerId).toBe(A)
        })
        it('경계: 편집을 연 뒤(제출 전) 같은 그룹에 붙은 행은 막지 않고 그대로 둔다', async () => {
            const [g] = await unlinked(1)
            openEdit([g])
            W().sampleLogs.push({ ...g, id: 'joined-before-submit' })
            answerWith({ choice: A, confirmed: true })
            await T.water.submit(W(), { name: '김철수', phone: '010-1234-5678' })
            expect(W().sampleLogs.find((l) => l.id === g.id).farmerId).toBe(A)
            expect(W().sampleLogs.find((l) => l.id === 'joined-before-submit').farmerId).toBeUndefined()
            expect(W().editingId).toBeNull()
        })
        it('groupId 없는 옛 단건은 집합 검사 대상이 아니다(경계)', async () => {
            const [g] = await unlinked(1)
            const legacy = { ...g }
            delete legacy.groupId
            W().sampleLogs = [legacy]
            openEdit([legacy])
            const { m } = await submitWhileWaiting({}, (mm) => { mm.sampleLogs = [...mm.sampleLogs, { ...legacy, id: 'unrelated' }] })
            expect(m.sampleLogs.find((l) => l.id === legacy.id).farmerId).toBe(A)
        })
        it('돌아가기 → 원본·저장소 그대로, 편집 상태 유지', async () => {
            const g = await unlinked(2)
            openEdit(g)
            const before = JSON.stringify(W().sampleLogs)
            const stored = localStorage.getItem(bucketKey())
            answerWith({ cancelled: true })
            await T.water.submit(W(), { name: '김철수', phone: '010-1234-5678', rows: 2 })
            expect(JSON.stringify(W().sampleLogs)).toBe(before)
            expect(localStorage.getItem(bucketKey())).toBe(stored)
            expect(W().editingId).toBe(g[0].id)
            expect(W().resetForm).not.toHaveBeenCalled()
        })
        it('축소(2→1) → 선택 → 줄어든 멤버만 클라우드 삭제', async () => {
            const g = await unlinked(2)
            openEdit(g)
            await withCloud(async (cloud) => {
                answerWith({ choice: A, confirmed: true })
                await T.water.submit(W(), { name: '김철수', phone: '010-1234-5678', rows: 1 })
                const kept = [...g].sort((a, b) => (parseInt(a.receptionNumber, 10) || 0) - (parseInt(b.receptionNumber, 10) || 0))
                expect(W().sampleLogs.map((l) => l.id)).toEqual([kept[0].id])
                expect(cloud.delete.mock.calls.map((c) => c[2])).toEqual([String(kept[1].id)])
            })
        })
        it('시료 용량 초과 → 목록을 적용 전으로, 편집 유지', async () => {
            const g = await unlinked(2)
            openEdit(g)
            const before = JSON.stringify(W().sampleLogs)
            answerWith({ choice: A, confirmed: true })
            quotaOn()
            await T.water.submit(W(), { name: '김철수', phone: '010-1234-5678', rows: 2 })
            expect(JSON.stringify(W().sampleLogs)).toBe(before)
            expect(W().editingId).toBe(g[0].id)
            expect(W().resetForm).not.toHaveBeenCalled()
        })
        it('키 불변 수정(이미 연결) → 모달 없음', async () => {
            const g = await register('water', { rows: 2 })
            openEdit(g)
            const pick = vi.fn()
            window.FarmerCandidatePicker = { pick }
            await T.water.submit(W(), { name: '김철수', phone: '010-1234-5678', rows: 2 })
            expect(pick).not.toHaveBeenCalled()
            expect(W().sampleLogs.map((l) => l.farmerId)).toEqual(g.map((l) => l.farmerId))
        })
    })
})

// ── SAMPL-1-193 M4: 퇴비 후보 선택 ─────────────────────────────────
describe('퇴비 T3 — 원본 사본·후보 선택·대기 중 경쟁·가드', () => {
    const C = () => managers.compost
    const A = 'FM-AAAAA-AAAAA'
    const fm = (id, over = {}) => ({ id, basis: 'applicant', name: '김철수', phoneDigits: '01099990000', applicantType: '개인',
        address: '경북 봉화군 봉화읍 내성리 1', aliases: [], mergedInto: null, createdAt: '2027-01-02T00:00:00.000Z', ...over })
    const setMaster = (list) => localStorage.setItem('farmers', JSON.stringify(list))
    const bucketKey = () => C().getStorageKey('2027')
    const bucket = () => JSON.parse(localStorage.getItem(bucketKey()) || '[]')
    const toasts = () => C().showToast.mock.calls.map((c) => c[0])
    const farmersWrites = (spy) => spy.mock.calls.filter(([k]) => k === 'farmers').length
    function deferredPick() {
        let resolve
        const pick = vi.fn(() => new Promise((r) => { resolve = r }))
        window.FarmerCandidatePicker = { pick }
        return { pick, answer: (v) => resolve(v) }
    }
    const answerWith = (v) => { window.FarmerCandidatePicker = { pick: vi.fn(async () => v) } }
    const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }
    const quotaOn = () => {
        const real = localStorage.setItem
        return vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => {
            if (k === bucketKey()) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' })
            return real.call(localStorage, k, v)
        })
    }
    beforeEach(() => { C().animalTypeOtherInput = { value: '' } })

    async function submitWhileWaiting(p, inject, answer = { choice: A, confirmed: true }) {
        const d = deferredPick()
        const m = C()
        const run = T.compost.submit(m, { name: '김철수', phone: '010-1234-5678', ...p })
        await flush()
        expect(d.pick).toHaveBeenCalledTimes(1)
        const setSpy = vi.spyOn(localStorage, 'setItem')
        inject(m)
        const snapshot = JSON.stringify(m.sampleLogs)
        d.answer(answer)
        await run
        return { m, setSpy, snapshot }
    }
    const expectAborted = ({ m, setSpy, snapshot }, msgPart) => {
        expect(JSON.stringify(m.sampleLogs)).toBe(snapshot)
        expect(farmersWrites(setSpy)).toBe(0)
        expect(setSpy.mock.calls.filter(([k]) => k === bucketKey())).toEqual([])
        expect(master().find((f) => f.id === A).aliases).toEqual([])
        if (msgPart) expect(toasts().some((t) => t.includes(msgPart))).toBe(true)
        expect(m.resetForm).not.toHaveBeenCalled()
    }
    async function unlinked() {
        setMaster([fm(A)])
        const [r] = await register('compost', { phone: '' })
        expect(r.farmerUnlinked).toEqual({ reason: 'no-key' })
        C().showToast.mockClear()
        C().resetForm.mockClear()
        C().showRegistrationResult.mockClear()
        C().editingId = r.id
        return r
    }

    describe('신규', () => {
        it('이름만 일치 → 후보 선택 → 그 ID·별칭, 결과 모달은 연결된 레코드', async () => {
            setMaster([fm(A)])
            answerWith({ choice: A, confirmed: true })
            const [r] = await register('compost', {})
            expect(r.farmerId).toBe(A)
            expect(master()[0].aliases).toEqual([{ name: '김철수', phoneDigits: '01012345678', until: null }])
            expect(bucket()[0].farmerId).toBe(A)
            expect(C().showRegistrationResult.mock.calls[0][0].farmerId).toBe(A)
            expect(C().resetForm).toHaveBeenCalledTimes(1)
        })
        it('돌아가기 → 저장·마스터 무변경, 폼 보존, 결과 모달 없음', async () => {
            setMaster([fm(A)])
            answerWith({ cancelled: true })
            expect(await register('compost', {})).toEqual([])
            expect(localStorage.getItem(bucketKey())).toBeNull()
            expect(master()).toHaveLength(1)
            expect(C().form.querySelector('[name="name"]').value).toBe('김철수')
            expect(C().resetForm).not.toHaveBeenCalled()
            expect(C().showRegistrationResult).not.toHaveBeenCalled()
        })
        it('대기 중 연도 전환 → 무쓰기 중단', async () => {
            setMaster([fm(A)])
            expectAborted(await submitWhileWaiting({}, (m) => { m.selectedYear = '2028' }), '연도가 바뀌었습니다')
            C().selectedYear = '2027'
        })
        it('대기 중 같은 번호 접수가 들어와도 막지 않는다(퇴비는 번호 중복 검사가 원래 없다)', async () => {
            setMaster([fm(A)])
            const { m } = await submitWhileWaiting({ no: '7' }, (mm) => {
                mm.sampleLogs = [...mm.sampleLogs, { id: 'other', receptionNumber: '7', name: '이영희' }]
            })
            expect(m.sampleLogs.filter((l) => l.receptionNumber === '7')).toHaveLength(2)
        })
        it('시료 용량 초과 → 목록 복원·안내 1회, 폼 보존·결과 모달 없음', async () => {
            setMaster([fm(A)])
            answerWith({ choice: A, confirmed: true })
            quotaOn()
            expect(await register('compost', {})).toEqual([])
            expect(C().sampleLogs).toEqual([])
            expect(toasts()).toEqual([window.FarmerFormLink.saveFailureNotice(
                { newFarmer: false, aliasAdded: true, aliasFailed: false }, true)])
            expect(C().resetForm).not.toHaveBeenCalled()
            expect(C().showRegistrationResult).not.toHaveBeenCalled()
        })
        it('이중 제출 — 대기 중 다시 눌러도 picker 1회·저장 1회, 가드 해제', async () => {
            setMaster([fm(A)])
            const d = deferredPick()
            const p1 = register('compost', {})
            await flush()
            await C().submitForm()
            expect(d.pick).toHaveBeenCalledTimes(1)
            d.answer({ choice: 'new', confirmed: true })
            await p1
            expect(bucket()).toHaveLength(1)
            expect(C()._submitting).toBe(false)
        })
    })

    describe('Q-c — 구분 빈 마스터(토양에서 생성)', () => {
        it('토양에서 만든 농가가 퇴비에 오면 접수마다 「구분 모름」 모달, 기본 = 그 농가', async () => {
            managers.soil.landClass1Select = { value: '논' }
            const [s] = await register('soil', {})
            answerWith({ choice: s.farmerId, confirmed: true })
            const [c1] = await register('compost', { no: '10' })
            const [c2] = await register('compost', { no: '20' })
            expect(window.FarmerCandidatePicker.pick).toHaveBeenCalledTimes(2)
            const ev = window.FarmerCandidatePicker.pick.mock.calls[0][0].current
            expect(ev.reason).toBe('applicant-type-unknown')
            expect(ev.autoId).toBe(s.farmerId)
            expect([c1.farmerId, c2.farmerId]).toEqual([s.farmerId, s.farmerId])
            expect(c1.farmerReview).toBeUndefined()
        })
        it('퇴비에서 만든 농가끼리는 모달 없음', async () => {
            const [a] = await register('compost', {})
            const [b] = await register('compost', { no: '30' })
            expect(window.FarmerCandidatePicker.pick).not.toHaveBeenCalled()
            expect(b.farmerId).toBe(a.farmerId)
        })
    })

    describe('수정 — 원본 사본', () => {
        it('대기 중 원본 객체·목록·저장소가 그대로다 → 선택 후 그 자리만 교체', async () => {
            const r = await unlinked()
            const original = C().sampleLogs.find((l) => l.id === r.id)
            const beforeObj = JSON.stringify(original)
            const stored = localStorage.getItem(bucketKey())
            let during
            const { m } = await submitWhileWaiting({ farm: '새농장' }, (mm) => {
                during = { obj: JSON.stringify(original), same: mm.sampleLogs[0] === original, stored: localStorage.getItem(bucketKey()) }
            })
            expect(during).toEqual({ obj: beforeObj, same: true, stored })
            const saved = m.sampleLogs.find((l) => l.id === r.id)
            expect(saved.farmerId).toBe(A)
            expect(saved.phoneNumber).toBe('010-1234-5678')
            expect(saved).not.toBe(original)
            expect(JSON.stringify(original)).toBe(beforeObj)
            expect(m.editingId).toBeNull()
        })
        it('돌아가기 → 원본 객체·저장소 그대로, 편집 유지', async () => {
            const r = await unlinked()
            const original = C().sampleLogs.find((l) => l.id === r.id)
            const beforeObj = JSON.stringify(original)
            const stored = localStorage.getItem(bucketKey())
            answerWith({ cancelled: true })
            await T.compost.submit(C(), { name: '김철수', phone: '010-1234-5678' })
            expect(JSON.stringify(original)).toBe(beforeObj)
            expect(C().sampleLogs[0]).toBe(original)
            expect(localStorage.getItem(bucketKey())).toBe(stored)
            expect(C().editingId).toBe(r.id)
            expect(C().resetForm).not.toHaveBeenCalled()
        })
        it('대상 내용 변경 → 중단, 편집 유지', async () => {
            const r = await unlinked()
            expectAborted(await submitWhileWaiting({}, (m) => { m.sampleLogs = m.sampleLogs.map((l) => ({ ...l, note: '다른 창' })) }),
                '다른 곳에서 이 접수가 바뀌었습니다')
            expect(C().editingId).toBe(r.id)
        })
        it('대상 삭제 → 편집 대상 사라짐 안내', async () => {
            await unlinked()
            expectAborted(await submitWhileWaiting({}, (m) => { m.sampleLogs = [] }),
                window.BaseSampleManager.EDIT_TARGET_MISSING_MESSAGE)
        })
        it('연도 전환 → 중단', async () => {
            await unlinked()
            expectAborted(await submitWhileWaiting({}, (m) => { m.selectedYear = '2028' }), '연도가 바뀌었습니다')
            C().selectedYear = '2027'
        })
        it('앞쪽 다른 행이 지워져도 ID로 찾아 그 행만 교체', async () => {
            const other = await register('compost', { name: '이영희', phone: '010-3333-4444', no: '5' })
            const r = await unlinked()
            const { m } = await submitWhileWaiting({}, (mm) => { mm.sampleLogs = mm.sampleLogs.filter((l) => l.id !== other[0].id) })
            expect(m.sampleLogs.map((l) => l.id)).toEqual([r.id])
            expect(m.sampleLogs[0].farmerId).toBe(A)
        })
        it('동기화가 같은 내용의 새 객체로 바꿔 놓아도 ID로 찾아 교체(중복·누락 없음)', async () => {
            const r = await unlinked()
            const { m } = await submitWhileWaiting({}, (mm) => { mm.sampleLogs = mm.sampleLogs.map((l) => ({ ...l })) })
            expect(m.sampleLogs).toHaveLength(1)
            expect(m.sampleLogs[0].id).toBe(r.id)
            expect(m.sampleLogs[0].farmerId).toBe(A)
            expect(bucket()[0].farmerId).toBe(A)
        })
        it('시료 용량 초과 → 원본 객체가 목록에 그대로, 편집 유지', async () => {
            const r = await unlinked()
            const original = C().sampleLogs.find((l) => l.id === r.id)
            const beforeObj = JSON.stringify(original)
            answerWith({ choice: A, confirmed: true })
            quotaOn()
            await T.compost.submit(C(), { name: '김철수', phone: '010-1234-5678' })
            expect(C().sampleLogs.find((l) => l.id === r.id)).toBe(original)
            expect(JSON.stringify(original)).toBe(beforeObj)
            expect(C().editingId).toBe(r.id)
            expect(C().resetForm).not.toHaveBeenCalled()
        })
        it('키 불변 수정(이미 연결) → 모달 없음, 폼 값 반영', async () => {
            const [r] = await register('compost', {})
            C().editingId = r.id
            const pick = vi.fn()
            window.FarmerCandidatePicker = { pick }
            await T.compost.submit(C(), { name: '김철수', phone: '010-1234-5678', farm: '바뀐농장' })
            expect(pick).not.toHaveBeenCalled()
            const saved = C().sampleLogs.find((l) => l.id === r.id)
            expect(saved.farmerId).toBe(r.farmerId)
            expect(saved.farmName).toBe('바뀐농장')
            expect(bucket()[0].farmName).toBe('바뀐농장')
        })
    })
})

describe('중금속 T3 — 원본 사본·snap.mode·후보 선택·대기 중 경쟁·가드', () => {
    const H = () => managers.heavyMetal
    const A = 'FM-AAAAA-AAAAA'
    const fm = (id, over = {}) => ({ id, basis: 'applicant', name: '김철수', phoneDigits: '01099990000', applicantType: '개인',
        address: '경북 봉화군 봉화읍 내성리 1', aliases: [], mergedInto: null, createdAt: '2027-01-02T00:00:00.000Z', ...over })
    const setMaster = (list) => localStorage.setItem('farmers', JSON.stringify(list))
    const bucketKey = () => H().getStorageKey('2027')
    const bucket = () => JSON.parse(localStorage.getItem(bucketKey()) || '[]')
    // 검증·성공 안내는 window.showToast, 저장 중단·실패 안내는 this.showToast로 나간다
    const toasts = () => [...window.showToast.mock.calls, ...H().showToast.mock.calls].map((c) => c[0])
    const farmersWrites = (spy) => spy.mock.calls.filter(([k]) => k === 'farmers').length
    function deferredPick() {
        let resolve
        const pick = vi.fn(() => new Promise((r) => { resolve = r }))
        window.FarmerCandidatePicker = { pick }
        return { pick, answer: (v) => resolve(v) }
    }
    const answerWith = (v) => { window.FarmerCandidatePicker = { pick: vi.fn(async () => v) } }
    const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }
    const quotaOn = () => {
        const real = localStorage.setItem
        return vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => {
            if (k === bucketKey()) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' })
            return real.call(localStorage, k, v)
        })
    }

    async function submitWhileWaiting(p, inject, answer = { choice: A, confirmed: true }) {
        const d = deferredPick()
        const m = H()
        const run = T.heavyMetal.submit(m, { name: '김철수', phone: '010-1234-5678', ...p })
        await flush()
        expect(d.pick).toHaveBeenCalledTimes(1)
        const setSpy = vi.spyOn(localStorage, 'setItem')
        inject(m)
        const snapshot = JSON.stringify(m.sampleLogs)
        d.answer(answer)
        await run
        return { m, setSpy, snapshot }
    }
    const expectAborted = ({ m, setSpy, snapshot }, msgPart) => {
        expect(JSON.stringify(m.sampleLogs)).toBe(snapshot)
        expect(farmersWrites(setSpy)).toBe(0)
        expect(setSpy.mock.calls.filter(([k]) => k === bucketKey())).toEqual([])
        expect(master().find((f) => f.id === A).aliases).toEqual([])
        if (msgPart) expect(toasts().some((t) => t.includes(msgPart))).toBe(true)
        expect(m.resetForm).not.toHaveBeenCalled()
    }
    // 폼 검증은 연락처를 요구하므로 연락처 없는 레코드는 엑셀 가져오기 등 폼 밖에서만 생긴다
    function unlinked(id = 'hm-1') {
        setMaster([fm(A)])
        const r = { id, receptionNumber: '1', date: '2027-01-05', name: '김철수', phoneNumber: '', applicantType: '개인',
            samplingLocation: '밭', cropName: '사과', samplingDate: '2027-01-04', analysisItems: ['Cd'], purpose: '일반',
            isComplete: false, mailDate: '2027-02-01', testResult: '적합', farmerUnlinked: { reason: 'no-key' },
            createdAt: '2027-01-05T00:00:00.000Z', updatedAt: '2027-01-05T00:00:00.000Z' }
        H().sampleLogs = [...H().sampleLogs, r]
        H().saveLogsLocal()
        H().editingId = id
        return r
    }

    describe('신규', () => {
        it('이름만 일치 → 후보 선택 → 그 ID·별칭, 결과 모달은 연결된 레코드', async () => {
            setMaster([fm(A)])
            answerWith({ choice: A, confirmed: true })
            const [r] = await register('heavyMetal', {})
            expect(r.farmerId).toBe(A)
            expect(master()[0].aliases).toEqual([{ name: '김철수', phoneDigits: '01012345678', until: null }])
            expect(bucket()[0].farmerId).toBe(A)
            expect(H().showRegistrationResult.mock.calls[0][0].farmerId).toBe(A)
            expect(toasts()).toContain('접수가 등록되었습니다.')
            expect(H().resetForm).toHaveBeenCalledTimes(1)
        })
        it('돌아가기 → 저장·마스터 무변경, 폼 보존, 결과 모달 없음', async () => {
            setMaster([fm(A)])
            answerWith({ cancelled: true })
            expect(await register('heavyMetal', {})).toEqual([])
            expect(localStorage.getItem(bucketKey())).toBeNull()
            expect(master()).toHaveLength(1)
            expect(H().form.querySelector('[name="name"]').value).toBe('김철수')
            expect(H().resetForm).not.toHaveBeenCalled()
            expect(H().showRegistrationResult).not.toHaveBeenCalled()
        })
        it('입력 검증 실패는 첫 await 앞에서 끝난다 — picker·저장 없음', async () => {
            setMaster([fm(A)])
            const pick = vi.fn()
            window.FarmerCandidatePicker = { pick }
            await T.heavyMetal.submit(H(), { name: '김철수', phone: '' })
            expect(pick).not.toHaveBeenCalled()
            expect(toasts()).toEqual(['연락처를 입력해주세요.'])
            expect(localStorage.getItem(bucketKey())).toBeNull()
            expect(H()._submitting).toBe(false)
        })
        it('대기 중 연도 전환 → 무쓰기 중단', async () => {
            setMaster([fm(A)])
            expectAborted(await submitWhileWaiting({}, (m) => { m.selectedYear = '2028' }), '연도가 바뀌었습니다')
            H().selectedYear = '2027'
        })
        it('대기 중 같은 번호 접수가 들어와도 막지 않는다(중금속은 번호 중복 검사가 원래 없다)', async () => {
            setMaster([fm(A)])
            const { m } = await submitWhileWaiting({ no: '7' }, (mm) => {
                mm.sampleLogs = [...mm.sampleLogs, { id: 'other', receptionNumber: '7', name: '이영희' }]
            })
            expect(m.sampleLogs.filter((l) => l.receptionNumber === '7')).toHaveLength(2)
        })
        it('대기 중 다른 접수를 편집하기 시작해도 신규로 추가한다(snap.mode) — 그 접수를 덮지 않는다', async () => {
            setMaster([fm(A)])
            const [other] = await register('heavyMetal', { name: '이영희', phone: '010-3333-4444', no: '5' })
            const otherJson = JSON.stringify(other)
            H().resetForm.mockClear()
            const { m } = await submitWhileWaiting({ no: '6' }, (mm) => { mm.editingId = other.id })
            expect(m.sampleLogs).toHaveLength(2)
            expect(JSON.stringify(m.sampleLogs.find((l) => l.id === other.id))).toBe(otherJson)
            expect(m.sampleLogs.find((l) => l.id !== other.id).farmerId).toBe(A)
            expect(m.showRegistrationResult).toHaveBeenCalledTimes(2)
        })
        it('시료 용량 초과 → 목록 복원·안내 1회, 폼 보존·결과 모달 없음', async () => {
            setMaster([fm(A)])
            answerWith({ choice: A, confirmed: true })
            quotaOn()
            expect(await register('heavyMetal', {})).toEqual([])
            expect(H().sampleLogs).toEqual([])
            expect(toasts()).toEqual([window.FarmerFormLink.saveFailureNotice(
                { newFarmer: false, aliasAdded: true, aliasFailed: false }, true)])
            expect(H().resetForm).not.toHaveBeenCalled()
            expect(H().showRegistrationResult).not.toHaveBeenCalled()
        })
        it('이중 제출 — 대기 중 다시 눌러도 picker 1회·저장 1회, 가드 해제', async () => {
            setMaster([fm(A)])
            const d = deferredPick()
            const p1 = register('heavyMetal', {})
            await flush()
            await H().submitForm()
            expect(d.pick).toHaveBeenCalledTimes(1)
            d.answer({ choice: 'new', confirmed: true })
            await p1
            expect(bucket()).toHaveLength(1)
            expect(H()._submitting).toBe(false)
        })
    })

    describe('nav 제출 버튼 — 오류 경계', () => {
        it('submitForm이 거부되면 오류 안내 1회, 처리되지 않은 거부 없음', async () => {
            document.body.innerHTML = '<button id="navSubmitBtn"></button>'
            H().cacheElements()
            // nav 버튼 배선은 함수 앞부분에 있다. 뒤쪽의 화면 의존(주소 자동완성·엑셀 등)은 시험 환경에서 던지므로 삼킨다
            try { H().setupTypeSpecificEvents() } catch { /* 위 주석 */ }
            H().submitForm = vi.fn(() => Promise.reject(new Error('boom')))
            const err = vi.spyOn(console, 'error').mockImplementation(() => {})
            const prevLogger = window.logger
            window.logger = undefined
            document.getElementById('navSubmitBtn').click()
            await flush()
            window.logger = prevLogger
            expect(H().submitForm).toHaveBeenCalledTimes(1)
            expect(toasts()).toEqual(['저장 중 오류가 발생했습니다. 다시 시도해 주세요.'])
            expect(err).toHaveBeenCalled()
            delete H().submitForm
        })
    })

    describe('실제 DOM 배선 — nav가 유일한 제출 버튼: initUI가 속성에 붙이고, 대기 중 disabled·닫힌 뒤 포커스', () => {
        let realPicker
        beforeAll(async () => {
            // 다른 describe가 이미 import했을 수 있다 — 모듈을 다시 실행해 진짜 picker를 잡는다
            vi.resetModules()
            await import('../../src/shared/farmer-candidate-picker.js')
            realPicker = window.FarmerCandidatePicker
        })
        const dialog = () => document.querySelector('[role="dialog"]')
        async function openViaNav() {
            const m = H()
            const { purpose, ...common } = COMMON
            setForm(m, { ...common, name: '김철수', phoneNumber: '010-1234-5678', applicantType: '개인',
                receptionNumber: '1', samplingLocation: '밭', cropName: '사과', samplingDate: '2027-01-04',
                treeAge: '', sampleCount: '1' },
            '<input type="checkbox" name="analysisItems" value="Cd" checked><input type="radio" name="purpose" value="일반" checked>')
            m.form.id = 'sampleForm'
            // 실제 index.html처럼 폼 밖 nav, 폼 안에는 submit 버튼이 없다
            document.body.insertAdjacentHTML('beforeend', '<button type="button" id="navSubmitBtn">접수</button>')
            try { m.initUI() } catch { /* 목록·페이지네이션 DOM은 없다 — cacheElements는 첫 줄에서 끝났다 */ }
            try { m.setupTypeSpecificEvents() } catch { /* nav 배선 뒤쪽의 화면 의존 */ }
            expect(m.form.querySelectorAll('button[type="submit"]')).toHaveLength(0)
            const nav = document.getElementById('navSubmitBtn')
            expect(m.navSubmitBtn).toBe(nav)
            window.FarmerCandidatePicker = { pick: (ev, ctx) => realPicker.pick(ev, { ...ctx, readRecords: () => [] }) }
            const save = vi.spyOn(m, 'commitFarmerSave')
            nav.focus()
            nav.click()
            await flush()
            expect(dialog()).not.toBeNull()
            expect(nav.disabled).toBe(true)
            nav.click() // disabled 버튼은 클릭이 가지 않고, 가더라도 가드가 막는다
            await flush()
            return { m, nav, save }
        }
        it.each([
            ['후보 선택 저장', () => {
                dialog().querySelector(`input[type="radio"][value="${A}"]`).click()
                dialog().querySelector('.btn-confirm').click()
            }, 1],
            ['돌아가기', () => dialog().querySelector('.btn-cancel').click(), 0],
            ['Esc', () => dialog().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), 1]
        ])('%s → 버튼 다시 활성, 포커스가 nav 제출 버튼으로', async (_, act, commits) => {
            setMaster([fm(A)])
            const { m, nav, save } = await openViaNav()
            act()
            for (let i = 0; i < 5 && m._submitting; i++) await flush()
            expect(m._submitting).toBe(false)
            expect(dialog()).toBeNull()
            expect(save).toHaveBeenCalledTimes(commits)
            expect(nav.disabled).toBe(false)
            expect(document.activeElement).toBe(nav)
        })
    })

    describe('Q-c — 구분 빈 마스터(토양에서 생성)', () => {
        it('토양에서 만든 농가가 중금속에 오면 접수마다 「구분 모름」 모달, 기본 = 그 농가', async () => {
            managers.soil.landClass1Select = { value: '논' }
            const [s] = await register('soil', {})
            answerWith({ choice: s.farmerId, confirmed: true })
            const [h1] = await register('heavyMetal', { no: '10' })
            const [h2] = await register('heavyMetal', { no: '20' })
            expect(window.FarmerCandidatePicker.pick).toHaveBeenCalledTimes(2)
            const ev = window.FarmerCandidatePicker.pick.mock.calls[0][0].current
            expect(ev.reason).toBe('applicant-type-unknown')
            expect(ev.autoId).toBe(s.farmerId)
            expect([h1.farmerId, h2.farmerId]).toEqual([s.farmerId, s.farmerId])
            expect(h1.farmerReview).toBeUndefined()
        })
        it('중금속에서 만든 농가끼리는 모달 없음', async () => {
            const [a] = await register('heavyMetal', {})
            const [b] = await register('heavyMetal', { no: '30' })
            expect(window.FarmerCandidatePicker.pick).not.toHaveBeenCalled()
            expect(b.farmerId).toBe(a.farmerId)
        })
    })

    describe('수정 — 원본 사본·폼 밖 필드 보존', () => {
        it('대기 중 원본 객체·목록·저장소가 그대로다 → 선택 후 그 자리만 교체, 폼 밖 필드 보존', async () => {
            const r = unlinked()
            const original = H().sampleLogs.find((l) => l.id === r.id)
            const beforeObj = JSON.stringify(original)
            const stored = localStorage.getItem(bucketKey())
            let during
            const { m } = await submitWhileWaiting({}, (mm) => {
                during = { obj: JSON.stringify(original), same: mm.sampleLogs[0] === original, stored: localStorage.getItem(bucketKey()) }
            })
            expect(during).toEqual({ obj: beforeObj, same: true, stored })
            const saved = m.sampleLogs.find((l) => l.id === r.id)
            expect(saved.farmerId).toBe(A)
            expect(saved.phoneNumber).toBe('010-1234-5678')
            expect([saved.mailDate, saved.testResult, saved.createdAt]).toEqual(['2027-02-01', '적합', r.createdAt])
            expect(saved).not.toBe(original)
            expect(JSON.stringify(original)).toBe(beforeObj)
            expect(m.editingId).toBeNull()
            expect(toasts()).toContain('접수 정보가 수정되었습니다.')
            expect(m.showRegistrationResult).not.toHaveBeenCalled()
        })
        it('대기 중 편집이 풀려도(editingId=null) 수정으로 저장한다(snap.mode) — 새 행 없음', async () => {
            const r = unlinked()
            const { m } = await submitWhileWaiting({}, (mm) => { mm.editingId = null })
            expect(m.sampleLogs).toHaveLength(1)
            expect(m.sampleLogs[0].id).toBe(r.id)
            expect(m.sampleLogs[0].farmerId).toBe(A)
            expect(m.showRegistrationResult).not.toHaveBeenCalled()
        })
        it('돌아가기 → 원본 객체·저장소 그대로, 편집 유지', async () => {
            const r = unlinked()
            const original = H().sampleLogs.find((l) => l.id === r.id)
            const beforeObj = JSON.stringify(original)
            const stored = localStorage.getItem(bucketKey())
            answerWith({ cancelled: true })
            await T.heavyMetal.submit(H(), { name: '김철수', phone: '010-1234-5678' })
            expect(JSON.stringify(original)).toBe(beforeObj)
            expect(H().sampleLogs[0]).toBe(original)
            expect(localStorage.getItem(bucketKey())).toBe(stored)
            expect(H().editingId).toBe(r.id)
            expect(H().resetForm).not.toHaveBeenCalled()
        })
        it('대상 내용 변경 → 중단, 편집 유지', async () => {
            const r = unlinked()
            expectAborted(await submitWhileWaiting({}, (m) => { m.sampleLogs = m.sampleLogs.map((l) => ({ ...l, note: '다른 창' })) }),
                '다른 곳에서 이 접수가 바뀌었습니다')
            expect(H().editingId).toBe(r.id)
        })
        it('대상 삭제 → 편집 대상 사라짐 안내', async () => {
            unlinked()
            expectAborted(await submitWhileWaiting({}, (m) => { m.sampleLogs = [] }),
                window.BaseSampleManager.EDIT_TARGET_MISSING_MESSAGE)
        })
        it('연도 전환 → 중단', async () => {
            unlinked()
            expectAborted(await submitWhileWaiting({}, (m) => { m.selectedYear = '2028' }), '연도가 바뀌었습니다')
            H().selectedYear = '2027'
        })
        it('앞쪽 다른 행이 지워져도 ID로 찾아 그 행만 교체', async () => {
            const [other] = await register('heavyMetal', { name: '이영희', phone: '010-3333-4444', no: '5' })
            H().resetForm.mockClear()
            H().showToast.mockClear()
            const r = unlinked()
            const { m } = await submitWhileWaiting({}, (mm) => { mm.sampleLogs = mm.sampleLogs.filter((l) => l.id !== other.id) })
            expect(m.sampleLogs.map((l) => l.id)).toEqual([r.id])
            expect(m.sampleLogs[0].farmerId).toBe(A)
        })
        it('동기화가 같은 내용의 새 객체로 바꿔 놓아도 ID로 찾아 교체(중복·누락 없음)', async () => {
            const r = unlinked()
            const { m } = await submitWhileWaiting({}, (mm) => { mm.sampleLogs = mm.sampleLogs.map((l) => ({ ...l })) })
            expect(m.sampleLogs).toHaveLength(1)
            expect(m.sampleLogs[0].id).toBe(r.id)
            expect(m.sampleLogs[0].farmerId).toBe(A)
            expect(bucket()[0].farmerId).toBe(A)
        })
        it('시료 용량 초과 → 원본 객체가 목록에 그대로, 편집 유지', async () => {
            const r = unlinked()
            const original = H().sampleLogs.find((l) => l.id === r.id)
            const beforeObj = JSON.stringify(original)
            answerWith({ choice: A, confirmed: true })
            quotaOn()
            await T.heavyMetal.submit(H(), { name: '김철수', phone: '010-1234-5678' })
            expect(H().sampleLogs.find((l) => l.id === r.id)).toBe(original)
            expect(JSON.stringify(original)).toBe(beforeObj)
            expect(H().editingId).toBe(r.id)
            expect(H().resetForm).not.toHaveBeenCalled()
        })
        it('키 불변 수정(이미 연결) → 모달 없음, 폼 값 반영', async () => {
            const [r] = await register('heavyMetal', {})
            H().editingId = r.id
            const pick = vi.fn()
            window.FarmerCandidatePicker = { pick }
            await T.heavyMetal.submit(H(), { name: '김철수', phone: '010-1234-5678', no: '44' })
            expect(pick).not.toHaveBeenCalled()
            const saved = H().sampleLogs.find((l) => l.id === r.id)
            expect(H().sampleLogs).toHaveLength(1)
            expect(saved.farmerId).toBe(r.farmerId)
            expect(saved.receptionNumber).toBe('44')
            expect(bucket()[0].receptionNumber).toBe('44')
        })
    })
})
