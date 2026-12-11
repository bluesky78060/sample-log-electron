import { describe, it, expect, vi, beforeEach, afterEach, beforeAll } from 'vitest'

// 폼 저장 접착층 (SAMPL-1-190). 결정: docs-internal/ai-pm/SAMPL-1-190/SAMPL-1-190-plan.md
await import('../../src/shared/farmer-id.js')
await import('../../src/shared/farmer-registry.js')
await import('../../src/shared/farmer-link.js')
await import('../../src/shared/farmer-form-link.js')
const FFL = window.FarmerFormLink
const FL = window.FarmerLink

const NEW_AT = '2027-01-05T01:00:00.000Z'
const NOW = Date.UTC(2027, 0, 5, 1, 0, 0)

/** 키 이름까지 흉내 낸 Map 기반 Storage */
function memStorage(init = {}) {
    const m = new Map(Object.entries(init))
    return {
        map: m,
        getItem: (k) => (m.has(k) ? m.get(k) : null),
        setItem: vi.fn((k, v) => { m.set(k, String(v)) }),
        removeItem: (k) => m.delete(k)
    }
}

const rec = (over = {}) => ({ id: `r-${Math.random()}`, name: '김철수', phoneNumber: '010-1234-5678',
    applicantType: '개인', createdAt: NEW_AT, ...over })

describe('기기 ID', () => {
    it('없으면 DV-hex32로 만들어 저장하고, 다음에는 같은 값을 돌려준다', () => {
        const s = memStorage()
        const a = FFL.getDeviceId(s)
        expect(a).toMatch(/^DV-[0-9a-f]{32}$/)
        expect(s.map.get(FFL.DEVICE_KEY)).toBe(a)
        expect(FFL.getDeviceId(s)).toBe(a)
        expect(s.setItem).toHaveBeenCalledTimes(1)
    })

    it('주입한 난수만으로 만들어진다 — 기기·사용자 정보가 들어가지 않는다', () => {
        const id = FFL.getDeviceId(memStorage(), (n) => new Array(n).fill(0xab))
        expect(id).toBe('DV-' + 'ab'.repeat(16))
    })

    it('형식이 틀린 값은 새로 만들어 덮어쓴다', () => {
        const s = memStorage({ [FFL.DEVICE_KEY]: 'my-pc-hostname' })
        const id = FFL.getDeviceId(s)
        expect(id).toMatch(/^DV-[0-9a-f]{32}$/)
        expect(s.map.get(FFL.DEVICE_KEY)).toBe(id)
    })

    it('저장소를 쓸 수 없으면 창 한정 값으로 계속한다(같은 창에서는 같은 값)', () => {
        const broken = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } }
        const a = FFL.getDeviceId(broken)
        expect(a).toMatch(/^DV-[0-9a-f]{32}$/)
        expect(FFL.getDeviceId(broken)).toBe(a)
    })
})

describe('병합 쓰기 저장소 — 동시 창', () => {
    const farmer = (id) => ({ id, basis: 'applicant', name: 'x', phoneDigits: '01000000000', applicantType: null,
        aliases: [], mergedInto: null, createdAt: NEW_AT })

    it('읽은 뒤 다른 창이 더한 농가를 지우지 않는다', () => {
        const s = memStorage({ farmers: JSON.stringify([farmer('FM-AAAAA-AAAAA')]) })
        const store = FFL.createMergingStore(s)
        const snapshot = store.read()
        // 다른 탭이 그사이 농가를 더함
        s.map.set('farmers', JSON.stringify([farmer('FM-AAAAA-AAAAA'), farmer('FM-BBBBB-BBBBB')]))
        store.write([...snapshot, farmer('FM-CCCCC-CCCCC')])
        expect(JSON.parse(s.map.get('farmers')).map((f) => f.id))
            .toEqual(['FM-AAAAA-AAAAA', 'FM-BBBBB-BBBBB', 'FM-CCCCC-CCCCC'])
    })

    it('같은 ID가 다른 내용으로 있으면 던지고 저장소는 그대로다', () => {
        const raw = JSON.stringify([farmer('FM-AAAAA-AAAAA')])
        const s = memStorage({ farmers: raw })
        const store = FFL.createMergingStore(s)
        expect(() => store.write([{ ...farmer('FM-AAAAA-AAAAA'), name: '다른 사람' }])).toThrow()
        expect(s.map.get('farmers')).toBe(raw)
        expect(s.setItem).not.toHaveBeenCalled()
    })

    it('저장된 마스터가 깨졌으면 던진다(덮어써서 고치지 않는다)', () => {
        const s = memStorage({ farmers: '{broken' })
        expect(() => FFL.createMergingStore(s).write([farmer('FM-AAAAA-AAAAA')])).toThrow()
        expect(s.map.get('farmers')).toBe('{broken')
    })

    it('같은 ID·동일 내용은 중복 없이 성공한다', () => {
        const s = memStorage({ farmers: JSON.stringify([farmer('FM-AAAAA-AAAAA')]) })
        FFL.createMergingStore(s).write([farmer('FM-AAAAA-AAAAA')])
        expect(JSON.parse(s.map.get('farmers'))).toHaveLength(1)
    })

    it('N1: 최초 읽기는 정상이고 쓰기 직전 재읽기가 손상이면 setItem 없이 미연결 + 경고(storage-write-failed)', () => {
        const s = memStorage()
        const get = s.getItem
        let n = 0
        s.getItem = (k) => { if (k === 'farmers' && ++n === 2) s.map.set(k, '[{}]'); return get(k) }
        const out = FFL.prepareForSave([rec()], [], { sampleType: '토양', year: 2027, now: NOW, device: 'DV-x',
            store: FFL.createMergingStore(s), logger: { warn: vi.fn() } })
        expect(out.status).toBe('unlinked')
        expect(out.reason).toBe('storage-write-failed')
        expect(out.records[0].farmerId).toBeUndefined()
        expect(out.notice).toBe(FFL.NOTICE)
        expect(s.setItem).not.toHaveBeenCalled()
        expect(s.map.get('farmers')).toBe('[{}]')
    })

    it('FarmerLink로 두 창이 번갈아 새 농가를 만들어도 둘 다 남는다', () => {
        const s = memStorage()
        const opts = (name) => ({ sampleType: '토양', year: 2027, now: NOW, device: 'DV-x',
            store: FFL.createMergingStore(s), logger: { warn: vi.fn() } })
        // 창 A가 읽은 직후 창 B가 쓰는 상황: A의 저장소 읽기를 B의 쓰기 전 값으로 고정
        const staleRead = FFL.createMergingStore(s)
        const a = FFL.prepareForSave([rec({ id: 'a1' })], [], opts())
        const b = FFL.prepareForSave([rec({ id: 'b1', name: '이영희' })], [],
            { ...opts(), store: { read: () => [], write: staleRead.write } })
        expect(a.records[0].farmerId).toBeTruthy()
        expect(b.records[0].farmerId).toBeTruthy()
        const ids = JSON.parse(s.map.get('farmers')).map((f) => f.id)
        expect(ids).toEqual([a.records[0].farmerId, b.records[0].farmerId])
    })
})

describe('prepareForSave — 키 불변이면 부르지 않는다', () => {
    let spy
    beforeEach(() => { spy = vi.spyOn(FL, 'linkGroup') })
    afterEach(() => spy.mockRestore())

    const ctx = (store) => ({ sampleType: '잔류농약', year: 2027, now: NOW, device: 'DV-x', store,
        logger: { warn: vi.fn() } })

    it('수정 키 불변: 호출 없이 farmer 필드 전부를 새 멤버까지 그대로 준다', () => {
        const state = { farmerId: 'FM-AAAAA-AAAAA', farmerBasis: 'producer',
            farmerReview: { reasons: ['producer-name'], candidateIds: [] } }
        const old = [rec({ id: 'o1', producerName: '박생산', ...state })]
        const next = [rec({ id: 'o1', producerName: '박생산', ...state, note: '고침' }),
            rec({ id: 'n2', producerName: '박생산' })]
        const store = { read: vi.fn(() => []), write: vi.fn() }
        const out = FFL.prepareForSave(next, old, ctx(store))
        expect(spy).not.toHaveBeenCalled()
        expect(store.read).not.toHaveBeenCalled()
        for (const r of out.records) {
            expect(r.farmerId).toBe('FM-AAAAA-AAAAA')
            expect(r.farmerBasis).toBe('producer')
            expect(r.farmerReview).toEqual({ reasons: ['producer-name'], candidateIds: [] })
        }
        // 깊은 복사 — 한 레코드의 표시를 고쳐도 다른 레코드에 번지지 않는다
        expect(out.records[0].farmerReview).not.toBe(out.records[1].farmerReview)
        expect(out.records[1].note).toBeUndefined()
    })

    it('잔류농약 생산자 기준에서 신청인 이름만 바뀌면 키 불변이다', () => {
        const old = [rec({ id: 'o1', producerName: '박생산', farmerId: 'FM-AAAAA-AAAAA', farmerBasis: 'producer' })]
        const next = [{ ...old[0], name: '대리인' }]
        FFL.prepareForSave(next, old, ctx({ read: () => [], write: vi.fn() }))
        expect(spy).not.toHaveBeenCalled()
    })

    it('경계 전 그룹: 새 멤버에도 필드가 생기지 않는다', () => {
        const old = [rec({ id: 'o1', createdAt: '2026-06-01T00:00:00.000Z' })]
        const next = [old[0], rec({ id: 'n2', createdAt: NEW_AT })]
        const out = FFL.prepareForSave(next, old, ctx({ read: () => [], write: vi.fn() }))
        for (const r of out.records) for (const f of FFL.FARMER_FIELDS) expect(r).not.toHaveProperty(f)
    })

    it('옛 그룹 상태가 섞여 있으면 손대지 않고 경고(id만)', () => {
        const old = [rec({ id: 'o1', farmerId: 'FM-AAAAA-AAAAA', farmerBasis: 'applicant' }), rec({ id: 'o2' })]
        const c = ctx({ read: () => [], write: vi.fn() })
        const out = FFL.prepareForSave(old, old, c)
        expect(out.records).toBe(old)
        expect(out.reason).toBe('farmer-state-mixed')
        expect(JSON.stringify(c.logger.warn.mock.calls)).not.toMatch(/김철수|1234/)
    })

    it('키가 바뀌면 부른다', () => {
        const old = [rec({ id: 'o1' })]
        FFL.prepareForSave([{ ...old[0], phoneNumber: '010-9999-0000' }], old, ctx({ read: () => [], write: vi.fn() }))
        expect(spy).toHaveBeenCalledTimes(1)
    })
})

describe('prepareForSave — 예외·알림', () => {
    it('FarmerLink가 던져도(연도 오류) 원래 레코드를 돌려주고 알림을 준다', () => {
        const logger = { warn: vi.fn() }
        const records = [rec()]
        const out = FFL.prepareForSave(records, [], { sampleType: '토양', year: NaN, now: NOW, device: 'DV-x',
            store: { read: () => [], write: vi.fn() }, logger })
        expect(out.records).toBe(records)
        expect(out.status).toBe('error')
        expect(out.notice).toBe(FFL.NOTICE)
        expect(JSON.stringify(logger.warn.mock.calls)).not.toMatch(/김철수|1234/)
    })

    it('마스터 손상·쓰기 실패만 알림을 준다. 확인 필요·미연결(no-key)은 알리지 않는다', () => {
        const base = { sampleType: '토양', year: 2027, now: NOW, device: 'DV-x', logger: { warn: vi.fn() } }
        expect(FFL.prepareForSave([rec()], [], { ...base, store: { read: () => [{ id: 'bad' }], write: vi.fn() } }).notice)
            .toBe(FFL.NOTICE)
        expect(FFL.prepareForSave([rec()], [], { ...base, store: { read: () => [], write: () => { throw new Error('q') } } }).notice)
            .toBe(FFL.NOTICE)
        const noKey = FFL.prepareForSave([rec({ phoneNumber: '' })], [], { ...base, store: { read: () => [], write: vi.fn() } })
        expect(noKey.status).toBe('unlinked')
        expect(noKey.notice).toBeNull()
        const review = FFL.prepareForSave([rec({ applicantType: '' })], [],
            { ...base, store: { read: () => [], write: vi.fn() } })
        expect(review.status).toBe('linked')
        expect(review.notice).toBeNull()
    })
})

describe('cloudDeleteFields — Firestore merge 삭제', () => {
    it('farmerId가 있고 정리 필드가 없으면 지운다', () => {
        expect(FFL.cloudDeleteFields({ farmerId: 'FM-AAAAA-AAAAA' })).toEqual(['farmerReview', 'farmerUnlinked'])
        expect(FFL.cloudDeleteFields({ farmerId: 'FM-AAAAA-AAAAA', farmerReview: { reasons: ['x'], candidateIds: [] } }))
            .toEqual(['farmerUnlinked'])
    })

    it('farmerId가 없으면 아무것도 지우지 않는다(구버전·경계 전 저장이 클라우드 ID를 건드리지 않게)', () => {
        expect(FFL.cloudDeleteFields({ name: 'x' })).toEqual([])
        expect(FFL.cloudDeleteFields({ farmerUnlinked: { reason: 'no-key' } })).toEqual([])
        expect(FFL.cloudDeleteFields(null)).toEqual([])
    })

    it('farmerId·farmerBasis·farmerExcluded는 지우지 않는다', () => {
        const f = FFL.cloudDeleteFields({ farmerId: 'FM-AAAAA-AAAAA' })
        expect(f).not.toContain('farmerId')
        expect(f).not.toContain('farmerBasis')
        expect(f).not.toContain('farmerExcluded')
    })
})

describe('firestore-db가 정리된 farmer 필드를 merge 저장에서 지운다', () => {
    let sets, isDelete
    beforeAll(async () => {
        const firebase = (await import('firebase/compat/app')).default
        await import('firebase/compat/firestore')
        const DEL = firebase.firestore.FieldValue.delete()
        isDelete = (v) => !!v && typeof v.isEqual === 'function' && v.isEqual(DEL)
        const db = {
            collection: () => ({ doc: (id) => ({ id, set: async (data, opt) => sets.push({ data, opt }) }) }),
            batch: () => ({ set: (ref, data, opt) => sets.push({ data, opt }), commit: async () => {} })
        }
        window.firebaseConfig = { isEnabled: () => true, getDb: () => db }
        await import('../../src/shared/firestore-db.js')
    })
    beforeEach(() => { sets = [] })

    it('batchSave·save: farmerId 있는 레코드에서 사라진 farmerReview·farmerUnlinked를 delete로 보낸다', async () => {
        const rec = { id: 'a', farmerId: 'FM-AAAAA-AAAAA', farmerBasis: 'applicant' }
        expect(await window.firestoreDb.batchSave('soil', 2027, [rec])).toBe(true)
        expect(await window.firestoreDb.save('soil', 2027, 'a', rec)).toBe(true)
        for (const { data, opt } of sets) {
            expect(opt).toEqual({ merge: true })
            expect(isDelete(data.farmerReview)).toBe(true)
            expect(isDelete(data.farmerUnlinked)).toBe(true)
            expect(data.farmerId).toBe('FM-AAAAA-AAAAA')
        }
        expect(sets).toHaveLength(2)
    })

    it('farmerId 없는 레코드(경계 전·구버전 모양)는 아무것도 지우지 않는다', async () => {
        await window.firestoreDb.batchSave('soil', 2026, [{ id: 'b', name: 'x' }])
        expect(sets).toHaveLength(1)
        expect(Object.values(sets[0].data).filter(isDelete)).toEqual([])
    })
})
