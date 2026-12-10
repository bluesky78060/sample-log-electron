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

describe('applicantType — 보수적 처리 (소유자 확인 필요)', () => {
    it('레코드 쪽을 모름(토양은 입력란 없음), 마스터는 개인 → 자동 재사용 안 함', () => {
        const d = R.decideFarmerLink(applicantLink(), undefined, [farmer('FM-AAAAA-AAAAA')], FORM)
        expect(d).toMatchObject({ action: 'new', reason: 'applicant-type-unknown', needsReview: true })
        expect(d.candidates[0].applicantType).toBe('unknown')
    })

    it('마스터 쪽을 모름, 레코드는 법인 → 자동 재사용 안 함', () => {
        const d = R.decideFarmerLink(applicantLink(), '법인', [farmer('FM-AAAAA-AAAAA', { applicantType: '' })], FORM)
        expect(d.reason).toBe('applicant-type-unknown')
    })

    it('둘 다 모름(토양끼리) → 같은 것으로 보고 재사용', () => {
        const d = R.decideFarmerLink(applicantLink(), '', [farmer('FM-AAAAA-AAAAA', { applicantType: undefined })], FORM)
        expect(d).toMatchObject({ action: 'reuse', farmerId: 'FM-AAAAA-AAAAA', reason: 'exact' })
    })

    it('모름과 다름이 섞이면 mismatch로 보고한다', () => {
        const farmers = [farmer('FM-AAAAA-AAAAA', { applicantType: '법인' }), farmer('FM-BBBBB-BBBBB', { applicantType: null })]
        expect(R.decideFarmerLink(applicantLink(), '개인', farmers, FORM).reason).toBe('applicant-type-mismatch')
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
