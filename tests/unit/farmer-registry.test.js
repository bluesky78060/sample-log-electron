import { describe, it, expect } from 'vitest'

// 농가 ID 재사용 규칙 (SAMPL-1-188). 규칙 원문: 계획서 §3.6.3 결과 표, §3.6.5
// it.each 표가 수집 시점에 resolveFarmerLink를 부르므로 최상위에서 불러온다
await import('../../src/shared/farmer-id.js')
await import('../../src/shared/farmer-registry.js')
const R = window.FarmerRegistry
const F = window.FarmerId

const D1 = '2027-01-02T00:00:00.000Z'
const D2 = '2027-01-03T00:00:00.000Z'
const D3 = '2027-01-04T00:00:00.000Z'

const farmer = (id, over = {}) => ({
    id, basis: 'applicant', name: '김철수', phoneDigits: '01012345678',
    applicantType: '개인', aliases: [], createdAt: D1, mergedInto: null, ...over
})
const applicantLink = (name = '김철수', phone = '010-1234-5678') =>
    F.resolveFarmerLink({ name, phoneNumber: phone }, '토양')
const producerLink = (producer = '박생산') =>
    F.resolveFarmerLink({ name: '김철수', phoneNumber: '010-1234-5678', producerName: producer }, '잔류농약')
const FORM = { mode: 'form' }
const IMPORT = { mode: 'import' }

/** 모든 순열 — 입력 순서 무관 검사용(작은 배열만) */
function permutations(arr) {
    if (arr.length <= 1) return [arr]
    return arr.flatMap((x, i) => permutations([...arr.slice(0, i), ...arr.slice(i + 1)]).map((p) => [x, ...p]))
}

describe('§3.6.3 결과 표 — 행마다', () => {
    it('정확 일치 1건 → 그 ID 재사용', () => {
        const d = R.decideFarmerLink(applicantLink(), '개인', [farmer('FM-AAAAA-AAAAA')], FORM)
        expect(d).toEqual({
            action: 'reuse', farmerId: 'FM-AAAAA-AAAAA', needsReview: false, reason: 'exact',
            candidates: [{ id: 'FM-AAAAA-AAAAA', match: 'key', applicantType: 'same' }], duplicates: []
        })
    })

    it('정확 일치 1건 — 전화 표기가 달라도(하이픈·국가번호) 같은 키', () => {
        const d = R.decideFarmerLink(applicantLink(' 김철수 ', '+82 10 1234 5678'), '개인',
            [farmer('FM-AAAAA-AAAAA')], FORM)
        expect(d.action).toBe('reuse')
        expect(d.farmerId).toBe('FM-AAAAA-AAAAA')
    })

    it('정확 일치 2건 이상(폼) → createdAt이 가장 이른 것을 고르고 전부 중복 후보로 보고', () => {
        const farmers = [
            farmer('FM-CCCCC-CCCCC', { createdAt: D3 }),
            farmer('FM-BBBBB-BBBBB', { createdAt: D1 }),
            farmer('FM-AAAAA-AAAAA', { createdAt: D2 })
        ]
        const d = R.decideFarmerLink(applicantLink(), '개인', farmers, FORM)
        expect(d.action).toBe('reuse')
        expect(d.reason).toBe('exact-multiple')
        expect(d.needsReview).toBe(false)
        expect(d.farmerId).toBe('FM-BBBBB-BBBBB')
        expect(d.duplicates).toEqual(['FM-BBBBB-BBBBB', 'FM-AAAAA-AAAAA', 'FM-CCCCC-CCCCC'])
        expect(d.candidates.map((c) => c.id)).toEqual(d.duplicates)
    })

    it('정확 일치 2건 이상, createdAt이 같으면 → ID 사전순', () => {
        const farmers = [farmer('FM-ZZZZZ-00000'), farmer('FM-00000-ZZZZZ'), farmer('FM-ABCDE-00000')]
        const d = R.decideFarmerLink(applicantLink(), '개인', farmers, FORM)
        expect(d.farmerId).toBe('FM-00000-ZZZZZ')
        expect(d.duplicates).toEqual(['FM-00000-ZZZZZ', 'FM-ABCDE-00000', 'FM-ZZZZZ-00000'])
    })

    it('정확 일치 2건 이상(가져오기, 6항) → 자동 재사용 안 함, 새 ID + 확인 필요, 중복 보고', () => {
        const farmers = [farmer('FM-AAAAA-AAAAA', { createdAt: D2 }), farmer('FM-BBBBB-BBBBB', { createdAt: D1 })]
        const d = R.decideFarmerLink(applicantLink(), '개인', farmers, IMPORT)
        expect(d).toMatchObject({ action: 'new', farmerId: null, needsReview: true, reason: 'exact-multiple' })
        expect(d.duplicates).toEqual(['FM-BBBBB-BBBBB', 'FM-AAAAA-AAAAA'])
    })

    it('정확 일치 1건(가져오기) → 재사용', () => {
        const d = R.decideFarmerLink(applicantLink(), '개인', [farmer('FM-AAAAA-AAAAA')], IMPORT)
        expect(d).toMatchObject({ action: 'reuse', farmerId: 'FM-AAAAA-AAAAA', needsReview: false })
    })

    it('신청인 기준 이름만 같고 전화 다름 → 자동 재사용 안 함, 후보 표시, 기본 새 ID', () => {
        const d = R.decideFarmerLink(applicantLink('김철수', '010-9999-0000'), '개인', [farmer('FM-AAAAA-AAAAA')], FORM)
        expect(d).toEqual({
            action: 'new', farmerId: null, needsReview: true, reason: 'name-only',
            candidates: [{ id: 'FM-AAAAA-AAAAA', match: 'name', applicantType: 'same' }], duplicates: []
        })
    })

    it('신청인 기준 applicantType 다름(개인↔법인) → 키가 같아도 자동 재사용 안 함, 후보만', () => {
        const d = R.decideFarmerLink(applicantLink(), '법인', [farmer('FM-AAAAA-AAAAA', { applicantType: '개인' })], FORM)
        expect(d).toEqual({
            action: 'new', farmerId: null, needsReview: true, reason: 'applicant-type-mismatch',
            candidates: [{ id: 'FM-AAAAA-AAAAA', match: 'key', applicantType: 'different' }], duplicates: []
        })
    })

    it('일치 없음 → 새 ID, 확인 불필요', () => {
        const d = R.decideFarmerLink(applicantLink('이영희', '010-2222-3333'), '개인', [farmer('FM-AAAAA-AAAAA')], FORM)
        expect(d).toEqual({ action: 'new', farmerId: null, needsReview: false, reason: 'no-match', candidates: [], duplicates: [] })
    })

    it('일치 없음 — 마스터가 비어 있음', () => {
        expect(R.decideFarmerLink(applicantLink(), '개인', [], FORM).reason).toBe('no-match')
    })
})

describe('§3.6.2 연결 기준에서 오는 행', () => {
    it('생산자 기준(잔류농약 대리 접수) 이름 일치 → 자동 재사용 안 함, 후보, 기본 새 농가', () => {
        const p = farmer('FM-PPPPP-PPPPP', { basis: 'producer', name: '박생산', phoneDigits: '', applicantType: null })
        const d = R.decideFarmerLink(producerLink(), null, [p], FORM)
        expect(d).toEqual({
            action: 'new', farmerId: null, needsReview: true, reason: 'producer-name',
            candidates: [{ id: 'FM-PPPPP-PPPPP', match: 'key', applicantType: null }], duplicates: []
        })
    })

    it('생산자 기준 이름 일치 1건이어도 가져오기에서 재사용 안 함', () => {
        const p = farmer('FM-PPPPP-PPPPP', { basis: 'producer', name: '박생산', phoneDigits: '' })
        expect(R.decideFarmerLink(producerLink(), null, [p], IMPORT).action).toBe('new')
    })

    it('생산자 기준 후보 없음 → 새 ID', () => {
        const d = R.decideFarmerLink(producerLink('최없음'), null, [farmer('FM-AAAAA-AAAAA')], FORM)
        expect(d).toMatchObject({ action: 'new', reason: 'no-match', needsReview: false, candidates: [] })
    })

    it('basis가 다른 농가는 보지 않는다 — 생산자 농가와 신청인 이름이 같아도 신청인 기준 일치 아님', () => {
        const p = farmer('FM-PPPPP-PPPPP', { basis: 'producer', name: '김철수', phoneDigits: '' })
        expect(R.decideFarmerLink(applicantLink(), '개인', [p], FORM).reason).toBe('no-match')
    })

    it('신청인 키를 만들 수 없음(이름 또는 전화 없음) → 새 ID + 확인 필요', () => {
        const link = F.resolveFarmerLink({ name: '김철수', phoneNumber: '' }, '토양')
        const d = R.decideFarmerLink(link, '개인', [farmer('FM-AAAAA-AAAAA')], FORM)
        expect(d).toMatchObject({ action: 'new', reason: 'no-key', needsReview: true, candidates: [] })
    })
})

describe('applicantType — 한쪽만 알면 잇되 확인 필요 (소유자, 2026-12-10)', () => {
    it('레코드 쪽을 모름(토양은 입력란 없음), 마스터는 개인 → 재사용 + 확인 필요', () => {
        const d = R.decideFarmerLink(applicantLink(), undefined, [farmer('FM-AAAAA-AAAAA')], FORM)
        expect(d).toEqual({
            action: 'reuse', farmerId: 'FM-AAAAA-AAAAA', needsReview: true, reason: 'applicant-type-unknown',
            candidates: [{ id: 'FM-AAAAA-AAAAA', match: 'key', applicantType: 'unknown' }], duplicates: []
        })
    })

    it('마스터 쪽을 모름, 레코드는 법인 → 재사용 + 확인 필요(가져오기도 같음)', () => {
        const farmers = [farmer('FM-AAAAA-AAAAA', { applicantType: '' })]
        for (const opts of [FORM, IMPORT]) {
            expect(R.decideFarmerLink(applicantLink(), '법인', farmers, opts)).toMatchObject({
                action: 'reuse', farmerId: 'FM-AAAAA-AAAAA', reason: 'applicant-type-unknown', needsReview: true
            })
        }
    })

    it('둘 다 모름(토양끼리) → 같은 것으로 보고 재사용, 확인 불필요', () => {
        const d = R.decideFarmerLink(applicantLink(), '', [farmer('FM-AAAAA-AAAAA', { applicantType: undefined })], FORM)
        expect(d).toMatchObject({ action: 'reuse', farmerId: 'FM-AAAAA-AAAAA', reason: 'exact', needsReview: false })
    })

    it('둘 다 알려진 개인↔법인 불일치는 여전히 잇지 않는다', () => {
        const d = R.decideFarmerLink(applicantLink(), '개인', [farmer('FM-AAAAA-AAAAA', { applicantType: '법인' })], FORM)
        expect(d).toMatchObject({ action: 'new', reason: 'applicant-type-mismatch', needsReview: true, farmerId: null })
    })

    it('다름과 모름이 섞이면 모름 쪽을 잇고 확인 필요, 후보에는 전부', () => {
        const farmers = [
            farmer('FM-AAAAA-AAAAA', { applicantType: '법인', createdAt: D1 }),
            farmer('FM-BBBBB-BBBBB', { applicantType: null, createdAt: D2 })
        ]
        const d = R.decideFarmerLink(applicantLink(), '개인', farmers, FORM)
        expect(d).toMatchObject({ action: 'reuse', farmerId: 'FM-BBBBB-BBBBB', reason: 'applicant-type-unknown', needsReview: true })
        expect(d.candidates.map((c) => c.applicantType)).toEqual(['different', 'unknown'])
    })

    it('구분이 같은 농가가 있으면 더 이른 모름 농가보다 그쪽을 쓴다', () => {
        const farmers = [
            farmer('FM-AAAAA-AAAAA', { applicantType: null, createdAt: D1 }),
            farmer('FM-BBBBB-BBBBB', { applicantType: '개인', createdAt: D2 })
        ]
        for (const p of permutations(farmers)) {
            expect(R.decideFarmerLink(applicantLink(), '개인', p, FORM)).toMatchObject({
                action: 'reuse', farmerId: 'FM-BBBBB-BBBBB', reason: 'exact', needsReview: false, duplicates: []
            })
        }
    })

    it('모름 일치 2건 이상 — 폼은 가장 이른 것 + 확인 필요, 가져오기는 새 ID', () => {
        const farmers = [
            farmer('FM-CCCCC-CCCCC', { applicantType: null, createdAt: D2 }),
            farmer('FM-BBBBB-BBBBB', { applicantType: null, createdAt: D1 })
        ]
        expect(R.decideFarmerLink(applicantLink(), '개인', farmers, FORM)).toMatchObject({
            action: 'reuse', farmerId: 'FM-BBBBB-BBBBB', reason: 'applicant-type-unknown', needsReview: true,
            duplicates: ['FM-BBBBB-BBBBB', 'FM-CCCCC-CCCCC']
        })
        expect(R.decideFarmerLink(applicantLink(), '개인', farmers, IMPORT)).toMatchObject({
            action: 'new', farmerId: null, reason: 'exact-multiple', needsReview: true,
            duplicates: ['FM-BBBBB-BBBBB', 'FM-CCCCC-CCCCC']
        })
    })

    it('정확 일치 중 일부만 구분이 맞으면 맞는 것만 재사용, 후보에는 전부', () => {
        const farmers = [
            farmer('FM-AAAAA-AAAAA', { applicantType: '법인', createdAt: D1 }),
            farmer('FM-BBBBB-BBBBB', { applicantType: '개인', createdAt: D2 })
        ]
        const d = R.decideFarmerLink(applicantLink(), '개인', farmers, FORM)
        expect(d).toMatchObject({ action: 'reuse', farmerId: 'FM-BBBBB-BBBBB', reason: 'exact', duplicates: [] })
        expect(d.candidates).toEqual([
            { id: 'FM-AAAAA-AAAAA', match: 'key', applicantType: 'different' },
            { id: 'FM-BBBBB-BBBBB', match: 'key', applicantType: 'same' }
        ])
    })
})

describe('aliases', () => {
    const withAlias = () => farmer('FM-AAAAA-AAAAA', {
        name: '김철수', phoneDigits: '01099990000',
        aliases: [{ name: '김철수', phoneDigits: '01012345678', until: '2027-03-01T00:00:00.000Z' }]
    })

    it('별칭 키와 정확히 같으면 정확 일치(match: alias)', () => {
        const d = R.decideFarmerLink(applicantLink(), '개인', [withAlias()], FORM)
        expect(d).toMatchObject({ action: 'reuse', farmerId: 'FM-AAAAA-AAAAA', reason: 'exact' })
        expect(d.candidates[0].match).toBe('alias')
    })

    it('별칭 이름만 같으면 이름 후보', () => {
        const f = farmer('FM-AAAAA-AAAAA', { name: '김철수(법인)', aliases: [{ name: '김철수', phoneDigits: '0101111' }] })
        const d = R.decideFarmerLink(applicantLink('김철수', '010-5555-5555'), '개인', [f], FORM)
        expect(d).toMatchObject({ action: 'new', reason: 'name-only' })
    })

    it('addAlias — 새 번호를 별칭으로 더하고 현재 값·입력 객체는 그대로', () => {
        const before = farmer('FM-AAAAA-AAAAA')
        const snapshot = JSON.parse(JSON.stringify(before))
        const after = R.addAlias(before, ' 김철수 ', '010-7777-8888', '2027-05-01T00:00:00.000Z')
        expect(before).toEqual(snapshot)
        expect(after.name).toBe('김철수')
        expect(after.phoneDigits).toBe('01012345678')
        expect(after.aliases).toEqual([{ name: '김철수', phoneDigits: '01077778888', until: '2027-05-01T00:00:00.000Z' }])
        // 더한 뒤에는 새 번호로도 정확 일치
        expect(R.decideFarmerLink(applicantLink('김철수', '010-7777-8888'), '개인', [after], FORM).farmerId).toBe('FM-AAAAA-AAAAA')
    })

    it('addAlias — until을 주지 않으면 null', () => {
        expect(R.addAlias(farmer('FM-AAAAA-AAAAA'), '김철수', '01077778888').aliases[0].until).toBeNull()
    })

    it('addAlias — 이미 있는 키(현재 값·별칭)면 같은 객체를 돌려준다', () => {
        const f = withAlias()
        expect(R.addAlias(f, '김철수', '010-9999-0000')).toBe(f)
        expect(R.addAlias(f, '김철수', '01012345678')).toBe(f)
    })

    it('addAlias — 생산자 농가는 이름만', () => {
        const p = farmer('FM-PPPPP-PPPPP', { basis: 'producer', name: '박생산', phoneDigits: '' })
        expect(R.addAlias(p, '박 생산', '010-1111-2222').aliases).toEqual([{ name: '박 생산', phoneDigits: '', until: null }])
    })

    it('addAlias — 키를 만들 수 없거나 until이 문자열·null이 아니면 오류', () => {
        expect(() => R.addAlias(farmer('FM-AAAAA-AAAAA'), '김철수', '')).toThrow(TypeError)
        expect(() => R.addAlias(farmer('FM-AAAAA-AAAAA'), '김철수', '01077778888', 123)).toThrow(TypeError)
        expect(() => R.addAlias({ id: 'bad' }, '김철수', '01077778888')).toThrow(TypeError)
    })
})

describe('이미 붙은 ID는 바꾸지 않는다 (existingFarmerId)', () => {
    it('판정과 같으면 keep, 확인 불필요', () => {
        const d = R.decideFarmerLink(applicantLink(), '개인', [farmer('FM-AAAAA-AAAAA')],
            { mode: 'form', existingFarmerId: 'FM-AAAAA-AAAAA' })
        expect(d).toMatchObject({ action: 'keep', farmerId: 'FM-AAAAA-AAAAA', needsReview: false })
    })

    it('판정과 다르면(키가 바뀐 수정 등) keep 하되 확인 필요', () => {
        const d = R.decideFarmerLink(applicantLink('이영희', '010-2222-3333'), '개인', [farmer('FM-AAAAA-AAAAA')],
            { mode: 'form', existingFarmerId: 'FM-AAAAA-AAAAA' })
        expect(d).toMatchObject({ action: 'keep', farmerId: 'FM-AAAAA-AAAAA', needsReview: true, reason: 'no-match' })
    })

    it('판정과 같은 ID여도 판정이 확인 필요(구분 모름)면 keep에서도 확인 필요를 지우지 않는다', () => {
        const d = R.decideFarmerLink(applicantLink(), null, [farmer('FM-AAAAA-AAAAA', { applicantType: '법인' })],
            { mode: 'form', existingFarmerId: 'FM-AAAAA-AAAAA' })
        expect(d).toMatchObject({ action: 'keep', farmerId: 'FM-AAAAA-AAAAA', needsReview: true, reason: 'applicant-type-unknown' })
    })

    it('existingFarmerId 형식이 틀리면 오류', () => {
        expect(() => R.decideFarmerLink(applicantLink(), '개인', [], { mode: 'form', existingFarmerId: 'fm-aaaaa-aaaaa' }))
            .toThrow(TypeError)
    })
})

describe('입력 순서와 무관한 결과', () => {
    const scenarios = [
        ['정확 일치 여러 건(폼)', applicantLink(), '개인', FORM],
        ['정확 일치 여러 건(가져오기)', applicantLink(), '개인', IMPORT],
        ['이름만 일치', applicantLink('김철수', '010-0000-0000'), '개인', FORM],
        ['구분 섞임', applicantLink(), '법인', FORM]
    ]
    const pool = () => [
        farmer('FM-CCCCC-CCCCC', { createdAt: D2 }),
        farmer('FM-AAAAA-AAAAA', { createdAt: D2 }),
        farmer('FM-BBBBB-BBBBB', { createdAt: D1, applicantType: '법인' }),
        farmer('FM-DDDDD-DDDDD', { createdAt: D3 })
    ]

    it.each(scenarios)('%s — 24가지 순서 모두 같은 판정', (_d, link, type, opts) => {
        const all = permutations(pool()).map((farmers) => R.decideFarmerLink(link, type, farmers, opts))
        for (const d of all) expect(d).toEqual(all[0])
    })

    it('findDuplicateFarmers — 24가지 순서 모두 같은 묶음', () => {
        const all = permutations(pool()).map((farmers) => R.findDuplicateFarmers(farmers))
        for (const g of all) expect(g).toEqual(all[0])
        expect(all[0]).toEqual([['FM-BBBBB-BBBBB', 'FM-AAAAA-AAAAA', 'FM-CCCCC-CCCCC', 'FM-DDDDD-DDDDD']])
    })
})

describe('findDuplicateFarmers — §3.6.5 중복 농가 후보', () => {
    it('같은 basis·같은 현재 키끼리 묶고 병합하지 않는다', () => {
        const farmers = [
            farmer('FM-AAAAA-AAAAA', { createdAt: D2 }),
            farmer('FM-BBBBB-BBBBB', { createdAt: D1 }),
            farmer('FM-CCCCC-CCCCC', { name: '이영희', phoneDigits: '01022223333' }),
            farmer('FM-PPPPP-PPPPP', { basis: 'producer', name: '박생산', phoneDigits: '', createdAt: D3 }),
            farmer('FM-QQQQQ-QQQQQ', { basis: 'producer', name: '박생산', phoneDigits: '', createdAt: D1 }),
            farmer('FM-RRRRR-RRRRR', { basis: 'producer', name: '김철수', phoneDigits: '' })
        ]
        expect(R.findDuplicateFarmers(farmers)).toEqual([
            ['FM-BBBBB-BBBBB', 'FM-AAAAA-AAAAA'],
            ['FM-QQQQQ-QQQQQ', 'FM-PPPPP-PPPPP']
        ])
    })

    it('중복이 없으면 빈 배열', () => {
        expect(R.findDuplicateFarmers([farmer('FM-AAAAA-AAAAA')])).toEqual([])
        expect(R.findDuplicateFarmers([])).toEqual([])
    })
})

describe('비정상 입력은 조용히 통과시키지 않는다', () => {
    const ok = [farmer('FM-AAAAA-AAAAA')]

    it.each([
        ['null', null],
        ['basis 오류', { basis: 'farmer', key: '김철수|0101', autoReuse: true }],
        ['autoReuse 누락', { basis: 'applicant', key: '김철수|0101' }],
        ['빈 키', { basis: 'applicant', key: '', autoReuse: false }],
        ['신청인 키 있는데 autoReuse false', { basis: 'applicant', key: '김철수|0101', autoReuse: false }],
        ['신청인 키 없는데 autoReuse true', { basis: 'applicant', key: null, autoReuse: true }],
        ['생산자 autoReuse true', { basis: 'producer', key: '박생산', autoReuse: true }],
        ['생산자 키 없음', { basis: 'producer', key: null, autoReuse: false }]
    ])('link %s → TypeError', (_d, link) => {
        expect(() => R.decideFarmerLink(link, '개인', ok, FORM)).toThrow(TypeError)
    })

    it.each([['개인 '], ['individual'], [1], [{}]])('applicantType %j → TypeError', (t) => {
        expect(() => R.decideFarmerLink(applicantLink(), t, ok, FORM)).toThrow(TypeError)
    })

    it.each([
        ['undefined', undefined],
        ['빈 객체', {}],
        ['모르는 mode', { mode: 'auto' }]
    ])('opts %s → TypeError (mode 기본값 없음)', (_d, opts) => {
        expect(() => R.decideFarmerLink(applicantLink(), '개인', ok, opts)).toThrow(TypeError)
    })

    it.each([
        ['배열 아님', null],
        ['객체 아님', ['FM-AAAAA-AAAAA']],
        ['ID 형식 오류', [farmer('FM-AAAAA-AAAA')]],
        ['ID 소문자', [farmer('fm-aaaaa-aaaaa')]],
        ['같은 ID 두 번', [farmer('FM-AAAAA-AAAAA'), farmer('FM-AAAAA-AAAAA', { name: '이영희' })]],
        ['basis 오류', [farmer('FM-AAAAA-AAAAA', { basis: 'x' })]],
        ['mergedInto 있음', [farmer('FM-AAAAA-AAAAA', { mergedInto: 'FM-BBBBB-BBBBB' })]],
        ['aliases 배열 아님', [farmer('FM-AAAAA-AAAAA', { aliases: {} })]],
        ['별칭 원소가 객체 아님', [farmer('FM-AAAAA-AAAAA', { aliases: ['김철수'] })]],
        ['키를 만들 수 없음', [farmer('FM-AAAAA-AAAAA', { name: '', phoneDigits: '' })]],
        ['applicantType 오류', [farmer('FM-AAAAA-AAAAA', { applicantType: '단체' })]],
        ['createdAt 없음', [farmer('FM-AAAAA-AAAAA', { createdAt: undefined })]],
        ['createdAt 오프셋 없음', [farmer('FM-AAAAA-AAAAA', { createdAt: '2027-01-02T00:00:00' })]],
        ['createdAt 날짜만', [farmer('FM-AAAAA-AAAAA', { createdAt: '2027-01-02' })]],
        ['createdAt NaN', [farmer('FM-AAAAA-AAAAA', { createdAt: NaN })]],
        ['createdAt 범위 밖', [farmer('FM-AAAAA-AAAAA', { createdAt: 1e100 })]],
        ['createdAt 13월', [farmer('FM-AAAAA-AAAAA', { createdAt: '2027-13-02T00:00:00Z' })]]
    ])('farmers %s → TypeError', (_d, farmers) => {
        expect(() => R.decideFarmerLink(applicantLink(), '개인', farmers, FORM)).toThrow(TypeError)
        expect(() => R.findDuplicateFarmers(farmers)).toThrow(TypeError)
    })

    it('basis가 달라 판정에 안 쓰이는 레코드도 검사한다', () => {
        const bad = farmer('FM-PPPPP-PPPPP', { basis: 'producer', name: '박생산', phoneDigits: '', createdAt: 'x' })
        expect(() => R.decideFarmerLink(applicantLink(), '개인', [bad], FORM)).toThrow(TypeError)
    })

    it('createdAt epoch ms도 받는다', () => {
        const d = R.decideFarmerLink(applicantLink(), '개인',
            [farmer('FM-AAAAA-AAAAA', { createdAt: 2000 }), farmer('FM-BBBBB-BBBBB', { createdAt: 1000 })], FORM)
        expect(d.farmerId).toBe('FM-BBBBB-BBBBB')
    })

    it('farmer-id.js가 없으면 명확한 오류', () => {
        const saved = window.FarmerId
        delete window.FarmerId
        try {
            expect(() => R.decideFarmerLink({ basis: 'applicant', key: '김철수|01012345678', autoReuse: true }, '개인', ok, FORM))
                .toThrow(/farmer-id\.js/)
        } finally {
            window.FarmerId = saved
        }
    })

    it('입력 배열과 레코드를 바꾸지 않는다', () => {
        const farmers = [farmer('FM-BBBBB-BBBBB', { createdAt: D2 }), farmer('FM-AAAAA-AAAAA', { createdAt: D1 })]
        const snapshot = JSON.parse(JSON.stringify(farmers))
        R.decideFarmerLink(applicantLink(), '개인', farmers, FORM)
        R.findDuplicateFarmers(farmers)
        expect(farmers).toEqual(snapshot)
    })
})

describe('mode별 출력 표 — 계획서 §3.6.3 6항(가져오기는 정확 일치 1건만 자동)', () => {
    const one = () => [farmer('FM-AAAAA-AAAAA')]
    const two = () => [farmer('FM-BBBBB-BBBBB', { createdAt: D2 }), farmer('FM-AAAAA-AAAAA', { createdAt: D1 })]
    const producerPool = () => [farmer('FM-PPPPP-PPPPP', { basis: 'producer', name: '박생산', phoneDigits: '' })]
    it.each([
        ['신청인 0건 폼', applicantLink(), [], FORM, 'new', 'no-match', false],
        ['신청인 0건 가져오기', applicantLink(), [], IMPORT, 'new', 'no-match', true],
        ['신청인 0건(다른 농가만 있음) 가져오기', applicantLink('이영희', '010-2222-3333'), one(), IMPORT, 'new', 'no-match', true],
        ['신청인 1건 폼', applicantLink(), one(), FORM, 'reuse', 'exact', false],
        ['신청인 1건 가져오기', applicantLink(), one(), IMPORT, 'reuse', 'exact', false],
        ['신청인 2건 폼', applicantLink(), two(), FORM, 'reuse', 'exact-multiple', false],
        ['신청인 2건 가져오기', applicantLink(), two(), IMPORT, 'new', 'exact-multiple', true],
        ['생산자 후보 없음 폼', producerLink(), [], FORM, 'new', 'no-match', false],
        ['생산자 후보 없음 가져오기', producerLink(), [], IMPORT, 'new', 'no-match', true],
        ['생산자 후보 있음 폼', producerLink(), producerPool(), FORM, 'new', 'producer-name', true],
        ['생산자 후보 있음 가져오기', producerLink(), producerPool(), IMPORT, 'new', 'producer-name', true]
    ])('%s', (_d, link, farmers, opts, action, reason, needsReview) => {
        const d = R.decideFarmerLink(link, '개인', farmers, opts)
        expect(d).toMatchObject({ action, reason, needsReview })
        if (action === 'new') expect(d.farmerId).toBeNull()
    })

    it('가져오기 0건이어도 이미 붙은 ID는 keep', () => {
        const d = R.decideFarmerLink(applicantLink(), '개인', [], { mode: 'import', existingFarmerId: 'FM-AAAAA-AAAAA' })
        expect(d).toMatchObject({ action: 'keep', farmerId: 'FM-AAAAA-AAAAA', reason: 'no-match', needsReview: true })
    })
})

describe('현재 키와 별칭 키는 따로 다룬다', () => {
    const alias = { name: '김철수', phoneDigits: '01012345678' }

    it.each([
        ['현재 전화 없음', { phoneDigits: '', aliases: [alias] }],
        ['현재 이름·전화 없음', { name: '', phoneDigits: '', aliases: [alias] }],
        ['빈 별칭 객체', { aliases: [{}] }],
        ['전화 없는 별칭', { aliases: [{ name: '김철수', phoneDigits: '' }] }],
        ['빈 슬롯 별칭', { aliases: [alias, , alias] }] // eslint-disable-line no-sparse-arrays
    ])('%s → TypeError', (_d, over) => {
        const f = farmer('FM-AAAAA-AAAAA', over)
        expect(() => R.decideFarmerLink(applicantLink(), '개인', [f], FORM)).toThrow(TypeError)
        expect(() => R.findDuplicateFarmers([f])).toThrow(TypeError)
    })

    it('생산자 농가의 이름 없는 별칭 → TypeError', () => {
        const p = farmer('FM-PPPPP-PPPPP', { basis: 'producer', name: '박생산', phoneDigits: '', aliases: [{ name: ' ' }] })
        expect(() => R.decideFarmerLink(producerLink(), null, [p], FORM)).toThrow(TypeError)
    })

    it('별칭만 겹치는 두 농가는 현재 키 중복으로 묶지 않고, 조회 때 duplicates로만 보인다', () => {
        const a = farmer('FM-AAAAA-AAAAA', { phoneDigits: '01099990000', aliases: [alias], createdAt: D1 })
        const b = farmer('FM-BBBBB-BBBBB', { createdAt: D2 })
        expect(R.findDuplicateFarmers([a, b])).toEqual([])
        const d = R.decideFarmerLink(applicantLink(), '개인', [b, a], FORM)
        expect(d).toMatchObject({ farmerId: 'FM-AAAAA-AAAAA', duplicates: ['FM-AAAAA-AAAAA', 'FM-BBBBB-BBBBB'] })
        expect(d.candidates.map((c) => c.match)).toEqual(['alias', 'key'])
    })

    it('자기 자신을 별칭으로 둬도 유한하고 후보는 하나', () => {
        const f = farmer('FM-AAAAA-AAAAA')
        f.aliases = [f, f]
        const d = R.decideFarmerLink(applicantLink(), '개인', [f], FORM)
        expect(d).toMatchObject({ action: 'reuse', reason: 'exact' })
        expect(d.candidates).toHaveLength(1)
    })
})

describe('마스터 배열의 모든 칸을 검사한다', () => {
    /* eslint-disable no-sparse-arrays */
    it.each([
        ['길이만 있는 배열', Array(2)],
        ['[null]', [null]],
        ['처음 빈 슬롯', [, farmer('FM-AAAAA-AAAAA')]],
        ['중간 빈 슬롯', [farmer('FM-AAAAA-AAAAA'), , farmer('FM-BBBBB-BBBBB')]],
        ['끝 빈 슬롯', [farmer('FM-AAAAA-AAAAA'), ,]]
    ])('%s → TypeError', (_d, farmers) => {
        expect(() => R.decideFarmerLink(applicantLink(), '개인', farmers, FORM)).toThrow(TypeError)
        expect(() => R.findDuplicateFarmers(farmers)).toThrow(TypeError)
    })
    /* eslint-enable no-sparse-arrays */
})

describe('createdAt 달력 검증 — FarmerId.classifyEntryEra와 같은 규칙', () => {
    it.each(['2027-02-29T00:00:00Z', '2027-02-30T00:00:00Z', '2027-04-31T00:00:00+09:00', ' 2027-01-02T00:00:00Z'])(
        '%j → TypeError', (createdAt) => {
            expect(() => R.decideFarmerLink(applicantLink(), '개인', [farmer('FM-AAAAA-AAAAA', { createdAt })], FORM))
                .toThrow(TypeError)
        })

    it('달력에 없는 날은 classifyEntryEra도 invalid', () => {
        expect(F.classifyEntryEra('2027-02-29T00:00:00Z')).toBe('invalid')
        expect(F.entryTimeMs('2027-02-30T00:00:00Z')).toBeNaN()
    })

    it.each([
        ['윤일', '2028-02-29T00:00:00Z', Date.UTC(2028, 1, 29)],
        ['오프셋', '2027-01-01T09:00:00+09:00', Date.UTC(2027, 0, 1)],
        ['0050년', '0050-01-01T00:00:00Z', -60589296000000],
        ['toISOString 값', new Date(Date.UTC(2027, 5, 1, 3, 4, 5, 6)).toISOString(), Date.UTC(2027, 5, 1, 3, 4, 5, 6)]
    ])('정상 값 유지 — %s', (_d, createdAt, ms) => {
        expect(F.entryTimeMs(createdAt)).toBe(ms)
        const d = R.decideFarmerLink(applicantLink(), '개인',
            [farmer('FM-BBBBB-BBBBB', { createdAt: ms + 1 }), farmer('FM-AAAAA-AAAAA', { createdAt })], FORM)
        expect(d.farmerId).toBe('FM-AAAAA-AAAAA')
    })

    it('같은 순간을 다른 오프셋으로 적으면 ID 사전순', () => {
        const a = farmer('FM-AAAAA-AAAAA', { createdAt: '2027-01-01T09:00:00+09:00' })
        const b = farmer('FM-BBBBB-BBBBB', { createdAt: '2027-01-01T00:00:00Z' })
        for (const pool of [[a, b], [b, a]]) expect(R.decideFarmerLink(applicantLink(), '개인', pool, FORM).farmerId).toBe(a.id)
    })

    it('epoch 경계·소수 값은 결정적, 범위 밖은 TypeError', () => {
        for (const [older, newer] of [[-8.64e15, 8.64e15], [-0.5, 0.5], [0, Number.MIN_VALUE]]) {
            const a = farmer('FM-BBBBB-BBBBB', { createdAt: older })
            const b = farmer('FM-AAAAA-AAAAA', { createdAt: newer })
            expect(R.decideFarmerLink(applicantLink(), '개인', [b, a], FORM).farmerId).toBe(a.id)
        }
        for (const t of [Infinity, -Infinity, 8.64e15 + 1, -8.64e15 - 1]) {
            expect(() => R.findDuplicateFarmers([farmer('FM-AAAAA-AAAAA', { createdAt: t })])).toThrow(TypeError)
        }
    })
})

describe('link는 resolveFarmerLink가 만든 정규형만 받는다', () => {
    it.each([
        ['공백 키', { basis: 'applicant', key: '   ', autoReuse: true }],
        ['구분자 없는 키', { basis: 'applicant', key: '김철수', autoReuse: true }],
        ['하이픈 전화', { basis: 'applicant', key: '김철수|010-1234-5678', autoReuse: true }],
        ['앞 공백 이름', { basis: 'applicant', key: ' 김철수|01012345678', autoReuse: true }],
        ['전화 없음', { basis: 'applicant', key: '김철수|', autoReuse: true }],
        ['생산자 앞 공백', { basis: 'producer', key: ' 박생산', autoReuse: false }],
        ['생산자 연속 공백', { basis: 'producer', key: '박  생산', autoReuse: false }]
    ])('%s → TypeError', (_d, link) => {
        expect(() => R.decideFarmerLink(link, '개인', [], FORM)).toThrow(TypeError)
    })

    it('이름에 |가 있어도 resolveFarmerLink 결과는 받는다', () => {
        const link = applicantLink('김|철수', '010-1234-5678')
        expect(R.decideFarmerLink(link, '개인', [], FORM).reason).toBe('no-match')
    })
})

describe('병합 표시·동결 입력', () => {
    it('자기·상호 mergedInto는 따라가지 않고 TypeError', () => {
        for (const pool of [
            [farmer('FM-AAAAA-AAAAA', { mergedInto: 'FM-AAAAA-AAAAA' })],
            [farmer('FM-AAAAA-AAAAA', { mergedInto: 'FM-BBBBB-BBBBB' }), farmer('FM-BBBBB-BBBBB', { mergedInto: 'FM-AAAAA-AAAAA' })]
        ]) expect(() => R.findDuplicateFarmers(pool)).toThrow(TypeError)
    })

    it('동결된 입력을 바꾸지 않는다', () => {
        const oldAlias = Object.freeze({ name: '김철수', phoneDigits: '01000000002' })
        const f = Object.freeze(farmer('FM-AAAAA-AAAAA', { aliases: Object.freeze([oldAlias]) }))
        const pool = Object.freeze([f])
        expect(R.decideFarmerLink(Object.freeze(applicantLink()), '개인', pool, FORM).action).toBe('reuse')
        expect(R.findDuplicateFarmers(pool)).toEqual([])
        const out = R.addAlias(f, '김철수', '01000000003')
        expect(out).not.toBe(f)
        expect(f.aliases).toEqual([oldAlias])
        expect(out.aliases).toHaveLength(2)
    })
})
