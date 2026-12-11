import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'

// 농가 ID 순수 규칙 (SAMPL-1-187). 규칙 원문: 계획서 §3.1·§3.6
let F

beforeAll(async () => {
    await import('../../src/shared/farmer-id.js')
    F = window.FarmerId
})

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** 정해진 바이트열을 차례로 내주는 난수원 */
function fixedBytes(seq) {
    let i = 0
    return (n) => {
        const out = new Uint8Array(n)
        for (let k = 0; k < n; k++) out[k] = seq[(i++) % seq.length]
        return out
    }
}

describe('generateFarmerId — 형식', () => {
    it('기본 난수원(Web Crypto)으로 FM-XXXXX-XXXXX를 만든다', () => {
        const id = F.generateFarmerId()
        expect(id).toMatch(/^FM-[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/)
        expect(F.isValidFarmerId(id)).toBe(true)
    })

    it('문자 집합은 Crockford Base32이고 I L O U가 없다', () => {
        expect(F.ALPHABET).toBe(CROCKFORD)
        expect(F.ALPHABET).toHaveLength(32)
        for (const ch of 'ILOU') expect(F.ALPHABET).not.toContain(ch)
    })

    it('바이트 하위 5비트를 그대로 문자 인덱스로 쓴다 (고정 바이트 → 고정 ID)', () => {
        const id = F.generateFarmerId({ randomBytes: fixedBytes([0, 1, 2, 3, 4, 27, 28, 29, 30, 31]) })
        expect(id).toBe('FM-01234-VWXYZ')
        // 상위 3비트는 버린다: 32+5=37 → 5, 255 → 31
        expect(F.generateFarmerId({ randomBytes: fixedBytes([37, 255, 64, 96, 128, 160, 192, 224, 0, 33]) }))
            .toBe('FM-5Z000-00001')
    })
})

describe('generateFarmerId — 난수 주입 결정성', () => {
    it('같은 바이트열이면 같은 ID', () => {
        const seq = [9, 200, 17, 44, 3, 250, 128, 77, 61, 5]
        expect(F.generateFarmerId({ randomBytes: fixedBytes(seq) }))
            .toBe(F.generateFarmerId({ randomBytes: fixedBytes(seq) }))
    })

    it('난수원에 정확히 10바이트를 요청한다', () => {
        const asked = []
        F.generateFarmerId({ randomBytes: (n) => { asked.push(n); return new Uint8Array(n) } })
        expect(asked).toEqual([10])
    })

    it('난수원이 바이트를 덜 주면 실패한다 (짧은 ID를 만들지 않는다)', () => {
        expect(() => F.generateFarmerId({ randomBytes: () => new Uint8Array(9) })).toThrow()
        expect(() => F.generateFarmerId({ randomBytes: () => null })).toThrow()
    })

    it.each([
        ['NaN', Array(10).fill(NaN)],
        ['빈 슬롯', Array(10)],
        ['음수', [0, 0, 0, 0, 0, 0, 0, 0, 0, -1]],
        ['256', [256, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
        ['소수', [0, 0, 0, 0, 1.5, 0, 0, 0, 0, 0]],
        ['문자열', ['1', 0, 0, 0, 0, 0, 0, 0, 0, 0]]
    ])('난수원이 0~255 정수가 아닌 값(%s)을 주면 RangeError — 정상 형식 ID로 바꾸지 않는다', (_d, arr) => {
        expect(() => F.generateFarmerId({ randomBytes: () => arr })).toThrow(RangeError)
    })

    it('0바이트만 주는 난수원은 정상 입력이다', () => {
        expect(F.generateFarmerId({ randomBytes: (n) => new Uint8Array(n) })).toBe('FM-00000-00000')
        expect(F.generateFarmerId({ randomBytes: () => Array(10).fill(255) })).toBe('FM-ZZZZZ-ZZZZZ')
    })

    it('Web Crypto가 없으면 Math.random으로 물러서지 않고 실패한다', () => {
        const saved = Object.getOwnPropertyDescriptor(globalThis, 'crypto')
        Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true })
        try {
            expect(() => F.generateFarmerId()).toThrow(/getRandomValues/)
        } finally {
            Object.defineProperty(globalThis, 'crypto', saved)
        }
    })

    it('소스에 Math.random이 없다', () => {
        const src = readFileSync(resolve(__dirname, '../../src/shared/farmer-id.js'), 'utf8')
        expect(src).not.toMatch(/Math\.random/)
    })
})

describe('generateFarmerId — 문자 분포 (결정적 검사)', () => {
    // 확률적 분포 검사는 CI 게이트가 아니다(계획서 §9.3). 여기서는 0~255를 모두 한 번씩
    // 넣었을 때 각 문자가 정확히 같은 횟수로 나오는지만 본다 — 매핑 치우침을 잡는다.
    it('0~255 바이트를 고르게 넣으면 32문자가 정확히 같은 횟수로 나온다', () => {
        const all = Array.from({ length: 320 }, (_, i) => i % 256)
        const gen = fixedBytes(all)
        const counts = {}
        for (let i = 0; i < 32; i++) {
            const id = F.generateFarmerId({ randomBytes: gen })
            for (const ch of id.slice(3).replace('-', '')) counts[ch] = (counts[ch] || 0) + 1
        }
        // 320바이트 = 0~255 한 바퀴(문자당 8) + 0~63(문자당 2)
        expect(Object.keys(counts).sort().join('')).toBe(CROCKFORD)
        for (const ch of CROCKFORD) expect(counts[ch]).toBe(10)
    })
})

describe('generateUniqueFarmerId — 충돌 시 재생성', () => {
    it('첫 후보가 이미 있으면 다음 후보를 낸다', () => {
        const gen = fixedBytes([...Array(10).fill(0), ...Array(10).fill(1)])
        const taken = new Set(['FM-00000-00000'])
        const seen = []
        const id = F.generateUniqueFarmerId((c) => { seen.push(c); return taken.has(c) }, { randomBytes: gen })
        expect(id).toBe('FM-11111-11111')
        expect(seen).toEqual(['FM-00000-00000', 'FM-11111-11111'])
    })

    it('충돌이 없으면 한 번에 끝난다', () => {
        let calls = 0
        F.generateUniqueFarmerId(() => { calls++; return false }, { randomBytes: fixedBytes([7]) })
        expect(calls).toBe(1)
    })

    it('maxAttempts회 연속 충돌하면 예외 — 무한히 돌지 않는다', () => {
        let calls = 0
        expect(() => F.generateUniqueFarmerId(() => { calls++; return true }, { maxAttempts: 3 })).toThrow(/3회/)
        expect(calls).toBe(3)
    })

    it('기본 시도 횟수는 5', () => {
        let calls = 0
        expect(() => F.generateUniqueFarmerId(() => { calls++; return true })).toThrow()
        expect(calls).toBe(5)
    })

    it.each([
        ['Infinity', Infinity],
        ['0', 0],
        ['-1', -1],
        ['1.5', 1.5],
        ['NaN', NaN],
        ['안전 정수 밖', 2 ** 53],
        ['문자열', '3'],
        ['null', null]
    ])('maxAttempts=%s는 돌기 전에 RangeError', (_d, bad) => {
        let calls = 0
        // 검사가 빠져도 테스트가 멈추지 않게 콜백이 스스로 끊는다
        const exists = () => { if (++calls > 10) throw new Error('runaway'); return true }
        expect(() => F.generateUniqueFarmerId(exists,
            { maxAttempts: bad, randomBytes: (n) => new Uint8Array(n) })).toThrow(RangeError)
        expect(calls).toBe(0)
    })

    it('maxAttempts를 생략한 옵션 객체는 기본 5회', () => {
        let calls = 0
        expect(() => F.generateUniqueFarmerId(() => { calls++; return true },
            { randomBytes: (n) => new Uint8Array(n) })).toThrow(/5회/)
        expect(calls).toBe(5)
    })

    it('maxAttempts=1이면 한 번만 시도한다', () => {
        let calls = 0
        expect(() => F.generateUniqueFarmerId(() => { calls++; return true }, { maxAttempts: 1 })).toThrow(/1회/)
        expect(calls).toBe(1)
    })

    it('존재 검사 콜백이 없으면 TypeError', () => {
        expect(() => F.generateUniqueFarmerId(undefined)).toThrow(TypeError)
    })
})

describe('isValidFarmerId — 정규형만 참', () => {
    it.each([
        ['FM-7K3QD-9XW2M', true],
        ['FM-00000-00000', true],
        ['FM-ZZZZZ-ZZZZZ', true],
        ['fm-7k3qd-9xw2m', false],   // 소문자는 정규화 대상이지 저장값이 아니다
        ['FM7K3QD9XW2M', false],
        ['FM-7K3QD-9XW2', false],
        ['FM-7K3QD-9XW2MM', false],
        ['FM-7K3QI-9XW2M', false],   // I
        ['FM-7K3QL-9XW2M', false],   // L
        ['FM-7K3QO-9XW2M', false],   // O
        ['FM-7K3QU-9XW2M', false],   // U
        ['BH-7K3QD-9XW2M', false],
        [' FM-7K3QD-9XW2M', false],
        ['', false],
        [null, false],
        [12345, false]
    ])('%j → %s', (input, want) => {
        expect(F.isValidFarmerId(input)).toBe(want)
    })
})

describe('normalizeFarmerId — 대소문자·하이픈·공백', () => {
    it.each([
        ['FM-7K3QD-9XW2M', 'FM-7K3QD-9XW2M'],
        ['fm-7k3qd-9xw2m', 'FM-7K3QD-9XW2M'],
        ['FM7K3QD9XW2M', 'FM-7K3QD-9XW2M'],
        ['  FM 7K3QD 9XW2M  ', 'FM-7K3QD-9XW2M'],
        ['F-M-7K3-QD9-XW2M', 'FM-7K3QD-9XW2M'],
        ['ＦＭ－７Ｋ３ＱＤ－９ＸＷ２Ｍ', 'FM-7K3QD-9XW2M'],  // 전각
        // Crockford 별칭: I·L → 1, O → 0
        ['FM-IL0O0-00000', 'FM-11000-00000'],
        ['fm-o0000-0000l', 'FM-00000-00001']
    ])('%j → %s', (input, want) => {
        expect(F.normalizeFarmerId(input)).toBe(want)
        expect(F.isValidFarmerId(F.normalizeFarmerId(input))).toBe(true)
    })

    it.each([
        'FM-7K3QU-9XW2M',     // U는 별칭이 없다
        'FM-7K3QD-9XW2',      // 9자
        'FM-7K3QD-9XW2MM',    // 11자
        '7K3QD-9XW2M',        // 접두 없음
        'BH-7K3QD-9XW2M',
        'FM-7K3QD_9XW2M',
        '',
        '   '
    ])('%j → null', (input) => {
        expect(F.normalizeFarmerId(input)).toBeNull()
    })

    it('문자열이 아니면 null', () => {
        expect(F.normalizeFarmerId(null)).toBeNull()
        expect(F.normalizeFarmerId(undefined)).toBeNull()
        expect(F.normalizeFarmerId(123)).toBeNull()
    })

    it('생성한 ID는 정규화해도 그대로다', () => {
        const gen = fixedBytes([3, 141, 59, 26, 53, 58, 97, 93, 238, 46, 26, 43])
        for (let i = 0; i < 20; i++) {
            const id = F.generateFarmerId({ randomBytes: gen })
            expect(F.normalizeFarmerId(id)).toBe(id)
        }
    })
})

describe('normalizeName', () => {
    it.each([
        ['김철수', '김철수'],
        ['  김철수  ', '김철수'],
        ['김  철수', '김 철수'],
        ['김\t철수', '김 철수'],
        ['김　철수', '김 철수'],       // 전각 공백
        ['김 철수', '김 철수'],       // NBSP
        ['김철수(아들)', '김철수(아들)'],   // 괄호 주석은 지우지 않는다
        ['', ''],
        ['   ', '']
    ])('%j → %j', (input, want) => {
        expect(F.normalizeName(input)).toBe(want)
    })

    it('NFC — 자모 분리형(NFD) 한글을 완성형으로 합친다', () => {
        const nfd = '김철수'.normalize('NFD')
        expect(nfd).not.toBe('김철수')
        expect(F.normalizeName(nfd)).toBe('김철수')
    })

    it('문자열이 아니면 빈 문자열', () => {
        expect(F.normalizeName(null)).toBe('')
        expect(F.normalizeName(undefined)).toBe('')
        expect(F.normalizeName(42)).toBe('')
    })
})

describe('normalizePhone — 숫자만', () => {
    it.each([
        ['010-1234-5678', '01012345678'],    // 폼 입력(formatPhoneNumber)
        ['01012345678', '01012345678'],      // 토양 엑셀 가져오기(trim만)
        [' 010 1234 5678 ', '01012345678'],
        ['010.1234.5678', '01012345678'],
        ['(054) 673-1234', '0546731234'],
        ['02-123-4567', '021234567'],
        ['+82 10-1234-5678', '01012345678'],
        ['+821012345678', '01012345678'],
        ['+82 (0)10-1234-5678', '01012345678'],
        ['0082-10-1234-5678', '01012345678'],
        ['+82 54-673-1234', '0546731234'],
        ['８２１０', '8210'],                  // 전각 숫자, 맨 82는 국가번호로 보지 않는다
        ['821012345678', '821012345678'],
        ['０１０－１２３４－５６７８', '01012345678'],
        ['+82', ''],
        ['', ''],
        ['없음', '']
    ])('%j → %j', (input, want) => {
        expect(F.normalizePhone(input)).toBe(want)
    })

    it('숫자형 셀 값도 받는다 (앞자리 0 복원은 하지 않는다)', () => {
        expect(F.normalizePhone(1012345678)).toBe('1012345678')
    })

    it('문자열·숫자가 아니면 빈 문자열', () => {
        expect(F.normalizePhone(null)).toBe('')
        expect(F.normalizePhone(undefined)).toBe('')
        expect(F.normalizePhone({})).toBe('')
    })
})

describe('applicantKey — 신청인 조회 키', () => {
    it.each([
        // [설명, 이름, 전화, 기대 키]
        ['기본', '김철수', '010-1234-5678', '김철수|01012345678'],
        ['전화 표기 차이 — 하이픈 없음', '김철수', '01012345678', '김철수|01012345678'],
        ['전화 표기 차이 — 국가번호', '김철수', '+82 10 1234 5678', '김철수|01012345678'],
        ['이름 공백 차이', ' 김  철수 ', '010-1234-5678', '김 철수|01012345678'],
        ['동명이인 — 전화가 다르면 다른 키', '김철수', '010-9999-0000', '김철수|01099990000'],
        ['가족 공유 번호 — 이름이 다르면 다른 키', '김영희', '010-1234-5678', '김영희|01012345678'],
        ['괄호 주석은 다른 키', '김철수(아들)', '010-1234-5678', '김철수(아들)|01012345678'],
        ['이름 빈 값', '', '010-1234-5678', null],
        ['이름 공백만', '   ', '010-1234-5678', null],
        ['전화 빈 값', '김철수', '', null],
        ['전화에 숫자 없음', '김철수', '없음', null],
        ['둘 다 없음', undefined, undefined, null]
    ])('%s', (_desc, name, phone, want) => {
        expect(F.applicantKey(name, phone)).toBe(want)
    })

    it('기존 두 저장 표기(폼·토양 가져오기)가 같은 키가 된다', () => {
        expect(F.applicantKey('김철수', '010-1234-5678')).toBe(F.applicantKey('김철수', '01012345678'))
    })
})

describe('resolveFarmerLink — 연결 기준 (계획서 §3.6.2)', () => {
    const app = { name: '김철수', phoneNumber: '010-1234-5678' }
    const KEY = '김철수|01012345678'

    it.each(['토양', '물', 'compost', '중금속'])('%s — 신청인 기준, 자동 재사용 가능', (type) => {
        expect(F.resolveFarmerLink({ ...app, producerName: '박생산' }, type))
            .toEqual({ basis: 'applicant', key: KEY, autoReuse: true })
    })

    it('잔류농약 — producerName 비었음 → 신청인 기준', () => {
        expect(F.resolveFarmerLink({ ...app, producerName: '' }, '잔류농약'))
            .toEqual({ basis: 'applicant', key: KEY, autoReuse: true })
        expect(F.resolveFarmerLink({ ...app, producerName: '   ' }, '잔류농약'))
            .toEqual({ basis: 'applicant', key: KEY, autoReuse: true })
        expect(F.resolveFarmerLink({ ...app }, '잔류농약'))
            .toEqual({ basis: 'applicant', key: KEY, autoReuse: true })
    })

    it('잔류농약 — producerName이 정규화 후 신청인과 같음 → 신청인 기준', () => {
        expect(F.resolveFarmerLink({ ...app, producerName: ' 김철수 ' }, '잔류농약'))
            .toEqual({ basis: 'applicant', key: KEY, autoReuse: true })
        expect(F.resolveFarmerLink({ ...app, producerName: '김철수'.normalize('NFD') }, '잔류농약'))
            .toEqual({ basis: 'applicant', key: KEY, autoReuse: true })
    })

    it('잔류농약 — producerName이 신청인과 다름 → 생산자 기준, 이름만 키, 자동 재사용 금지', () => {
        expect(F.resolveFarmerLink({ ...app, producerName: ' 박  생산 ' }, '잔류농약'))
            .toEqual({ basis: 'producer', key: '박 생산', autoReuse: false })
    })

    it('잔류농약 — 신청인 이름이 비고 생산자만 있으면 생산자 기준', () => {
        expect(F.resolveFarmerLink({ name: '', phoneNumber: '010-1234-5678', producerName: '박생산' }, '잔류농약'))
            .toEqual({ basis: 'producer', key: '박생산', autoReuse: false })
    })

    it('잔류농약 — 같은 생산자 이름이면 신청인이 달라도 키는 같지만 자동 재사용은 여전히 금지', () => {
        const a = F.resolveFarmerLink({ name: '김철수', phoneNumber: '010-1111-1111', producerName: '박생산' }, '잔류농약')
        const b = F.resolveFarmerLink({ name: '이영희', phoneNumber: '010-2222-2222', producerName: '박생산' }, '잔류농약')
        expect(a.key).toBe(b.key)
        expect(a.autoReuse).toBe(false)
        expect(b.autoReuse).toBe(false)
    })

    it('신청인 키를 만들 수 없으면 자동 재사용 금지', () => {
        expect(F.resolveFarmerLink({ name: '김철수', phoneNumber: '' }, '토양'))
            .toEqual({ basis: 'applicant', key: null, autoReuse: false })
        expect(F.resolveFarmerLink({ name: '', phoneNumber: '', producerName: '' }, '잔류농약'))
            .toEqual({ basis: 'applicant', key: null, autoReuse: false })
        expect(F.resolveFarmerLink(null, '토양'))
            .toEqual({ basis: 'applicant', key: null, autoReuse: false })
    })

    it('잔류농약 판정 문자열은 pesticide-script.js의 SAMPLE_TYPE과 같다', () => {
        const src = readFileSync(resolve(__dirname, '../../src/pesticide/pesticide-script.js'), 'utf8')
        expect(src).toContain(`const SAMPLE_TYPE = '${F.PESTICIDE_SAMPLE_TYPE}';`)
    })
})

describe('classifyEntryEra — Q17 createdAt 경계 (KST 자정)', () => {
    it('경계 상수 두 표현이 같은 순간이다', () => {
        expect(F.FARMER_ID_START_ISO).toBe('2027-01-01T00:00:00+09:00')
        expect(F.FARMER_ID_START_MS).toBe(Date.parse(F.FARMER_ID_START_ISO))
        expect(new Date(F.FARMER_ID_START_MS).toISOString()).toBe('2026-12-31T15:00:00.000Z')
    })

    it.each([
        ['2026-12-31T23:59:59.999+09:00', 'before'],
        ['2027-01-01T00:00:00+09:00', 'new'],
        ['2027-01-01T00:00:00.000+09:00', 'new'],
        // 앱이 실제로 저장하는 형태(toISOString, UTC)
        ['2026-12-31T14:59:59.999Z', 'before'],
        ['2026-12-31T15:00:00.000Z', 'new'],
        // UTC 연도로 자르면 틀리는 구간 — 한국 시각 1월 1일 08:59
        ['2026-12-31T23:59:00.000Z', 'new'],
        ['2027-01-01T08:59:59+09:00', 'new'],
        ['2026-12-31T09:59:59.999-05:00', 'before'],
        ['2026-12-31T10:00:00-05:00', 'new'],
        ['2026-06-01T09:00:00.000Z', 'before'],
        ['2028-03-15T00:00Z', 'new'],
        ['  2027-01-01T00:00:00+09:00  ', 'new']
    ])('%s → %s', (input, want) => {
        expect(F.classifyEntryEra(input)).toBe(want)
    })

    it('epoch ms도 받는다', () => {
        expect(F.classifyEntryEra(F.FARMER_ID_START_MS - 1)).toBe('before')
        expect(F.classifyEntryEra(F.FARMER_ID_START_MS)).toBe('new')
        expect(F.classifyEntryEra(0)).toBe('before')
        expect(F.classifyEntryEra(8.64e15)).toBe('new')
        expect(F.classifyEntryEra(-8.64e15)).toBe('before')
    })

    it.each([
        ['1e100', 1e100],
        ['-1e100', -1e100],
        ['8.64e15 + 1', 8640000000000001],
        ['-8.64e15 - 1', -8640000000000001]
    ])('Date가 표현하지 못하는 ms(%s)는 invalid', (_d, ms) => {
        expect(F.classifyEntryEra(ms)).toBe('invalid')
    })

    it('0~99년 ISO를 1900년대로 읽지 않는다', () => {
        expect(F.classifyEntryEra('0050-06-01T00:00:00Z')).toBe('before')
        expect(F.classifyEntryEra('0000-02-29T00:00:00Z')).toBe('before')   // 0년은 윤년
        expect(F.classifyEntryEra('0001-02-29T00:00:00Z')).toBe('invalid')
        expect(F.classifyEntryEra('9999-12-31T23:59:59.999Z')).toBe('new')
    })

    it('앱의 new Date().toISOString() 결과와 왕복한다', () => {
        const at = (ms) => new Date(ms).toISOString()
        expect(F.classifyEntryEra(at(F.FARMER_ID_START_MS - 1))).toBe('before')
        expect(F.classifyEntryEra(at(F.FARMER_ID_START_MS))).toBe('new')
    })

    it.each([
        ['빈 문자열', ''],
        ['날짜 아님', 'abc'],
        ['날짜만 — 접수일자를 잘못 넘긴 경우', '2027-01-01'],
        ['오프셋 없음 — 기기 시간대에 따라 답이 갈린다', '2027-01-01T00:00:00'],
        ['달력에 없는 날', '2027-02-30T00:00:00Z'],
        ['13월', '2027-13-01T00:00:00Z'],
        ['24시', '2027-01-01T24:00:00Z'],
        ['60분', '2027-01-01T00:60:00Z'],
        ['오프셋 범위 밖', '2027-01-01T00:00:00+24:00'],
        ['밀리초 4자리', '2027-01-01T00:00:00.1234Z'],
        ['슬래시 표기', '2027/01/01 00:00:00'],
        ['NaN', NaN],
        ['Infinity', Infinity],
        ['null', null],
        ['undefined', undefined],
        ['Date 객체', new Date('2027-01-02T00:00:00Z')],
        ['객체', {}]
    ])('%s → invalid', (_desc, input) => {
        expect(F.classifyEntryEra(input)).toBe('invalid')
    })
})

describe('entryTimeMs — classifyEntryEra와 같은 시각 해석', () => {
    let F
    beforeAll(async () => {
        await import('../../src/shared/farmer-id.js')
        F = window.FarmerId
    })

    it.each([
        ['2027-01-01T00:00:00+09:00', Date.UTC(2026, 11, 31, 15)],
        ['2028-02-29T12:00:00Z', Date.UTC(2028, 1, 29, 12)],
        [1000, 1000]
    ])('%j → %d', (v, ms) => {
        expect(F.entryTimeMs(v)).toBe(ms)
    })

    it.each(['2027-02-29T00:00:00Z', '2027-13-01T00:00:00Z', '2027-01-01T00:00:00', ' 2027-01-01T00:00:00Z', NaN, 8.64e15 + 1, null])(
        '%j → NaN', (v) => {
            expect(F.entryTimeMs(v)).toBeNaN()
        })

    it('classifyEntryEra는 앞뒤 공백을 걷어 같은 해석을 쓴다', () => {
        expect(F.classifyEntryEra(' 2027-01-01T00:00:00+09:00 ')).toBe('new')
    })
})
