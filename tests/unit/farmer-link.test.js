import { describe, it, expect, vi } from 'vitest'

/** 경고에 개인정보가 없다 — 숫자 조각은 난수 UUID에도 나오므로 전화 전체와 필드 이름으로 본다 */
function expectNoPii(calls) {
    expect(JSON.stringify(calls)).not.toMatch(/김철수|010-?1234-?5678|010-?9999-?0000/)
    for (const args of calls) {
        for (const a of args) {
            if (a && typeof a === 'object') expect(Object.keys(a).filter((k) => /name|phone|key|address/i.test(k))).toEqual([])
        }
    }
}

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

    it('이미 ID가 붙은 그룹은 마스터가 깨져도 ID·근거를 지우지 않고 보류(held)', () => {
        const store = memoryStore([])
        store.data = [master('FM-AAAAA-AAAAA'), master('FM-AAAAA-AAAAA')]
        const records = [rec({ farmerId: 'FM-BBBBB-BBBBB', farmerBasis: 'applicant' }), rec()]
        const r = L.linkGroup(records, opts({ store }))
        expect(r).toMatchObject({ status: 'held', reason: 'master-corrupt', farmerId: 'FM-BBBBB-BBBBB', review: ['master-corrupt'] })
        expect(r.records[0]).toMatchObject({ farmerId: 'FM-BBBBB-BBBBB', farmerBasis: 'applicant',
            farmerReview: { reasons: ['master-corrupt'], candidateIds: [] } })
        // held는 그룹 전체 연결이 아니다 — 새 멤버에 ID를 추정해 붙이지 않는다
        expect('farmerId' in r.records[1]).toBe(false)
        expect(r.records.some((x) => 'farmerUnlinked' in x)).toBe(false)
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

    it.each([
        ['boolean', true],
        ['허용 밖 사유 (m5)', { reason: 'SYNTHETIC_PRIVATE_SENTINEL' }],
        ['빈 사유', { reason: '' }],
        ['다른 키가 섞임', { reason: 'import-date-before', extra: 1 }],
        ['배열', ['import-date-before']]
    ])('제외 표시가 망가졌으면(%s) 고정 사유로 건너뜀 + 경고, 임의 문자열을 결과에 싣지 않는다', (_label, farmerExcluded) => {
        const o = opts()
        const r = L.linkGroup([rec({ farmerExcluded })], o)
        expect(r).toMatchObject({ status: 'skipped', reason: 'group-excluded-invalid', review: ['group-excluded-invalid'] })
        expect(JSON.stringify({ ...r, records: undefined })).not.toContain('SYNTHETIC')
        expect(o.store.reads).toBe(0)
        expect(o.logger.warn).toHaveBeenCalledTimes(1)
    })

    it('그룹 안 한 행의 제외 표시만 망가져도 건너뜀', () => {
        const r = L.linkGroup([rec({ farmerExcluded: { reason: 'import-date-before' } }), rec({ farmerExcluded: { reason: 'x' } })], opts())
        expect(r.reason).toBe('group-excluded-invalid')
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

    it('수정 — 키가 그대로면 기존 ID 유지(keep), 키가 바뀌면 유지 + 확인 필요, 새 멤버도 같은 ID', () => {
        const store = memoryStore([master('FM-AAAAA-AAAAA', { applicantType: null })])
        const A = { farmerId: 'FM-AAAAA-AAAAA', farmerBasis: 'applicant' }
        const same = L.linkGroup([rec(A), rec()], opts({ store }))
        expect(same).toMatchObject({ status: 'linked', reason: 'keep', farmerId: 'FM-AAAAA-AAAAA', review: [] })
        expect(same.records.every((x) => x.farmerId === 'FM-AAAAA-AAAAA' && x.farmerBasis === 'applicant')).toBe(true)
        const changed = L.linkGroup([rec({ ...A, phoneNumber: '010-7777-8888' })], opts({ store }))
        expect(changed).toMatchObject({ farmerId: 'FM-AAAAA-AAAAA', created: false, review: ['name-only', 'existing-id-differs'] })
        expect(store.writes).toBe(0)
    })

    it('수정 — 키를 되돌리면 상태성 사유(existing-id-differs)는 사라지고 연결 확인 사유(name-only)는 남는다', () => {
        const store = memoryStore([master('FM-AAAAA-AAAAA', { applicantType: null })])
        const changed = L.linkGroup([rec({ farmerId: 'FM-AAAAA-AAAAA', farmerBasis: 'applicant', phoneNumber: '010-7777-8888' })], opts({ store }))
        const reverted = L.linkGroup(changed.records.map((x) => ({ ...x, phoneNumber: '010-1234-5678' })), opts({ store }))
        expect(reverted.review).toEqual(['name-only'])
        expect(reverted.records[0].farmerReview).toEqual({ reasons: ['name-only'], candidateIds: ['FM-AAAAA-AAAAA'] })
    })

    it('호출자가 확인 뒤 farmerReview를 지우면 다시 생기지 않는다(판정상 확인이 필요 없을 때)', () => {
        const o = opts({ mode: 'import' })
        const first = L.linkGroup([rec()], o)
        const confirmed = first.records.map(({ farmerReview: _r, ...x }) => x)
        const again = L.linkGroup(confirmed, o)
        expect(again).toMatchObject({ status: 'linked', reason: 'keep', review: [] })
        expect('farmerReview' in again.records[0]).toBe(false)
    })

    it('ID는 있는데 farmerBasis가 없거나 형식 밖이면 건너뜀', () => {
        expect(L.linkGroup([rec({ farmerId: 'FM-AAAAA-AAAAA' })], opts()).reason).toBe('group-farmer-id-conflict')
        expect(L.linkGroup([rec({ farmerId: 'FM-AAAAA-AAAAA', farmerBasis: 'farm' })], opts()).reason).toBe('group-farmer-id-conflict')
        expect(L.linkGroup([rec({ farmerId: 'FM-AAAAA-AAAAA', farmerBasis: 'applicant' }),
            rec({ farmerId: 'FM-AAAAA-AAAAA', farmerBasis: 'producer' })], opts()).reason).toBe('group-farmer-id-conflict')
    })

    it.each([
        ['객체 아님', 'x'],
        ['모르는 사유', { reasons: ['SYNTHETIC_PRIVATE_SENTINEL'], candidateIds: [] }],
        ['후보 ID 형식 오류', { reasons: ['no-match'], candidateIds: ['fm-1'] }],
        ['모르는 키', { reasons: [], candidateIds: [], note: 'x' }],
        ['reasons 없음', { candidateIds: [] }],
        ['proposedBasis 오류', { reasons: [], candidateIds: [], proposedBasis: 'farm' }]
    ])('farmerReview 모양 오류(%s) → 건너뜀, 임의 문자열을 결과에 싣지 않는다', (_label, farmerReview) => {
        const o = opts()
        const r = L.linkGroup([rec({ farmerReview })], o)
        expect(r).toMatchObject({ status: 'skipped', reason: 'group-review-invalid', review: ['group-review-invalid'] })
        expect(JSON.stringify({ ...r, records: undefined })).not.toContain('SYNTHETIC')
        expect(o.store.reads).toBe(0)
    })
})

describe('리뷰 회귀 (0ae70a0) — 저장해 다시 읽은 레코드 기준', () => {
    const A = 'FM-AAAAA-AAAAA'
    /** 호출자가 저장했다가 다시 읽은 모양(JSON 왕복) */
    const saved = (/** @type {any[]} */ records) => JSON.parse(JSON.stringify(records))

    it('M1a 기존 ID 그룹에 허용 밖 구분 → ID·근거 보존, 보류 + 확인 사유', () => {
        const o = opts({ sampleType: '물', store: memoryStore([master(A)]) })
        const r = L.linkGroup([rec({ farmerId: A, farmerBasis: 'applicant', applicantType: '단체' })], o)
        const [x] = saved(r.records)
        expect(r).toMatchObject({ status: 'held', reason: 'applicant-type-invalid', farmerId: A })
        expect(x).toMatchObject({ farmerId: A, farmerBasis: 'applicant', farmerReview: { reasons: ['applicant-type-invalid'] } })
        expect('farmerUnlinked' in x).toBe(false)
        expect(o.store.writes).toBe(0)
    })

    it('M1b 기존 ID 그룹의 연결 키가 섞임 → 모든 행 ID·근거 보존', () => {
        const o = opts({ store: memoryStore([master(A)]) })
        const r = L.linkGroup([rec({ farmerId: A, farmerBasis: 'applicant' }),
            rec({ farmerId: A, farmerBasis: 'applicant', phoneNumber: '010-2222-3333' })], o)
        expect(r).toMatchObject({ status: 'held', reason: 'group-link-mixed' })
        expect(saved(r.records).every((x) => x.farmerId === A && x.farmerBasis === 'applicant')).toBe(true)
    })

    it('신규 그룹의 같은 실패는 여전히 미연결(기존 처리와 분리)', () => {
        const r = L.linkGroup([rec(), rec({ phoneNumber: '010-2222-3333' })], opts())
        expect(r).toMatchObject({ status: 'unlinked', reason: 'group-link-mixed' })
        expect(r.records.every((x) => x.farmerUnlinked.reason === 'group-link-mixed')).toBe(true)
    })

    it('M2a 구분 모름 확인 표시는 같은 레코드를 다시 넣어도 남는다(3회)', () => {
        const o = opts({ store: memoryStore([master(A, { applicantType: '법인' })]) })
        let records = [rec()]
        for (let i = 0; i < 3; i++) {
            const r = L.linkGroup(records, o)
            records = saved(r.records)
            expect(r.review).toEqual(['applicant-type-unknown'])
            expect(records[0]).toMatchObject({ farmerId: A, farmerReview: { reasons: ['applicant-type-unknown'], candidateIds: [A] } })
        }
        expect(o.store.writes).toBe(0)
    })

    it('M2b 가져오기 no-match 확인 표시는 같은 레코드를 다시 넣어도 남는다(폼 재호출 포함)', () => {
        const o = opts({ mode: 'import' })
        const first = L.linkGroup([rec()], o)
        const again = L.linkGroup(saved(first.records), o)
        const viaForm = L.linkGroup(saved(again.records), opts({ store: o.store }))
        for (const r of [again, viaForm]) {
            expect(r).toMatchObject({ status: 'linked', reason: 'keep', farmerId: first.farmerId, review: ['no-match'] })
            expect(r.records[0].farmerReview.reasons).toEqual(['no-match'])
        }
        expect(o.store.writes).toBe(1)
    })

    it('M3 keep이면 직원 확인 없이 연결 근거를 바꾸지 않는다 — 제안만 확인 표시에', () => {
        const store = memoryStore([master(A)])
        const r = L.linkGroup([rec({ farmerId: A, farmerBasis: 'applicant', producerName: '박생산' })],
            opts({ sampleType: '잔류농약', store }))
        const [x] = saved(r.records)
        expect(r).toMatchObject({ status: 'linked', reason: 'keep', farmerId: A, review: ['basis-changed'] })
        expect(x).toMatchObject({ farmerId: A, farmerBasis: 'applicant',
            farmerReview: { reasons: ['basis-changed'], proposedBasis: 'producer' } })
        expect(store.writes).toBe(0)
        expect(store.data[0].basis).toBe('applicant')
    })

    it('M3 반대 방향(생산자 → 신청인)도 근거를 바꾸지 않는다, 되돌리면 basis-changed는 사라진다', () => {
        const P = master('FM-PPPPP-PPPPP', { basis: 'producer', name: '박생산', phoneDigits: '', applicantType: null })
        const store = memoryStore([P])
        const base = { farmerId: P.id, farmerBasis: 'producer' }
        const moved = L.linkGroup([rec({ ...base, producerName: '' })], opts({ sampleType: '잔류농약', store }))
        expect(moved.records[0].farmerBasis).toBe('producer')
        expect(moved.records[0].farmerReview).toMatchObject({ reasons: ['basis-changed'], proposedBasis: 'applicant' })
        const back = L.linkGroup(saved(moved.records).map((x) => ({ ...x, producerName: '박생산' })), opts({ sampleType: '잔류농약', store }))
        expect(back.review).toEqual(['producer-name', 'existing-id-differs'])
        expect('proposedBasis' in back.records[0].farmerReview).toBe(false)
    })

    it('ID가 없는 레코드에 남은 연결 확인 사유도 새 연결에서 지우지 않는다(상태성 사유는 지운다)', () => {
        const o = opts({ store: memoryStore([master(A, { applicantType: null })]) })
        const r = L.linkGroup([rec({ farmerReview: { reasons: ['no-match', 'master-corrupt'], candidateIds: ['FM-BBBBB-BBBBB'] } })], o)
        expect(r).toMatchObject({ status: 'linked', reason: 'exact', farmerId: A, review: ['no-match'] })
        expect(r.records[0].farmerReview).toEqual({ reasons: ['no-match'], candidateIds: ['FM-BBBBB-BBBBB', A] })
    })

    it('m4 다시 읽을 수 없는 now는 어떤 그룹도 처리하기 전에 TypeError, 저장소 미사용', () => {
        for (const now of [Date.UTC(10000, 0, 1), 8.64e15 + 1, -8.64e15 - 1]) {
            const o = opts({ now })
            expect(() => L.linkGroups([[rec()], [rec()]], o)).toThrow(TypeError)
            expect([o.store.reads, o.store.writes]).toEqual([0, 0])
        }
    })

    it('m4 경계 안 now로 만든 마스터는 다음 호출이 손상으로 보지 않는다', () => {
        const o = opts({ now: Date.UTC(9999, 11, 31, 23, 59, 59, 999) })
        L.linkGroup([rec()], o)
        expect(L.linkGroup([rec()], o)).toMatchObject({ status: 'linked', created: false })
    })

    it('m5 허용 밖 제외 사유는 정상 제외로 승격되지 않는다', () => {
        const r = L.linkGroup([rec({ farmerExcluded: { reason: 'SYNTHETIC_PRIVATE_SENTINEL' } })], opts())
        expect(r.status).toBe('skipped')
        expect(r.reason).toBe('group-excluded-invalid')
    })
})

describe('2차 리뷰 (01016f2) — 저장해 다시 읽은 레코드 기준', () => {
    const A = 'FM-AAAAA-AAAAA'
    const saved = (/** @type {any[]} */ records) => JSON.parse(JSON.stringify(records))

    it('N1 no-key는 상태성 사유 — 키가 없으면 다시 붙고, 키를 채우면 연결되며 사라진다', () => {
        const o = opts()
        const first = L.linkGroup([rec({ phoneNumber: '' })], o)
        expect(first).toMatchObject({ status: 'unlinked', reason: 'no-key', review: ['no-key'] })
        expect(saved(first.records)[0]).toEqual(expect.objectContaining({ farmerUnlinked: { reason: 'no-key' } }))
        expect('farmerReview' in first.records[0]).toBe(false)
        const still = L.linkGroup(saved(first.records), o)
        expect(still).toMatchObject({ status: 'unlinked', review: ['no-key'] })
        const fixed = L.linkGroup(saved(still.records).map((x) => ({ ...x, phoneNumber: '010-1234-5678' })), o)
        expect(fixed).toMatchObject({ status: 'linked', created: true, review: [] })
        expect(['farmerUnlinked', 'farmerReview'].some((k) => k in fixed.records[0])).toBe(false)
    })

    it('N1 미연결 레코드의 확인 표시는 이전 연결 확인 사유만 남긴다(상태성 사유·제안은 지운다)', () => {
        const prior = { reasons: ['no-match', 'master-corrupt', 'no-key'], candidateIds: [A], proposedBasis: 'producer' }
        const r = L.linkGroup([rec({ phoneNumber: '', farmerReview: prior })], opts())
        expect(r).toMatchObject({ status: 'unlinked', review: ['no-match', 'no-key'] })
        expect(saved(r.records)[0].farmerReview).toEqual({ reasons: ['no-match'], candidateIds: [A] })
        const onlyState = L.linkGroup([rec({ phoneNumber: '', farmerReview: { reasons: ['master-corrupt'], candidateIds: [] } })], opts())
        expect('farmerReview' in onlyState.records[0]).toBe(false)
    })

    it('N2 마스터 장애로 보류돼도 레코드만으로 알 수 있는 근거 변경·제안은 남는다', () => {
        const store = memoryStore([master(A)])
        const o = opts({ sampleType: '잔류농약', store })
        const first = L.linkGroup([rec({ farmerId: A, farmerBasis: 'applicant', producerName: '박생산' })], o)
        expect(first.records[0].farmerReview).toMatchObject({ reasons: ['basis-changed'], proposedBasis: 'producer' })
        store.data = [master(A), master(A)]
        const held = L.linkGroup(saved(first.records), o)
        expect(held).toMatchObject({ status: 'held', reason: 'master-corrupt', farmerId: A,
            review: ['basis-changed', 'master-corrupt'] })
        expect(saved(held.records)[0]).toMatchObject({ farmerId: A, farmerBasis: 'applicant',
            farmerReview: { reasons: ['basis-changed', 'master-corrupt'], proposedBasis: 'producer' } })
        store.data = [master(A)]
        const recovered = L.linkGroup(saved(held.records), o)
        expect(recovered).toMatchObject({ status: 'linked', reason: 'keep', review: ['basis-changed'] })
        expect(recovered.records[0].farmerReview).toMatchObject({ proposedBasis: 'producer' })
        expect(store.writes).toBe(0)
    })

    it('N2 보류 중 근거를 되돌리면 basis-changed·제안이 사라진다', () => {
        const store = memoryStore([master(A)])
        const o = opts({ sampleType: '잔류농약', store })
        const first = L.linkGroup([rec({ farmerId: A, farmerBasis: 'applicant', producerName: '박생산' })], o)
        store.data = [master(A), master(A)]
        const held = L.linkGroup(saved(first.records).map((x) => ({ ...x, producerName: '' })), o)
        expect(held).toMatchObject({ status: 'held', review: ['master-corrupt'] })
        expect(held.records[0].farmerReview).toEqual({ reasons: ['master-corrupt'], candidateIds: [] })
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
            () => L.linkGroup([rec({ createdAt: 'x' })], opts({ logger })),
            // 보류(기존 ID 유지) 경로 — 마스터 손상, 허용 밖 구분
            () => L.linkGroup([rec({ farmerId: 'FM-AAAAA-AAAAA', farmerBasis: 'applicant' })], opts({ logger, store: broken })),
            () => L.linkGroup([rec({ farmerId: 'FM-AAAAA-AAAAA', farmerBasis: 'applicant', applicantType: '단체' })],
                opts({ logger, sampleType: '물' }))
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
        ['now 문자열', { ...opts(), now: String(NOW) }],
        ['now 소수 ms', { ...opts(), now: NOW + 0.5 }],
        ['now 5자리 연도 (m4)', { ...opts(), now: Date.UTC(10000, 0, 1) }],
        ['now Date 범위 밖 (m4)', { ...opts(), now: 8.64e15 + 1 }],
        ['store 모양 오류', { ...opts(), store: { read: () => [] } }],
        ['randomBytes 함수 아님', { ...opts(), randomBytes: 1 }],
        ['logger.warn 없음', { ...opts(), logger: {} }]
    ])('%s', (_label, o) => {
        expect(() => L.linkGroup([rec()], o)).toThrow(TypeError)
        if (o && o.store && 'writes' in o.store) expect([o.store.reads, o.store.writes]).toEqual([0, 0])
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

describe('T3 선택(opts.choice) — SAMPL-1-193 §1.4', () => {
    const A = 'FM-AAAAA-AAAAA'
    const B = 'FM-BBBBB-BBBBB'
    const X = 'FM-XXXXX-XXXXX'
    // 이름만 같은 기존 농가(번호 다름)
    const other = (id, over = {}) => master(id, { phoneDigits: '01099990000', ...over })
    const input = (over = {}) => rec({ applicantType: '개인', ...over })
    const sigOf = (r) => {
        const l = F.resolveFarmerLink(r, '토양')
        return `${l.basis}\u0000${l.key}\u0000${r.applicantType || ''}`
    }
    /** 미리보기(쓰기 없음)로 증거를 만든다 */
    function evidence(records, store) {
        const r = L.linkGroup(records, opts({ store: { read: () => store.read(), write() {} } }))
        const d = r.decision
        return { current: { reason: d.reason, candidateIds: d.candidateIds, basis: d.basis, signature: sigOf(records[0]) } }
    }
    const roundTrip = (x) => JSON.parse(JSON.stringify(x))

    it('decision은 이번 판정의 후보만 — 레코드의 과거 후보와 섞이지 않는다', () => {
        const store = memoryStore([other(B)])
        const r = L.linkGroup([input({ farmerReview: { reasons: ['name-only'], candidateIds: [A] } })], opts({ store }))
        expect(r.decision).toEqual({ reason: 'name-only', action: 'new', candidateIds: [B], basis: 'applicant',
            farmerId: null, typeRelations: { [B]: 'same' } })
        expect(r.records[0].farmerReview.candidateIds.sort()).toEqual([A, B])
    })

    it('choice 없음 = 기존 필드·동작 그대로(alias 필드 없음)', () => {
        const store = memoryStore([other(A)])
        const r = L.linkGroup([input()], opts({ store }))
        expect(r).toMatchObject({ status: 'linked', reason: 'name-only', created: true })
        expect(r.alias).toBeUndefined()
        expect(r.records[0].farmerReview).toEqual({ reasons: ['name-only'], candidateIds: [A] })
    })

    it('후보 선택(같은 사유) → 고른 ID, 이번 사유 제거, 별칭 추가(현재 값 불변, updatedAt)', () => {
        const store = memoryStore([other(A)])
        const recs = [input(), input()]
        const ev = evidence(recs, store)
        const r = roundTrip(L.linkGroup(recs, opts({ store, choice: { kind: 'farmer', farmerId: A, confirmed: true, evidence: ev } })))
        expect(r).toMatchObject({ status: 'linked', reason: 'chosen', farmerId: A, created: false, alias: 'added' })
        for (const x of r.records) {
            expect(x.farmerId).toBe(A)
            expect(x.farmerBasis).toBe('applicant')
            expect(x.farmerReview).toBeUndefined()
        }
        const m = store.data[0]
        expect(m).toMatchObject({ name: '김철수', phoneDigits: '01099990000', updatedAt: new Date(NOW).toISOString() })
        expect(m.aliases).toEqual([{ name: '김철수', phoneDigits: '01012345678', until: null }])
        expect(store.data).toHaveLength(1)
    })

    it('과거·현재 같은 사유가 겹치면 이번 확인은 이번 것만 지운다(과거 사유·후보 보존)', () => {
        const store = memoryStore([other(A)])
        const recs = [input({ farmerReview: { reasons: ['name-only'], candidateIds: [X] } })]
        const ev = evidence(recs, store)
        const r = L.linkGroup(recs, opts({ store, choice: { kind: 'new', confirmed: true, evidence: ev } }))
        expect(r.created).toBe(true)
        expect(r.records[0].farmerReview).toEqual({ reasons: ['name-only'], candidateIds: [X] })
    })

    it('「새 농가」 확인 → 새 ID, 이번 표시 없음 / 미확인(Esc) → 새 ID + 이번 사유·후보', () => {
        const store = memoryStore([other(A)])
        const ev = evidence([input()], store)
        const ok = L.linkGroup([input()], opts({ store, choice: { kind: 'new', confirmed: true, evidence: ev } }))
        expect(ok.created).toBe(true)
        expect(ok.records[0].farmerReview).toBeUndefined()
        const esc = L.linkGroup([input()], opts({ store: memoryStore([other(A)]),
            choice: { kind: 'new', confirmed: false, evidence: ev } }))
        expect(esc.records[0].farmerReview).toEqual({ reasons: ['name-only'], candidateIds: [A] })
    })

    it('마지막 후보가 사라짐 → 후보 선택은 새 ID + 증거 승계 + candidate-missing, 확인은 표시 없음', () => {
        const store = memoryStore([other(A)])
        const ev = evidence([input()], store)
        store.data = []
        const chosen = L.linkGroup([input()], opts({ store, choice: { kind: 'farmer', farmerId: A, confirmed: true, evidence: ev } }))
        expect(chosen).toMatchObject({ status: 'linked', reason: 'candidate-missing', created: true })
        expect(chosen.records[0].farmerReview).toEqual({ reasons: ['name-only'], candidateIds: [A] })
        store.data = []
        const esc = L.linkGroup([input()], opts({ store, choice: { kind: 'new', confirmed: false, evidence: ev } }))
        expect(esc.records[0].farmerReview).toEqual({ reasons: ['name-only'], candidateIds: [A] })
        store.data = []
        const conf = L.linkGroup([input()], opts({ store, choice: { kind: 'new', confirmed: true, evidence: ev } }))
        expect(conf.records[0].farmerReview).toBeUndefined()
    })

    it('사유 전이(name-only → applicant-type-mismatch): 고른 ID면 연결하되 새 사유 유지 / 새 농가 확인은 새 사유 + 승계', () => {
        const store = memoryStore([other(A)])
        const ev = evidence([input()], store)
        // 그사이 다른 창이 A에 입력 번호를 별칭으로 더했고 A는 법인
        store.data = [other(A, { applicantType: '법인', aliases: [{ name: '김철수', phoneDigits: '01012345678', until: null }] })]
        const chosen = L.linkGroup([input()], opts({ store, choice: { kind: 'farmer', farmerId: A, confirmed: true, evidence: ev } }))
        expect(chosen.farmerId).toBe(A)
        expect(chosen.records[0].farmerReview.reasons).toEqual(expect.arrayContaining(['applicant-type-mismatch']))
        const conf = L.linkGroup([input()], opts({ store, choice: { kind: 'new', confirmed: true, evidence: ev } }))
        expect(conf.created).toBe(true)
        expect(conf.records[0].farmerReview.reasons.sort()).toEqual(['applicant-type-mismatch', 'name-only'])
    })

    it('그사이 정확 일치가 생기면 자동 재사용 우선 — 선택 무시, 증거 승계', () => {
        const store = memoryStore([other(A)])
        const ev = evidence([input()], store)
        store.data.push(master(B))
        const r = L.linkGroup([input()], opts({ store, choice: { kind: 'new', confirmed: true, evidence: ev } }))
        expect(r).toMatchObject({ status: 'linked', reason: 'exact', farmerId: B, created: false })
        expect(r.records[0].farmerReview).toEqual({ reasons: ['name-only'], candidateIds: [A, B] })
    })

    it('마스터 손상·mergedInto → 미연결 + 증거 승계', () => {
        for (const bad of [[{ id: 'broken' }], [other(A, { mergedInto: B })]]) {
            const ev = evidence([input()], memoryStore([other(A)]))
            const r = L.linkGroup([input()], opts({ store: memoryStore(bad),
                choice: { kind: 'farmer', farmerId: A, confirmed: true, evidence: ev } }))
            expect(r).toMatchObject({ status: 'unlinked', reason: 'master-corrupt' })
            expect(r.records[0].farmerReview).toEqual({ reasons: ['name-only'], candidateIds: [A] })
        }
    })

    it('새 농가 쓰기 실패 → 미연결 + 증거 승계', () => {
        const ev = evidence([input()], memoryStore([other(A)]))
        const r = L.linkGroup([input()], opts({ store: memoryStore([other(A)], { failWrite: true }),
            choice: { kind: 'new', confirmed: true, evidence: ev } }))
        expect(r).toMatchObject({ status: 'unlinked', reason: 'storage-write-failed' })
        expect(r.records[0].farmerReview).toEqual({ reasons: ['name-only'], candidateIds: [A] })
    })

    it('별칭 쓰기 예외 → 연결 유지 + alias-write-failed 경고(개인정보 없음)', () => {
        const store = memoryStore([other(A)], { failWrite: true })
        const ev = evidence([input()], store)
        const logger = spyLogger()
        const r = L.linkGroup([input()], opts({ store, logger, choice: { kind: 'farmer', farmerId: A, confirmed: true, evidence: ev } }))
        expect(r).toMatchObject({ status: 'linked', farmerId: A, alias: 'failed' })
        expect(logger.warn.mock.calls.map((c) => c[1].reason)).toEqual(['alias-write-failed'])
        expectNoPii(logger.warn.mock.calls)
    })

    it('별칭 쓰기에서 마스터를 합칠 수 없음(MASTER_CONFLICT) → 미연결 storage-write-failed + 승계', () => {
        const store = memoryStore([other(A)])
        const ev = evidence([input()], store)
        store.write = () => { const e = new Error('x'); e.name = L.MASTER_CONFLICT; throw e }
        const r = L.linkGroup([input()], opts({ store, choice: { kind: 'farmer', farmerId: A, confirmed: true, evidence: ev } }))
        expect(r).toMatchObject({ status: 'unlinked', reason: 'storage-write-failed' })
        expect(r.records[0].farmerReview).toEqual({ reasons: ['name-only'], candidateIds: [A] })
    })

    it('생산자·구분 불일치 선택은 별칭을 만들지 않는다(같은 키)', () => {
        const prod = master(A, { basis: 'producer', name: '박생산', phoneDigits: '', applicantType: null })
        const store = memoryStore([prod])
        const recs = [input({ producerName: '박생산' })]
        const l = F.resolveFarmerLink(recs[0], '잔류농약')
        const pre = L.linkGroup(recs, opts({ sampleType: '잔류농약', store: { read: () => store.read(), write() {} } }))
        const ev = { current: { ...pre.decision, signature: `${l.basis}\u0000${l.key}\u0000개인` } }
        delete ev.current.action
        const r = L.linkGroup(recs, opts({ sampleType: '잔류농약', store,
            choice: { kind: 'farmer', farmerId: A, confirmed: true, evidence: ev } }))
        expect(r).toMatchObject({ farmerId: A, reason: 'chosen' })
        expect(r.alias).toBeUndefined()
        expect(store.writes).toBe(0)
    })

    it('서명이 다르면 고른 ID가 아직 후보여도 쓰지 않는다(choice-stale — 새 ID + 현재 사유 + 증거 승계)', () => {
        const store = memoryStore([other(A)])
        const ev = evidence([input()], store)
        ev.current.signature = 'applicant\u0000다른|01000000000\u0000개인'
        const r = L.linkGroup([input()], opts({ store, choice: { kind: 'farmer', farmerId: A, confirmed: true, evidence: ev } }))
        expect(r).toMatchObject({ reason: 'choice-stale', created: true })
        expect(r.farmerId).not.toBe(A)
        expect(r.records[0].farmerReview).toEqual({ reasons: ['name-only'], candidateIds: [A] })
    })

    it('기존 ID가 있는 그룹에는 선택을 쓰지 않는다(keep)', () => {
        const store = memoryStore([other(A), master(B)])
        const ev = evidence([input()], memoryStore([other(A)]))
        const r = L.linkGroup([input({ farmerId: B, farmerBasis: 'applicant' })],
            opts({ store, choice: { kind: 'farmer', farmerId: A, confirmed: true, evidence: ev } }))
        expect(r).toMatchObject({ reason: 'keep', farmerId: B })
    })

    it('형식이 틀린 choice는 던진다', () => {
        expect(() => L.linkGroup([input()], opts({ choice: { kind: 'farmer', farmerId: 'x', confirmed: true,
            evidence: { current: { reason: 'name-only', candidateIds: [], basis: 'applicant', signature: '' } } } }))).toThrow(TypeError)
    })
})

describe('M1b — 미리보기가 reuse였던 선택(§1.4 둘째 표)', () => {
    const A = 'FM-AAAAA-AAAAA'
    const B = 'FM-BBBBB-BBBBB'
    const X = 'FM-XXXXX-XXXXX'
    const input = (over = {}) => rec({ applicantType: '개인', ...over })
    const at = (d) => `2027-01-0${d}T00:00:00.000Z`
    const sigOf = (r) => {
        const l = F.resolveFarmerLink(r, '토양')
        return `${l.basis}\u0000${l.key}\u0000${r.applicantType || ''}`
    }
    /** 미리보기(쓰기 없음) → FarmerFormLink가 만드는 것과 같은 증거 */
    function preview(store, records = [input()]) {
        const r = L.linkGroup(records, opts({ store: { read: () => store.read(), write() {} } }))
        const d = r.decision
        return { r, ev: { current: { reason: d.reason, action: d.action, autoId: d.action === 'reuse' ? d.farmerId : null,
            candidateIds: d.candidateIds, basis: d.basis, signature: sigOf(records[0]) } } }
    }
    const roundTrip = (x) => JSON.parse(JSON.stringify(x))
    const link = (store, choice, records = [input()]) => L.linkGroup(records, opts({ store, choice }))
    const unknownStore = () => memoryStore([master(A, { applicantType: null })])
    const multiStore = () => memoryStore([master(B, { createdAt: at(3) }), master(A, { createdAt: at(2) })])

    it('decision.farmerId = registry 규칙(같은 구분 우선 → byAge, 같은 시각은 id 순)', () => {
        expect(preview(multiStore()).r.decision).toMatchObject({ action: 'reuse', reason: 'exact-multiple', farmerId: A })
        const tie = memoryStore([master(B, { createdAt: at(2) }), master(A, { createdAt: at(2) })])
        expect(preview(tie).r.decision.farmerId).toBe(A)
        // 더 이른 구분 다른 X가 candidateIds[0] — 자동 농가는 구분 모름 B
        const mixed = memoryStore([master(X, { applicantType: '법인', createdAt: at(1) }), master(B, { applicantType: null, createdAt: at(3) })])
        const d = preview(mixed).r.decision
        expect(d).toMatchObject({ reason: 'applicant-type-unknown', farmerId: B, candidateIds: [X, B] })
        expect(d.typeRelations).toEqual({ [X]: 'different', [B]: 'unknown' })
    })

    describe('구분 모름(b)', () => {
        it('자동 농가 확인 → 같은 ID, 이번 표시 제거(Q-a), 마스터 쓰기 없음', () => {
            const store = unknownStore()
            const { ev } = preview(store)
            const r = link(store, { kind: 'farmer', farmerId: A, confirmed: true, evidence: ev })
            expect(r).toMatchObject({ status: 'linked', farmerId: A, created: false, reason: 'chosen' })
            expect(r.alias).toBeUndefined()
            expect(roundTrip(r.records)[0].farmerReview).toBeUndefined()
            expect(store.writes).toBe(0)
        })
        it('auto(Esc) → 같은 ID + 구분 모름 표시 유지', () => {
            const store = unknownStore()
            const r = link(store, { kind: 'auto', confirmed: false, evidence: preview(store).ev })
            expect(r).toMatchObject({ farmerId: A, created: false })
            expect(r.records[0].farmerReview).toEqual({ reasons: ['applicant-type-unknown'], candidateIds: [A] })
            expect(store.writes).toBe(0)
        })
        it('「새 농가」 확인 → 새 ID, 이번 표시 없음', () => {
            const store = unknownStore()
            const r = link(store, { kind: 'new', confirmed: true, evidence: preview(store).ev })
            expect(r.created).toBe(true)
            expect(r.farmerId).not.toBe(A)
            expect(r.records[0].farmerReview).toBeUndefined()
            expect(store.data).toHaveLength(2)
        })
        it('새 농가 미확인(옛 picker 값)은 auto와 같다 — 새 ID를 만들지 않는다', () => {
            const store = unknownStore()
            const r = link(store, { kind: 'new', confirmed: false, evidence: preview(store).ev })
            expect(r).toMatchObject({ farmerId: A, created: false })
        })
        it('auto는 confirmed=true일 수 없다', () => {
            const store = unknownStore()
            expect(() => link(store, { kind: 'auto', confirmed: true, evidence: preview(store).ev })).toThrow(TypeError)
        })
    })

    describe('정확 일치 여럿(c)', () => {
        it('auto → 가장 이른 A + exact-multiple 표시가 새로 남음(Q-b). choice 없음(T1)은 표시 없음', () => {
            const store = multiStore()
            const plain = link(multiStore(), undefined)
            expect(plain.farmerId).toBe(A)
            expect(plain.records[0].farmerReview).toBeUndefined()
            const r = link(store, { kind: 'auto', confirmed: false, evidence: preview(store).ev })
            expect(r).toMatchObject({ farmerId: A, created: false })
            expect(r.records[0].farmerReview).toEqual({ reasons: ['exact-multiple'], candidateIds: [A, B] })
        })
        it('다른 후보 B 선택 → B(자동 재사용을 이김), 별칭·쓰기 없음', () => {
            const store = multiStore()
            const r = link(store, { kind: 'farmer', farmerId: B, confirmed: true, evidence: preview(store).ev })
            expect(r).toMatchObject({ farmerId: B, reason: 'chosen', created: false })
            expect(r.records[0].farmerReview).toBeUndefined()
            expect(store.writes).toBe(0)
            expect(store.data.find((f) => f.id === B).aliases).toEqual([])
        })
        it('별칭 키로 일치한 후보 선택도 별칭을 다시 쓰지 않는다', () => {
            const aliasB = master(B, { phoneDigits: '01055556666', createdAt: at(3),
                aliases: [{ name: '김철수', phoneDigits: '01012345678', until: null }] })
            const store = memoryStore([aliasB, master(A, { createdAt: at(2) })])
            const { ev } = preview(store)
            expect(ev.current).toMatchObject({ reason: 'exact-multiple', autoId: A })
            const raw = JSON.stringify(store.data)
            const r = link(store, { kind: 'farmer', farmerId: B, confirmed: true, evidence: ev })
            expect(r).toMatchObject({ farmerId: B, reason: 'chosen' })
            expect(r.alias).toBeUndefined()
            expect(store.writes).toBe(0)
            expect(JSON.stringify(store.data)).toBe(raw)
        })
        it('사유 전이(B 삭제 → exact): 고른 A는 연결하되 직원이 본 exact-multiple은 승계 / 「새 농가」는 자동 우선', () => {
            const store = multiStore()
            const { ev } = preview(store)
            store.data = store.data.filter((f) => f.id !== B)
            const r = link(store, { kind: 'farmer', farmerId: A, confirmed: true, evidence: ev })
            expect(r).toMatchObject({ farmerId: A, reason: 'chosen', created: false })
            expect(r.records[0].farmerReview).toEqual({ reasons: ['exact-multiple'], candidateIds: [A, B] })
            const n = link(store, { kind: 'new', confirmed: true, evidence: ev })
            expect(n).toMatchObject({ farmerId: A, created: false })
            expect(n.records[0].farmerReview.reasons).toEqual(['exact-multiple'])
        })
        it('고른 B가 사라짐 → 새 판정(자동 A) + candidate-missing + 증거 승계, 새 농가 없음', () => {
            const store = memoryStore([master(B, { createdAt: at(3) }), master(A, { createdAt: at(2) }), master(X, { createdAt: at(4) })])
            const { ev } = preview(store)
            store.data = store.data.filter((f) => f.id !== B)
            const r = link(store, { kind: 'farmer', farmerId: B, confirmed: true, evidence: ev })
            expect(r).toMatchObject({ farmerId: A, created: false, reason: 'candidate-missing' })
            expect(r.records[0].farmerReview.reasons).toEqual(['exact-multiple'])
            expect(store.writes).toBe(0)
        })
    })

    describe('N2 — reuse가 new로 바뀜', () => {
        /** 미리보기: A 구분 null → unknown. 대기 중 A가 법인으로 → mismatch, 후보 [A] 그대로 */
        function retyped() {
            const store = unknownStore()
            const { ev } = preview(store)
            store.data = [{ ...store.data[0], applicantType: '법인' }]
            return { store, ev }
        }
        it('고른 A가 여전히 후보 → A 연결, 새 사유 mismatch 유지 + 이전 증거, chosen(후보 소실 아님)', () => {
            const { store, ev } = retyped()
            const r = link(store, { kind: 'farmer', farmerId: A, confirmed: true, evidence: ev })
            expect(r).toMatchObject({ farmerId: A, created: false, reason: 'chosen' })
            expect(r.records[0].farmerReview.reasons.sort()).toEqual(['applicant-type-mismatch', 'applicant-type-unknown'])
        })
        it('「새 농가」 확인 → 새 ID + 새 사유 + 증거 / auto → 새 ID + 새 사유 + 증거', () => {
            for (const choice of [{ kind: 'new', confirmed: true }, { kind: 'auto', confirmed: false }]) {
                const { store, ev } = retyped()
                const r = link(store, { ...choice, evidence: ev })
                expect(r.created).toBe(true)
                expect(r.farmerId).not.toBe(A)
                expect(r.records[0].farmerReview.reasons.sort()).toEqual(['applicant-type-mismatch', 'applicant-type-unknown'])
            }
        })
        it('A 삭제·B(개인) 생김 → 최신 reuse/exact: 고른 A는 B 자동 연결 + candidate-missing + 이전 증거', () => {
            const store = unknownStore()
            const { ev } = preview(store)
            store.data = [master(B)]
            const r = link(store, { kind: 'farmer', farmerId: A, confirmed: true, evidence: ev })
            expect(r).toMatchObject({ farmerId: B, created: false, reason: 'candidate-missing' })
            expect(r.records[0].farmerReview).toEqual({ reasons: ['applicant-type-unknown'], candidateIds: [A, B] })
        })
    })

    describe('N1 — 화면 후보 0건(auto)인데 최신 판정은 다른 결과', () => {
        it('다른 정확 일치 B로 reuse → B 재사용, created=false, 이전 증거 보존, 마스터 쓰기 0', () => {
            const store = unknownStore()
            const { ev } = preview(store)
            store.data = [master(B)]
            const r = link(store, { kind: 'auto', confirmed: false, evidence: ev })
            expect(r).toMatchObject({ farmerId: B, created: false })
            expect(r.records[0].farmerReview).toEqual({ reasons: ['applicant-type-unknown'], candidateIds: [A, B] })
            expect(store.writes).toBe(0)
        })
        it('후보가 모두 사라져 no-match → 새 ID + 증거 승계', () => {
            const store = unknownStore()
            const { ev } = preview(store)
            store.data = []
            const r = link(store, { kind: 'auto', confirmed: false, evidence: ev })
            expect(r.created).toBe(true)
            expect(r.records[0].farmerReview).toEqual({ reasons: ['applicant-type-unknown'], candidateIds: [A] })
        })
    })

    it('미리보기 new → 확정 reuse는 여전히 자동 우선(선택 무시, 회귀)', () => {
        const store = memoryStore([master(A, { phoneDigits: '01099990000' })])
        const { ev } = preview(store)
        expect(ev.current.action).toBe('new')
        store.data = [...store.data, master(B)]
        const r = link(store, { kind: 'farmer', farmerId: A, confirmed: true, evidence: ev })
        expect(r).toMatchObject({ farmerId: B, created: false })
    })
})
