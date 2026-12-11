import { describe, it, expect, vi } from 'vitest'

// 농가 연결 서비스 (SAMPL-1-189). 계약: docs-internal/ai-pm/SAMPL-1-189/SAMPL-1-189-plan.md
await import('../../src/shared/farmer-id.js')
await import('../../src/shared/farmer-registry.js')
await import('../../src/shared/farmer-link.js')
const L = window.FarmerLink
const F = window.FarmerId

const NEW_AT = '2027-01-05T01:00:00.000Z'
const BEFORE_AT = '2026-12-31T14:59:59.999Z'
const NOW = Date.UTC(2027, 0, 5, 1, 0, 0)

/** 인메모리 저장소. 쓰기 횟수와 실패를 주입한다 */
function memoryStore(initial = [], { failWrite = false, failRead = false } = {}) {
    const s = { data: structuredClone(initial), writes: 0, reads: 0 }
    return Object.assign(s, {
        read() {
            s.reads++
            if (failRead) throw new SyntaxError('broken json')
            return structuredClone(s.data)
        },
        write(/** @type {object[]} */ farmers) {
            if (failWrite) throw new Error('QuotaExceededError')
            s.writes++
            s.data = structuredClone(farmers)
        }
    })
}

/** 결정적 난수 — 호출마다 다른 10바이트 */
function seqBytes() {
    let n = 0
    return (/** @type {number} */ len) => { n++; return Array.from({ length: len }, (_, i) => (n * 7 + i * 3) % 256) }
}

function spyLogger() {
    return { warn: vi.fn() }
}

/** @param {any} [over] */
function opts(over = {}) {
    return { mode: 'form', sampleType: '토양', year: 2027, device: 'dev-1', now: NOW,
        store: memoryStore(), randomBytes: seqBytes(), logger: spyLogger(), ...over }
}

let seq = 0
/** @param {any} [over] */
const rec = (over = {}) => ({ id: `log-${++seq}`, name: '김철수', phoneNumber: '010-1234-5678',
    address: '봉화군 봉화읍', date: '2027-01-05', createdAt: NEW_AT, ...over })

/** @param {string} id @param {any} [over] */
const master = (id, over = {}) => ({ id, basis: 'applicant', name: '김철수', phoneDigits: '01012345678',
    applicantType: '개인', aliases: [], createdAt: '2027-01-02T00:00:00.000Z', mergedInto: null, ...over })

function permutations(/** @type {any[]} */ arr) {
    if (arr.length <= 1) return [arr]
    return arr.flatMap((x, i) => permutations([...arr.slice(0, i), ...arr.slice(i + 1)]).map((p) => [x, ...p]))
}

describe('경계 전 레코드', () => {
    it('손대지 않는다 — 같은 객체, farmer 필드 없음, 저장소도 읽지 않는다', () => {
        const o = opts()
        const records = [rec({ createdAt: BEFORE_AT }), rec({ createdAt: BEFORE_AT })]
        const before = structuredClone(records)
        const r = L.linkGroup(records, o)
        expect(r).toMatchObject({ status: 'before', farmerId: null, created: false, review: [] })
        expect(r.records).toBe(records)
        expect(records).toEqual(before)
        for (const x of r.records) expect(Object.keys(x).filter((k) => k.startsWith('farmer'))).toEqual([])
        expect(o.store.reads).toBe(0)
        expect(o.store.writes).toBe(0)
    })

    it('가져오기도 경계 전이면 접수일자와 무관하게 손대지 않는다', () => {
        const records = [rec({ createdAt: BEFORE_AT, date: '2027-03-01' })]
        expect(L.linkGroup(records, opts({ mode: 'import' })).records).toBe(records)
    })

    it('createdAt 해석 불가 → 건너뜀 + 경고, 필드 없음', () => {
        const o = opts()
        const records = [rec({ createdAt: '2027-01-05' })]
        const r = L.linkGroup(records, o)
        expect(r).toMatchObject({ status: 'skipped', reason: 'created-at-invalid', review: ['created-at-invalid'] })
        expect(r.records).toBe(records)
        expect(o.logger.warn).toHaveBeenCalledTimes(1)
    })

    it('그룹 안에서 경계 전후가 섞이면 건너뜀 + 경고', () => {
        const o = opts()
        const r = L.linkGroup([rec({ createdAt: BEFORE_AT }), rec()], o)
        expect(r).toMatchObject({ status: 'skipped', reason: 'group-era-mixed' })
        expect(r.records.some((x) => 'farmerId' in x)).toBe(false)
        expect(o.store.reads).toBe(0)
    })
})

describe('새 농가 · 그룹', () => {
    it('그룹 전체에 같은 새 ID, 마스터에 createdBy·오프셋 ISO와 함께 추가, 입력은 바꾸지 않는다', () => {
        const o = opts({ sampleType: '물' })
        const records = [rec({ name: ' 김철수 ' }), rec(), rec()]
        const before = structuredClone(records)
        const r = L.linkGroup(records, o)
        expect(r).toMatchObject({ status: 'linked', reason: 'no-match', created: true, review: [] })
        expect(F.isValidFarmerId(r.farmerId)).toBe(true)
        expect(r.records.map((x) => x.farmerId)).toEqual([r.farmerId, r.farmerId, r.farmerId])
        expect(r.records.every((x) => x.farmerBasis === 'applicant' && !('farmerReview' in x))).toBe(true)
        expect(records).toEqual(before)
        expect(o.store.writes).toBe(1)
        expect(o.store.data).toEqual([{
            id: r.farmerId, basis: 'applicant', name: '김철수', phoneDigits: '01012345678', applicantType: null,
            address: '봉화군 봉화읍', aliases: [], mergedInto: null,
            createdAt: '2027-01-05T01:00:00.000Z', updatedAt: '2027-01-05T01:00:00.000Z',
            createdBy: { device: 'dev-1', sampleType: '물', year: 2027, logId: records[0].id }
        }])
        expect(F.entryTimeMs(o.store.data[0].createdAt)).toBe(NOW)
    })

    it('정확 일치 1건 → 재사용, 마스터를 쓰지 않는다', () => {
        const o = opts({ sampleType: '물', store: memoryStore([master('FM-AAAAA-AAAAA')]) })
        const r = L.linkGroup([rec({ applicantType: '개인' }), rec({ applicantType: '개인' })], o)
        expect(r).toMatchObject({ status: 'linked', reason: 'exact', farmerId: 'FM-AAAAA-AAAAA', created: false, review: [] })
        expect(r.records.every((x) => x.farmerId === 'FM-AAAAA-AAAAA')).toBe(true)
        expect(o.store.writes).toBe(0)
    })

    it('새 ID는 로컬 마스터의 ID와 겹치지 않는다', () => {
        const zeros = () => (/** @type {number} */ n) => new Array(n).fill(0)
        let calls = 0
        const bytes = (/** @type {number} */ n) => (++calls === 1 ? zeros()(n) : new Array(n).fill(1))
        const o = opts({ randomBytes: bytes, store: memoryStore([master('FM-00000-00000', { name: '다른이' })]) })
        expect(L.linkGroup([rec()], o).farmerId).toBe('FM-11111-11111')
    })

    it('ID 생성이 연달아 충돌하면 미연결 + 경고(예외 없음)', () => {
        const o = opts({ randomBytes: (/** @type {number} */ n) => new Array(n).fill(0),
            store: memoryStore([master('FM-00000-00000', { name: '다른이' })]) })
        const r = L.linkGroup([rec()], o)
        expect(r).toMatchObject({ status: 'unlinked', reason: 'id-generation-failed', farmerId: null })
        expect(r.records[0].farmerUnlinked).toEqual({ reason: 'id-generation-failed' })
        expect(o.store.writes).toBe(0)
        expect(o.logger.warn).toHaveBeenCalledTimes(1)
    })
})

describe('같은 가져오기 배치', () => {
    const IMPORT = { mode: 'import', sampleType: '물' }

    it('두 행이 같은 새 농가를 공유한다 — 마스터에 1건, 확인 사유도 같다', () => {
        const o = opts(IMPORT)
        const [a, b] = L.linkGroups([[rec()], [rec({ phoneNumber: '01012345678', applicantType: '개인' })]], o)
        expect(a).toMatchObject({ status: 'linked', created: true, reason: 'no-match', review: ['no-match'] })
        expect(b).toMatchObject({ status: 'linked', created: false, farmerId: a.farmerId, review: ['no-match'] })
        expect(b.records[0].farmerReview.reasons).toEqual(['no-match'])
        expect(o.store.data).toHaveLength(1)
        expect(o.store.reads).toBe(1)
    })

    it('입력 순서와 무관 — 같은 키끼리 ID 하나, 키마다 생성 1건, 확인 여부 동일', () => {
        const rows = [rec(), rec({ name: '이영희', phoneNumber: '010-2222-3333' }), rec(), rec({ name: '이영희', phoneNumber: '010-2222-3333' })]
        for (const p of permutations(rows)) {
            const o = opts(IMPORT)
            const res = L.linkGroups(p.map((x) => [x]), o)
            /** @type {Map<string, Set<string>>} */
            const byName = new Map()
            for (const [i, r] of res.entries()) {
                const k = p[i].name
                if (!byName.has(k)) byName.set(k, new Set())
                byName.get(k)?.add(r.farmerId)
                expect(r.review.length > 0).toBe(true)
            }
            expect([...byName.values()].map((s) => s.size)).toEqual([1, 1])
            expect(res.filter((r) => r.created)).toHaveLength(2)
            expect(o.store.data).toHaveLength(2)
        }
    })

    it('기존 마스터의 정확 일치 1건은 가져오기에서도 확인 없이 재사용', () => {
        const o = opts({ ...IMPORT, store: memoryStore([master('FM-AAAAA-AAAAA', { applicantType: null })]) })
        expect(L.linkGroup([rec()], o)).toMatchObject({ status: 'linked', farmerId: 'FM-AAAAA-AAAAA', review: [] })
    })
})

describe('마스터 손상 — 미연결 + 경고, 예외 없음 (소유자, 2026-12-10)', () => {
    const cases = [
        ['같은 ID 2건', [master('FM-AAAAA-AAAAA'), master('FM-AAAAA-AAAAA', { name: '다른이' })], 'master-corrupt'],
        ['ID 형식 오류', [master('FM-0000')], 'master-corrupt'],
        ['mergedInto 있음', [master('FM-AAAAA-AAAAA', { mergedInto: 'FM-BBBBB-BBBBB' })], 'master-corrupt'],
        ['전화가 빈 신청인 마스터', [master('FM-AAAAA-AAAAA', { phoneDigits: '' })], 'master-corrupt'],
        ['createdAt 해석 불가', [master('FM-AAAAA-AAAAA', { createdAt: '2027-01-02' })], 'master-corrupt'],
        ['배열이 아님', { id: 'FM-AAAAA-AAAAA' }, 'master-corrupt'],
        ['빈 슬롯', [, master('FM-AAAAA-AAAAA')], 'master-corrupt'] // eslint-disable-line no-sparse-arrays
    ]
    it.each(cases)('%s', (_label, data, reason) => {
        const store = memoryStore([])
        store.data = data
        const o = opts({ store })
        const records = [rec(), rec()]
        let r
        expect(() => { r = L.linkGroup(records, o) }).not.toThrow()
        expect(r).toMatchObject({ status: 'unlinked', reason, farmerId: null, review: [reason] })
        for (const x of /** @type {any} */ (r).records) {
            expect(x.farmerUnlinked).toEqual({ reason })
            expect('farmerId' in x).toBe(false)
            expect(x.name).toBe('김철수')
        }
        expect(store.writes).toBe(0)
        expect(o.logger.warn).toHaveBeenCalledTimes(1)
    })

    it('읽기 실패(JSON 깨짐) → master-unreadable', () => {
        const o = opts({ store: memoryStore([], { failRead: true }) })
        expect(L.linkGroup([rec()], o)).toMatchObject({ status: 'unlinked', reason: 'master-unreadable' })
    })

    it('이미 ID가 붙은 그룹은 마스터가 깨져도 ID를 지우지 않는다', () => {
        const store = memoryStore([])
        store.data = [master('FM-AAAAA-AAAAA'), master('FM-AAAAA-AAAAA')]
        const records = [rec({ farmerId: 'FM-BBBBB-BBBBB', farmerBasis: 'applicant' })]
        const r = L.linkGroup(records, opts({ store }))
        expect(r).toMatchObject({ status: 'linked', farmerId: 'FM-BBBBB-BBBBB', review: ['master-corrupt'] })
        expect(r.records[0].farmerId).toBe('FM-BBBBB-BBBBB')
    })

    it('localStorage 어댑터: JSON이 깨진 값도 예외 없이 미연결', () => {
        localStorage.setItem('farmers-test-broken', '{not json')
        const o = opts({ store: L.createLocalStorageStore(localStorage, 'farmers-test-broken') })
        expect(L.linkGroup([rec()], o).reason).toBe('master-unreadable')
    })
})

describe('저장소 쓰기 실패', () => {
    it('레코드는 그대로이고 미연결로 남는다. 같은 배치 뒤 행도 다시 만들려다 미연결', () => {
        const o = opts({ mode: 'import', store: memoryStore([], { failWrite: true }) })
        const records = [rec()]
        const [a, b] = L.linkGroups([records, [rec()]], o)
        expect(a).toMatchObject({ status: 'unlinked', reason: 'storage-write-failed', created: false })
        expect(a.records[0]).toEqual({ ...records[0], farmerUnlinked: { reason: 'storage-write-failed' } })
        expect(b).toMatchObject({ status: 'unlinked', reason: 'storage-write-failed' })
        expect(o.logger.warn).toHaveBeenCalledTimes(2)
    })

    it('나중에 연결되면 farmerUnlinked를 지운다', () => {
        const first = L.linkGroup([rec()], opts({ store: memoryStore([], { failWrite: true }) }))
        const second = L.linkGroup(first.records, opts())
        expect(second.status).toBe('linked')
        expect('farmerUnlinked' in second.records[0]).toBe(false)
    })
})

describe('개인/법인 구분 (소유자, 2026-12-10)', () => {
    it('토양(구분 없음) → 구분이 있는 농가와 이으되 확인 필요', () => {
        const o = opts({ store: memoryStore([master('FM-AAAAA-AAAAA', { applicantType: '법인' })]) })
        const r = L.linkGroup([rec(), rec()], o)
        expect(r).toMatchObject({ status: 'linked', farmerId: 'FM-AAAAA-AAAAA', reason: 'applicant-type-unknown',
            review: ['applicant-type-unknown'], created: false })
        for (const x of r.records) {
            expect(x.farmerReview).toEqual({ reasons: ['applicant-type-unknown'], candidateIds: ['FM-AAAAA-AAAAA'] })
        }
    })

    it('가져온 행의 「개인」은 모름으로 본다 — 법인 농가와 이으되 확인 필요', () => {
        const o = opts({ mode: 'import', sampleType: '물', store: memoryStore([master('FM-AAAAA-AAAAA', { applicantType: '법인' })]) })
        const r = L.linkGroup([rec({ applicantType: '개인' })], o)
        expect(r).toMatchObject({ farmerId: 'FM-AAAAA-AAAAA', reason: 'applicant-type-unknown' })
    })

    it('새로 만든 마스터의 구분 — 폼은 입력값, 가져오기는 비움', () => {
        const form = opts({ sampleType: '물' })
        L.linkGroup([rec({ applicantType: '법인' })], form)
        expect(form.store.data[0].applicantType).toBe('법인')
        const imp = opts({ mode: 'import', sampleType: '물' })
        L.linkGroup([rec({ applicantType: '법인' })], imp)
        expect(imp.store.data[0].applicantType).toBe(null)
    })

    it('마스터 구분이 비어 있으면 채우지 않는다(소유자 확인 필요 — 보수적 기본값)', () => {
        const o = opts({ sampleType: '물', store: memoryStore([master('FM-AAAAA-AAAAA', { applicantType: null })]) })
        L.linkGroup([rec({ applicantType: '개인' })], o)
        expect(o.store.writes).toBe(0)
    })

    it('둘 다 알려진 개인↔법인 불일치 → 잇지 않고 새 농가 + 확인 필요', () => {
        const o = opts({ sampleType: '물', store: memoryStore([master('FM-AAAAA-AAAAA', { applicantType: '개인' })]) })
        const r = L.linkGroup([rec({ applicantType: '법인' })], o)
        expect(r).toMatchObject({ status: 'linked', created: true, reason: 'applicant-type-mismatch' })
        expect(r.farmerId).not.toBe('FM-AAAAA-AAAAA')
        expect(r.records[0].farmerReview.candidateIds).toEqual(['FM-AAAAA-AAAAA'])
    })

    it('레코드 구분이 개인·법인·빈 값 밖이면 미연결 + 경고', () => {
        const o = opts({ sampleType: '물' })
        expect(L.linkGroup([rec({ applicantType: '단체' })], o)).toMatchObject({ status: 'unlinked', reason: 'applicant-type-invalid' })
        expect(o.logger.warn).toHaveBeenCalledTimes(1)
    })
})

describe('가져온 행 접수일자 (소유자, 2026-12-10)', () => {
    it.each([
        ['2027-01-01', 'new'], ['2027-1-5', 'new'], ['2030-12-31', 'new'],
        ['2026-12-31', 'before'], ['2026-1-1', 'before'],
        ['', 'missing'], [null, 'missing'], [undefined, 'missing'],
        ['2027-02-30', 'invalid'], ['2027/01/05', 'invalid'], ['20270105', 'invalid'], [46000, 'invalid'],
        [' 2027-01-05', 'invalid'], ['2027-13-01', 'invalid'], ['2027-00-10', 'invalid']
    ])('classifyImportDate(%j) → %s', (date, want) => {
        expect(L.classifyImportDate(date)).toBe(want)
    })

    it('2027 이후 → 부여', () => {
        expect(L.linkGroup([rec({ date: '2027-01-01' })], opts({ mode: 'import' })).status).toBe('linked')
    })

    it('2027 이전 → 제외 표시, 확인 불필요, 마스터 안 씀', () => {
        const o = opts({ mode: 'import' })
        const r = L.linkGroup([rec({ date: '2026-12-31' })], o)
        expect(r).toMatchObject({ status: 'excluded', reason: 'import-date-before', review: [] })
        expect(r.records[0].farmerExcluded).toEqual({ reason: 'import-date-before' })
        expect('farmerReview' in r.records[0]).toBe(false)
        expect(o.store.reads).toBe(0)
    })

    it.each([['', 'import-date-missing'], ['2027-02-30', 'import-date-invalid']])('접수일자 %j → 제외 + 확인 필요', (date, reason) => {
        const r = L.linkGroup([rec({ date })], opts({ mode: 'import' }))
        expect(r).toMatchObject({ status: 'excluded', reason, review: [reason] })
        expect(r.records[0]).toMatchObject({ farmerExcluded: { reason }, farmerReview: { reasons: [reason], candidateIds: [] } })
        expect('farmerId' in r.records[0]).toBe(false)
    })

    it('그룹 안 한 행만 틀려도 그룹 전체 제외(틀림 > 없음 > 이전 순)', () => {
        const r = L.linkGroup([rec(), rec({ date: '' }), rec({ date: 'x' })], opts({ mode: 'import' }))
        expect(r.reason).toBe('import-date-invalid')
        expect(r.records.every((x) => x.farmerExcluded.reason === 'import-date-invalid')).toBe(true)
    })

    it('폼은 접수일자를 보지 않는다(판정은 createdAt)', () => {
        expect(L.linkGroup([rec({ date: '2026-12-31' })], opts()).status).toBe('linked')
    })

    it('이미 제외된 그룹은 다시 돌려도 그대로', () => {
        const first = L.linkGroup([rec({ date: '2026-12-31' })], opts({ mode: 'import' }))
        const again = L.linkGroup(first.records, opts())
        expect(again).toMatchObject({ status: 'excluded', reason: 'import-date-before' })
        expect(again.records).toBe(first.records)
    })

    it('제외 표시가 망가졌으면 건너뜀 + 경고', () => {
        const o = opts()
        expect(L.linkGroup([rec({ farmerExcluded: true })], o)).toMatchObject({ status: 'skipped', reason: 'group-excluded-invalid' })
        expect(o.logger.warn).toHaveBeenCalledTimes(1)
    })
})

describe('잔류농약 생산자', () => {
    const P = { sampleType: '잔류농약' }
    const prow = (/** @type {any} */ over = {}) => rec({ producerName: '박생산', producerAddress: '봉화군 물야면', ...over })

    it('생산자 기준 새 농가 — 전화 없음, 주소는 생산지', () => {
        const o = opts(P)
        const r = L.linkGroup([prow(), prow()], o)
        expect(r).toMatchObject({ status: 'linked', created: true })
        expect(r.records.every((x) => x.farmerBasis === 'producer' && x.farmerId === r.farmerId)).toBe(true)
        expect(o.store.data[0]).toMatchObject({ basis: 'producer', name: '박생산', phoneDigits: '',
            applicantType: null, address: '봉화군 물야면' })
    })

    it('같은 생산자 이름이어도 자동 재사용하지 않는다 — 같은 배치에서도 새 ID + 확인 필요', () => {
        for (const mode of ['form', 'import']) {
            const o = opts({ ...P, mode })
            const [a, b] = L.linkGroups([[prow()], [prow()]], o)
            expect(b.farmerId).not.toBe(a.farmerId)
            expect(b).toMatchObject({ created: true, reason: 'producer-name', review: ['producer-name'] })
            expect(b.records[0].farmerReview.candidateIds).toEqual([a.farmerId])
            expect(o.store.data).toHaveLength(2)
        }
    })

    it('생산자가 신청인과 같으면 신청인 기준 — 다른 타입 농가를 재사용', () => {
        const o = opts({ ...P, store: memoryStore([master('FM-AAAAA-AAAAA', { applicantType: null })]) })
        expect(L.linkGroup([prow({ producerName: '김철수' })], o)).toMatchObject({ farmerId: 'FM-AAAAA-AAAAA', reason: 'exact' })
    })
})

describe('그룹 이상 · 수정', () => {
    it('신청인 키 없음 → 미연결(마스터에 키 없는 농가를 만들지 않는다)', () => {
        const o = opts()
        const r = L.linkGroup([rec({ phoneNumber: '' })], o)
        expect(r).toMatchObject({ status: 'unlinked', reason: 'no-key', review: ['no-key'] })
        expect(o.store.writes).toBe(0)
    })

    it('그룹 안 연결 키가 다르면 미연결 + 경고', () => {
        const o = opts()
        expect(L.linkGroup([rec(), rec({ phoneNumber: '010-9999-0000' })], o)).toMatchObject({ status: 'unlinked', reason: 'group-link-mixed' })
        expect(o.store.writes).toBe(0)
    })

    it('그룹 안 farmerId가 서로 다르거나 형식 밖이면 건너뜀', () => {
        expect(L.linkGroup([rec({ farmerId: 'FM-AAAAA-AAAAA' }), rec({ farmerId: 'FM-BBBBB-BBBBB' })], opts()).reason)
            .toBe('group-farmer-id-conflict')
        expect(L.linkGroup([rec({ farmerId: 'fm-1' })], opts()).reason).toBe('group-farmer-id-conflict')
    })

    it('수정 — 키가 그대로면 기존 ID 유지(keep), 키가 바뀌면 유지 + 확인 필요', () => {
        const store = memoryStore([master('FM-AAAAA-AAAAA', { applicantType: null })])
        const same = L.linkGroup([rec({ farmerId: 'FM-AAAAA-AAAAA', farmerReview: { reasons: ['x'], candidateIds: [] } })], opts({ store }))
        expect(same).toMatchObject({ status: 'linked', farmerId: 'FM-AAAAA-AAAAA', review: [] })
        expect('farmerReview' in same.records[0]).toBe(false)
        const changed = L.linkGroup([rec({ farmerId: 'FM-AAAAA-AAAAA', phoneNumber: '010-7777-8888' })], opts({ store }))
        expect(changed).toMatchObject({ farmerId: 'FM-AAAAA-AAAAA', created: false, review: ['name-only'] })
        expect(store.writes).toBe(0)
    })
})

describe('로그에 개인정보가 없다', () => {
    it('경고 인자에 이름·전화·연결 키가 들어가지 않는다', () => {
        const logger = spyLogger()
        const broken = memoryStore([])
        broken.data = [master('FM-AAAAA-AAAAA', { phoneDigits: '' })]
        const runs = [
            () => L.linkGroup([rec()], opts({ logger, store: broken })),
            () => L.linkGroup([rec()], opts({ logger, store: memoryStore([], { failWrite: true }) })),
            () => L.linkGroup([rec(), rec({ phoneNumber: '010-9999-0000' })], opts({ logger })),
            () => L.linkGroup([rec({ applicantType: '단체' })], opts({ logger, sampleType: '물' })),
            () => L.linkGroup([rec({ createdAt: 'x' })], opts({ logger }))
        ]
        for (const run of runs) run()
        expect(logger.warn).toHaveBeenCalledTimes(runs.length)
        const text = JSON.stringify(logger.warn.mock.calls)
        for (const pii of ['김철수', '01012345678', '010-1234-5678', '1234', '9999', '봉화']) expect(text).not.toContain(pii)
    })
})

describe('비정상 입력·옵션은 던진다', () => {
    it.each([
        ['opts 없음', undefined],
        ['mode 없음', { ...opts(), mode: undefined }],
        ['mode 오류', { ...opts(), mode: 'bulk' }],
        ['sampleType 빈 값', { ...opts(), sampleType: ' ' }],
        ['year 소수', { ...opts(), year: 2027.5 }],
        ['year 문자열', { ...opts(), year: '2027' }],
        ['device 없음', { ...opts(), device: '' }],
        ['now NaN', { ...opts(), now: NaN }],
        ['store 모양 오류', { ...opts(), store: { read: () => [] } }],
        ['randomBytes 함수 아님', { ...opts(), randomBytes: 1 }],
        ['logger.warn 없음', { ...opts(), logger: {} }]
    ])('%s', (_label, o) => {
        expect(() => L.linkGroup([rec()], o)).toThrow(TypeError)
    })

    it.each([
        ['groups 배열 아님', 'x'],
        ['빈 그룹', [[]]],
        ['그룹이 배열 아님', [rec()]],
        ['레코드가 객체 아님', [[null]]],
        ['레코드 빈 슬롯', [[, rec()]]], // eslint-disable-line no-sparse-arrays
        ['레코드 id 없음', [[{ ...rec(), id: '' }]]]
    ])('%s', (_label, groups) => {
        expect(() => L.linkGroups(groups, opts())).toThrow(TypeError)
    })

    it('빈 groups는 빈 결과, 저장소를 읽지 않는다', () => {
        const o = opts()
        expect(L.linkGroups([], o)).toEqual([])
        expect(o.store.reads).toBe(0)
    })

    it('createLocalStorageStore — 저장소가 아니면 던진다, 없는 키는 빈 배열, 쓰고 읽으면 같다', () => {
        expect(() => L.createLocalStorageStore(/** @type {any} */ ({}))).toThrow(TypeError)
        const s = L.createLocalStorageStore(localStorage, 'farmers-test-rt')
        expect(s.read()).toEqual([])
        s.write([master('FM-AAAAA-AAAAA')])
        expect(s.read()).toEqual([master('FM-AAAAA-AAAAA')])
        expect(L.MASTER_KEY).toBe('farmers')
    })

    it('기본 저장소는 localStorage \'farmers\'', () => {
        localStorage.removeItem('farmers')
        const { store: _s, ...rest } = opts()
        const r = L.linkGroup([rec()], rest)
        expect(JSON.parse(String(localStorage.getItem('farmers')))[0].id).toBe(r.farmerId)
        localStorage.removeItem('farmers')
    })
})
