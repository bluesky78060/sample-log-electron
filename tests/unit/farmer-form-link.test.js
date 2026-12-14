import { describe, it, expect, vi, beforeEach, afterEach, beforeAll } from 'vitest'

/** 경고에 개인정보가 없다 — 숫자 조각은 난수 UUID에도 나오므로 전화 전체와 필드 이름으로 본다 */
function expectNoPii(calls) {
    expect(JSON.stringify(calls)).not.toMatch(/김철수|010-?1234-?5678|010-?9999-?0000/)
    for (const args of calls) {
        for (const a of args) {
            if (a && typeof a === 'object') expect(Object.keys(a).filter((k) => /name|phone|key|address/i.test(k))).toEqual([])
        }
    }
}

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

// ── SAMPL-1-193 T3 ──────────────────────────────────────────────
const A = 'FM-AAAAA-AAAAA'
const B = 'FM-BBBBB-BBBBB'
const fm = (id, over = {}) => ({ id, basis: 'applicant', name: '김철수', phoneDigits: '01099990000', applicantType: '개인',
    aliases: [], mergedInto: null, createdAt: NEW_AT, ...over })
const alias = (phone, over = {}) => ({ name: '김철수', phoneDigits: phone, until: null, ...over })
const readFarmers = (s) => JSON.parse(s.map.get('farmers') || '[]')

describe('병합 저장소 — 별칭 합집합 (§1.8)', () => {
    const setup = (latest) => {
        const s = memStorage({ farmers: JSON.stringify(latest) })
        return { s, store: FFL.createMergingStore(s) }
    }
    const conflictName = () => FL.MASTER_CONFLICT

    it('서로 다른 별칭을 두 창이 더하면 둘 다 남는다(latest 순서 + 새 키 뒤에)', () => {
        const { s, store } = setup([fm(A, { aliases: [alias('01011112222')] })])
        store.write([fm(A, { aliases: [alias('01033334444')] })])
        expect(readFarmers(s)[0].aliases.map((a) => a.phoneDigits)).toEqual(['01011112222', '01033334444'])
    })

    it('같은 키 다른 표기·until → latest 그대로', () => {
        const { s, store } = setup([fm(A, { aliases: [alias('010-1111-2222'.replace(/-/g, ''), { until: null })] })])
        store.write([fm(A, { aliases: [alias('01011112222', { name: ' 김철수 ', until: '2027-02-01' })] })])
        expect(readFarmers(s)[0].aliases).toEqual([alias('01011112222')])
    })

    it('키를 만들 수 없는 별칭 → MASTER_CONFLICT, 저장소 무변경', () => {
        const raw = JSON.stringify([fm(A)])
        const { s, store } = setup([fm(A)])
        let err
        try { store.write([fm(A, { aliases: [{ name: '', phoneDigits: '' }] })]) } catch (e) { err = e }
        expect(err?.name).toBe(conflictName())
        expect(s.map.get('farmers')).toBe(raw)
        expect(s.setItem).not.toHaveBeenCalled()
    })

    it('별칭·updatedAt 밖의 필드가 다르면 던진다(이름·구분·basis·createdBy …)', () => {
        for (const over of [{ name: '김영수' }, { applicantType: '법인' }, { address: 'x' }, { createdBy: { device: 'y' } }]) {
            const { s, store } = setup([fm(A)])
            expect(() => store.write([fm(A, over)])).toThrow()
            expect(s.setItem).not.toHaveBeenCalled()
        }
    })

    it('updatedAt — ISO(오프셋)·epoch를 시각으로 비교하고 큰 쪽 원래 값을 쓴다', () => {
        let { s, store } = setup([fm(A, { updatedAt: '2027-01-05T10:00:00+09:00' })]) // = 01:00Z
        store.write([fm(A, { updatedAt: Date.UTC(2027, 0, 5, 2), aliases: [alias('01011112222')] })])
        expect(readFarmers(s)[0].updatedAt).toBe(Date.UTC(2027, 0, 5, 2))
        ;({ s, store } = setup([fm(A, { updatedAt: '2027-01-05T03:00:00.000Z' })]))
        store.write([fm(A, { updatedAt: '2027-01-05T02:00:00.000Z', aliases: [alias('01011112222')] })])
        expect(readFarmers(s)[0].updatedAt).toBe('2027-01-05T03:00:00.000Z')
    })

    it.each([
        ['둘 다 유효 → 큰 값', '2027-01-01T00:00:00.000Z', '2027-01-02T00:00:00.000Z', '2027-01-02T00:00:00.000Z'],
        ['latest 없음 → incoming', undefined, '2027-01-02T00:00:00.000Z', '2027-01-02T00:00:00.000Z'],
        ['latest 불량 → incoming', 'garbage', '2027-01-02T00:00:00.000Z', '2027-01-02T00:00:00.000Z'],
        ['incoming 불량 → latest', '2027-01-01T00:00:00.000Z', 'garbage', '2027-01-01T00:00:00.000Z'],
        ['둘 다 불가 → latest 값 그대로', 'bad-1', 'bad-2', 'bad-1'],
        ['둘 다 없음 → 없음', undefined, undefined, undefined]
    ])('updatedAt 없음·불량(S1): %s', (_, l, i, want) => {
        const { s, store } = setup([fm(A, l === undefined ? {} : { updatedAt: l })])
        store.write([fm(A, { ...(i === undefined ? {} : { updatedAt: i }), aliases: [alias('01011112222')] })])
        const got = readFarmers(s)[0]
        if (want === undefined) expect('updatedAt' in got).toBe(false)
        else expect(got.updatedAt).toBe(want)
    })

    it('합친 결과가 검증을 통과하지 못하면 던지고 무변경, 입력 객체는 바꾸지 않는다', () => {
        const { s, store } = setup([fm(A)])
        const bad = { ...fm(B), basis: 'nope' }
        const frozen = structuredClone(bad)
        expect(() => store.write([bad])).toThrow()
        expect(bad).toEqual(frozen)
        expect(s.setItem).not.toHaveBeenCalled()
    })

    it('localStorage 쓰기 예외는 MASTER_CONFLICT가 아니다(별칭 쓰기 실패로 구분)', () => {
        const { s, store } = setup([fm(A)])
        s.setItem.mockImplementation(() => { throw new Error('QuotaExceededError') })
        let err
        try { store.write([fm(A, { aliases: [alias('01011112222')] })]) } catch (e) { err = e }
        expect(err?.name).not.toBe(conflictName())
    })
})

describe('prepareInteractive — 미리보기·후보 화면 조건 (§0·§1.2)', () => {
    const base = (s, over = {}) => ({ sampleType: '토양', year: 2027, now: NOW, device: 'DV-x',
        store: FFL.createMergingStore(s), logger: { warn: vi.fn() }, ...over })
    const pickNew = () => vi.fn(async () => ({ choice: 'new', confirmed: false }))
    const noop = { validate: () => ({ ok: true }), apply: () => ({ localSaved: true }) }

    it.each([
        ['name-only', [fm(A)], rec(), '토양', true],
        ['applicant-type-mismatch', [fm(A, { phoneDigits: '01012345678', applicantType: '법인' })], rec(), '토양', true],
        ['producer-name', [fm(A, { basis: 'producer', name: '박생산', phoneDigits: '', applicantType: null })],
            rec({ producerName: '박생산' }), '잔류농약', true],
        ['applicant-type-unknown', [fm(A, { phoneDigits: '01012345678', applicantType: null })], rec(), '토양', true],
        ['exact-multiple', [fm(A, { phoneDigits: '01012345678' }), fm(B, { phoneDigits: '01012345678' })], rec(), '토양', true],
        ['exact', [fm(A, { phoneDigits: '01012345678' })], rec(), '토양', false],
        ['no-match', [fm(A, { name: '이영희' })], rec(), '토양', false]
    ])('%s → 모달 %s', async (reason, latest, r, sampleType, modal) => {
        const s = memStorage({ farmers: JSON.stringify(latest) })
        const pick = pickNew()
        const p = await FFL.prepareInteractive([r], [], base(s, { sampleType, pick }))
        expect(pick).toHaveBeenCalledTimes(modal ? 1 : 0)
        if (modal) expect(pick.mock.calls[0][0].current.reason).toBe(reason)
        expect(s.setItem).not.toHaveBeenCalled() // 준비 단계는 마스터를 쓰지 않는다
        p.commit(noop)
    })

    it('경계 전·기존 ID keep·키 불변 수정 → 모달 없음, 경계 전은 마스터를 읽지 않는다', async () => {
        const s = memStorage({ farmers: JSON.stringify([fm(A)]) })
        const get = vi.spyOn(s, 'getItem')
        const pick = pickNew()
        await FFL.prepareInteractive([rec({ createdAt: '2026-12-31T14:59:59.999Z' })], [], base(s, { pick }))
        expect(get.mock.calls.filter(([k]) => k === 'farmers')).toEqual([])
        await FFL.prepareInteractive([rec({ farmerId: B, farmerBasis: 'applicant' })], [], base(s, { pick }))
        const old = rec({ farmerId: B, farmerBasis: 'applicant' })
        await FFL.prepareInteractive([{ ...old, note: '수정' }], [old], base(s, { pick }))
        expect(pick).not.toHaveBeenCalled()
    })

    it('M1b 증거: action·autoId가 미리보기 decision과 같다 — 자동 농가는 candidateIds[0]이 아니라 T1이 고른 것', async () => {
        const X = 'FM-XXXXX-XXXXX'
        const latest = [fm(X, { phoneDigits: '01012345678', applicantType: '법인', createdAt: '2027-01-01T00:00:00.000Z' }),
            fm(B, { phoneDigits: '01012345678', applicantType: null, createdAt: '2027-01-03T00:00:00.000Z' })]
        const s = memStorage({ farmers: JSON.stringify(latest) })
        const pick = pickNew()
        await FFL.prepareInteractive([rec()], [], base(s, { pick }))
        expect(pick.mock.calls[0][0].current).toMatchObject({ reason: 'applicant-type-unknown', action: 'reuse', autoId: B,
            candidateIds: [X, B], typeRelations: { [X]: 'different', [B]: 'unknown' } })
        const n = memStorage({ farmers: JSON.stringify([fm(A)]) })
        const pick2 = pickNew()
        await FFL.prepareInteractive([rec()], [], base(n, { pick: pick2 }))
        expect(pick2.mock.calls[0][0].current).toMatchObject({ action: 'new', autoId: null })
    })

    it('M1b: 기존 ID 수정(keep)은 구분 모름이어도 모달 없음', async () => {
        const s = memStorage({ farmers: JSON.stringify([fm(A, { phoneDigits: '01012345678', applicantType: null })]) })
        const pick = pickNew()
        const old = rec({ farmerId: A, farmerBasis: 'applicant', name: '김철수', phoneNumber: '010-9999-0000' })
        await FFL.prepareInteractive([{ ...old, phoneNumber: '010-1234-5678' }], [old], base(s, { pick }))
        expect(pick).not.toHaveBeenCalled()
    })

    it.each([
        ['auto', { choice: 'auto', confirmed: false }, (r) => expect(r).toMatchObject({ farmerId: A, created: false })],
        ['옛 「새 농가 미확인」도 auto', { choice: 'new', confirmed: false }, (r) => expect(r).toMatchObject({ farmerId: A, created: false })],
        ['「새 농가」 확인', { choice: 'new', confirmed: true }, (r) => expect(r.created).toBe(true)],
        ['picker 예외', null, (r) => expect(r).toMatchObject({ farmerId: A, created: false, uiFailed: true })]
    ])('M1b 구분 모름 응답 %s', async (_, answer, check) => {
        const s = memStorage({ farmers: JSON.stringify([fm(A, { phoneDigits: '01012345678', applicantType: null })]) })
        const pick = answer ? vi.fn(async () => answer) : vi.fn(async () => { throw new Error('ui') })
        const p = await FFL.prepareInteractive([rec()], [], base(s, { pick }))
        const out = p.commit(noop)
        check(out.result)
        if (!answer) expect(out.result.notice).toEqual({ message: FFL.NOTICES.uiFailedReuse, type: 'warning' })
    })

    it('증거: 현재 후보만 화면으로, 과거 후보는 prior로 분리', async () => {
        const s = memStorage({ farmers: JSON.stringify([fm(A)]) })
        const pick = pickNew()
        await FFL.prepareInteractive([rec({ farmerReview: { reasons: ['name-only'], candidateIds: [B] } })], [], base(s, { pick }))
        const ev = pick.mock.calls[0][0]
        expect(ev.current.candidateIds).toEqual([A])
        expect(ev.prior).toEqual({ reasons: ['name-only'], candidateIds: [B] })
    })

    it('돌아가기 → null, 마스터·시료 쓰기 0회', async () => {
        const s = memStorage({ farmers: JSON.stringify([fm(A)]) })
        const p = await FFL.prepareInteractive([rec()], [], base(s, { pick: async () => ({ cancelled: true }) }))
        expect(p).toBeNull()
        expect(s.setItem).not.toHaveBeenCalled()
    })
})

describe('§3 실패 행렬 — 결과로만 안내', () => {
    const base = (s, over = {}) => ({ sampleType: '토양', year: 2027, now: NOW, device: 'DV-x',
        store: FFL.createMergingStore(s), logger: { warn: vi.fn() }, ...over })
    const run = async (s, ctx, records = [rec()]) => {
        const p = await FFL.prepareInteractive(records, [], ctx)
        let applied = null
        const out = p.commit({ validate: () => ({ ok: true }), apply: (r) => { applied = r; return { localSaved: true } } })
        return { out, applied }
    }
    let picker
    beforeEach(() => { picker = window.FarmerCandidatePicker; delete window.FarmerCandidatePicker })
    afterEach(() => { window.FarmerCandidatePicker = picker })

    it.each([
        ['picker 모듈 없음', undefined],
        ['pick이 던짐', async () => { throw new Error('x') }],
        ['pick이 후보 밖 ID', async () => ({ choice: 'FM-ZZZZZ-ZZZZZ', confirmed: true })]
    ])('UI 실패(%s) → 새 ID + 확인 표시, 「후보 화면을 열지 못해」', async (_, pick) => {
        const s = memStorage({ farmers: JSON.stringify([fm(A)]) })
        const { out, applied } = await run(s, base(s, { pick }))
        expect(out.result).toMatchObject({ status: 'linked', created: true })
        expect(applied[0].farmerReview).toEqual({ reasons: ['name-only'], candidateIds: [A] })
        expect(out.result.notice).toEqual({ message: FFL.NOTICES.uiFailed, type: 'warning' })
    })

    it('FarmerLink 없음 → 원래 레코드 + T2 경고', async () => {
        const s = memStorage({ farmers: JSON.stringify([fm(A)]) })
        const saved = window.FarmerLink
        window.FarmerLink = undefined
        try {
            const r = rec()
            const p = await FFL.prepareInteractive([r], [], { sampleType: '토양', year: 2027, now: NOW, device: 'DV-x',
                logger: { warn: vi.fn() } })
            const out = p.commit({ validate: () => ({ ok: true }), apply: () => ({ localSaved: true }) })
            expect(out.result).toMatchObject({ reason: 'link-error', records: [r] })
            expect(out.result.notice.message).toBe(FFL.NOTICE)
        } finally { window.FarmerLink = saved }
    })

    it('미리보기 예외·확정 예외 → link-error + T2 경고, 저장은 계속', async () => {
        for (const failAt of [1, 2]) {
            const s = memStorage({ farmers: JSON.stringify([fm(A)]) })
            const real = FL.linkGroup
            let n = 0
            const spy = vi.spyOn(FL, 'linkGroup').mockImplementation((...a) => { if (++n >= failAt) throw new Error('x'); return real(...a) })
            const logger = { warn: vi.fn() }
            const { out, applied } = await run(s, base(s, { logger, pick: async () => ({ choice: A, confirmed: true }) }))
            spy.mockRestore()
            expect(out.result.reason).toBe('link-error')
            expect(applied).toHaveLength(1)
            expect(out.result.notice.message).toBe(FFL.NOTICE)
            expectNoPii(logger.warn.mock.calls)
        }
    })

    it('미리보기 마스터 손상 → 모달 없이 미연결 + T2 경고', async () => {
        const s = memStorage({ farmers: '[{"id":"broken"}]' })
        const pick = vi.fn()
        const { out } = await run(s, base(s, { pick }))
        expect(pick).not.toHaveBeenCalled()
        expect(out.result).toMatchObject({ status: 'unlinked', reason: 'master-corrupt' })
        expect(out.result.notice.message).toBe(FFL.NOTICE)
    })

    it('고른 후보가 확정 전에 사라짐 → 「고른 농가를 찾지 못해」', async () => {
        const s = memStorage({ farmers: JSON.stringify([fm(A)]) })
        const pick = async () => { s.map.set('farmers', '[]'); return { choice: A, confirmed: true } }
        const { out } = await run(s, base(s, { pick }))
        expect(out.result.reason).toBe('candidate-missing')
        expect(out.result.notice).toEqual({ message: FFL.NOTICES.candidateMissing, type: 'warning' })
    })

    it('후보 선택 → 「선택한 농가(ID)에 묶어 저장」 + 영수증 aliasAdded', async () => {
        const s = memStorage({ farmers: JSON.stringify([fm(A)]) })
        const { out } = await run(s, base(s, { pick: async () => ({ choice: A, confirmed: true }) }))
        expect(out.result.notice).toEqual({ message: `선택한 농가(${A})에 묶어 저장했습니다.`, type: 'success' })
        expect(out.masterReceipt).toEqual({ newFarmer: false, aliasAdded: true, aliasFailed: false })
        expect(readFarmers(s)[0].aliases).toHaveLength(1)
    })
})

describe('Prepared 수명 (§1.2, S2)', () => {
    const make = async (s) => FFL.prepareInteractive([rec()], [], { sampleType: '토양', year: 2027, now: NOW, device: 'DV-x',
        store: FFL.createMergingStore(s), logger: { warn: vi.fn() }, pick: async () => ({ choice: A, confirmed: true }) })
    const ok = { validate: () => ({ ok: true }), apply: () => ({ localSaved: true }) }

    it('validate 실패 → 무쓰기 중단(apply 안 부름)', async () => {
        const s = memStorage({ farmers: JSON.stringify([fm(A)]) })
        const apply = vi.fn()
        const out = (await make(s)).commit({ validate: () => ({ ok: false, reason: 'target-changed' }), apply })
        expect(out).toEqual({ aborted: 'target-changed' })
        expect(apply).not.toHaveBeenCalled()
        expect(s.setItem).not.toHaveBeenCalled()
    })

    it.each([
        ['정상 뒤', ok],
        ['validate 중단 뒤', { validate: () => ({ ok: false, reason: 'x' }), apply: () => ({ localSaved: true }) }],
        ['validate 예외 뒤', { validate: () => { throw new Error('v') }, apply: () => ({ localSaved: true }) }],
        ['apply 예외 뒤', { validate: () => ({ ok: true }), apply: () => { throw new Error('a') } }],
        ['localSaved=false 뒤', { validate: () => ({ ok: true }), apply: () => ({ localSaved: false }) }]
    ])('같은 객체 재호출은 던진다 — %s', async (_, hooks) => {
        const s = memStorage({ farmers: JSON.stringify([fm(A)]) })
        const p = await make(s)
        try { p.commit(hooks) } catch (e) { /* 첫 호출의 훅 예외 */ }
        expect(p.state).toBe('consumed')
        expect(() => p.commit(ok)).toThrow(/이미 commit/)
    })

    it('훅 안에서의 동기 재진입도 던진다 — 확정은 1회', async () => {
        const s = memStorage({ farmers: JSON.stringify([fm(A)]) })
        const p = await make(s)
        const spy = vi.spyOn(FL, 'linkGroup')
        let inner
        p.commit({ validate: () => { try { p.commit(ok) } catch (e) { inner = e } return { ok: true } },
            apply: () => ({ localSaved: true }) })
        expect(inner?.message).toMatch(/이미 commit/)
        expect(spy).toHaveBeenCalledTimes(1)
        spy.mockRestore()
    })

    it('별칭 쓰기 실패 → 영수증 aliasFailed(선택 종류만 보고 aliasAdded라 하지 않는다)', async () => {
        const s = memStorage({ farmers: JSON.stringify([fm(A)]) })
        const p = await make(s)
        s.setItem.mockImplementation(() => { throw new Error('QuotaExceededError') })
        const out = p.commit({ validate: () => ({ ok: true }), apply: () => ({ localSaved: false }) })
        expect(out.result).toMatchObject({ reason: 'chosen', farmerId: A, alias: 'failed' })
        expect(out.masterReceipt).toEqual({ newFarmer: false, aliasAdded: false, aliasFailed: true })
        expect(FFL.saveFailureNotice(out.masterReceipt)).toContain('모두 기록되지 않았습니다')
    })

    it('localSaved=false여도 영수증은 실제 마스터 결과로', async () => {
        const s = memStorage({ farmers: JSON.stringify([fm(A)]) })
        const out = (await make(s)).commit({ validate: () => ({ ok: true }), apply: () => ({ localSaved: false }) })
        expect(out.localSaved).toBe(false)
        expect(out.masterReceipt).toEqual({ newFarmer: false, aliasAdded: true, aliasFailed: false })
    })

    it('apply의 용량 초과 여부를 localQuota로 넘긴다(F4)', async () => {
        for (const quota of [true, false]) {
            const s = memStorage({ farmers: JSON.stringify([fm(A)]) })
            const out = (await make(s)).commit({ validate: () => ({ ok: true }), apply: () => ({ localSaved: false, quota }) })
            expect(out.localQuota).toBe(quota)
        }
    })
})

describe('시료 저장 실패 안내 — 영수증으로만 (§1.7)', () => {
    it.each([
        [{ aliasAdded: true }, '고른 농가에 새 번호만 기록됐습니다'],
        [{ aliasFailed: true }, '접수와 새 번호 모두 기록되지 않았습니다'],
        [{ newFarmer: true }, '공간을 정리한 뒤 다시 저장해 주세요.'],
        [{}, '공간을 정리한 뒤 다시 저장해 주세요.']
    ])('용량 초과 %j', (receipt, part) => {
        const msg = FFL.saveFailureNotice(receipt, true)
        expect(msg.startsWith(FFL.NOTICES.saveFailed)).toBe(true)
        expect(msg).toContain(part)
        if (!receipt.aliasAdded) expect(msg).not.toMatch(/기록됐/)
    })
    it.each([
        [{ aliasAdded: true }, '고른 농가에 새 번호만 기록됐습니다'],
        [{ aliasFailed: true }, '접수와 새 번호 모두 기록되지 않았습니다'],
        [{}, '저장소 접근 상태를 확인한 뒤 다시 저장해 주세요.']
    ])('용량 초과가 아님(F4) %j — 공간 부족이라 단정하지 않는다', (receipt, part) => {
        for (const msg of [FFL.saveFailureNotice(receipt, false), FFL.saveFailureNotice(receipt)]) {
            expect(msg.startsWith(FFL.NOTICES.saveFailedOther)).toBe(true)
            expect(msg).toContain(part)
            expect(msg).not.toMatch(/공간/)
        }
    })
    it('choice-stale → 선택을 쓰지 않았다는 경고', () => {
        expect(FFL.noticeFor({ status: 'linked', reason: 'choice-stale', created: true }))
            .toEqual({ message: FFL.NOTICES.choiceStale, type: 'warning' })
    })
    it('aliasAdded라도 재시도 자동 연결을 약속하지 않는다(N1)', () => {
        expect(FFL.saveFailureNotice({ aliasAdded: true })).not.toMatch(/묶입니다|같은 농가로/)
    })
})
