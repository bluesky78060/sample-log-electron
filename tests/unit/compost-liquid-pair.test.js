// SAMPL-1-216: 「액비도 함께 접수」 순수 규칙
import { describe, it, expect, beforeAll } from 'vitest'

/** @type {any} */
let P

beforeAll(async () => {
    await import('../../src/compost/compost-liquid-pair.js')
    P = /** @type {any} */ (window).CompostLiquidPair
})

describe('liquidAnimalNotice — 흙토람 액비처방용 축종이 아닌 것(안내만, 막지 않는다)', () => {
    it.each(['소', '돼지', '기타', '염소', '흑염소', '말', '사슴', '토끼', '양', '', undefined])('%s 는 안내하지 않는다', (a) => {
        expect(P.liquidAnimalNotice(a)).toBe('')
    })
    it.each(['닭·오리 등', '닭', '오리', '메추리', '칠면조', '가금류', '육계', '산란계', '거위', '타조', '오골계', '메추라기'])('%s 는 안내한다', (a) => {
        expect(P.liquidAnimalNotice(a)).toContain('액비처방용 축종')
    })
})

describe('overlappingNumbers — 병합으로 들어온 접수와 번호가 겹치는 것', () => {
    const kept = [{ receptionNumber: '8' }, { receptionNumber: ' 012 ' }, { receptionNumber: 'F9' }]
    it('겹치지 않으면 빈 배열', () => expect(P.overlappingNumbers(kept, [{ receptionNumber: '3' }])).toEqual([]))
    it('이미 있는 번호와 겹친다', () => expect(P.overlappingNumbers(kept, [{ receptionNumber: '8' }])).toEqual(['8']))
    it('012 와 12 는 같은 번호', () => expect(P.overlappingNumbers(kept, [{ receptionNumber: '12' }])).toEqual(['12']))
    it('숫자가 아닌 번호도 문자열로 견준다', () => expect(P.overlappingNumbers(kept, [{ receptionNumber: 'F9' }])).toEqual(['F9']))
    it('들어온 것끼리 겹쳐도 알린다', () => expect(P.overlappingNumbers([], [{ receptionNumber: '5' }, { receptionNumber: '5' }])).toEqual(['5']))
    it('번호 없는 접수·null 은 무시', () => expect(P.overlappingNumbers(kept, [{}, null, { receptionNumber: '' }])).toEqual([]))
    it('여러 개는 번호순으로 한 번씩', () => expect(P.overlappingNumbers(kept, [{ receptionNumber: '12' }, { receptionNumber: '8' }, { receptionNumber: '8' }])).toEqual(['8', '12']))
})

describe('baseNumber — N+1 을 만들 수 있는 번호', () => {
    it('숫자만 받는다', () => {
        expect(P.baseNumber('12')).toBe(12)
        expect(P.baseNumber(' 012 ')).toBe(12)
    })
    it.each(['', '0', '5-1', 'F5', '1.5', '-3', 'abc', null, undefined, '1234567890'])('%s 는 받지 않는다', (v) => {
        expect(P.baseNumber(v)).toBeNull()
    })
})

describe('usedNumbers — N·N+1 중 쓰인 번호', () => {
    const logs = [{ receptionNumber: '7' }, { receptionNumber: '012' }, { receptionNumber: '5-1' }, { receptionNumber: 'F9' }, null]
    it('겹치지 않으면 빈 배열', () => {
        expect(P.usedNumbers(logs, 20)).toEqual([])
    })
    it('N 이 쓰였다', () => expect(P.usedNumbers(logs, 7)).toEqual([7]))
    it('N+1 이 쓰였다', () => expect(P.usedNumbers(logs, 6)).toEqual([7]))
    it('앞뒤 공백·0 접두사가 있어도 같은 번호', () => expect(P.usedNumbers([{ receptionNumber: ' 012 ' }, { receptionNumber: '0012' }], 12)).toEqual([12]))
    it('012 와 12 는 같은 번호', () => expect(P.usedNumbers(logs, 11)).toEqual([12]))
    it('둘 다 쓰였다', () => expect(P.usedNumbers([{ receptionNumber: '3' }, { receptionNumber: '4' }], 3)).toEqual([3, 4]))
    it('5-1·F9 같은 형식은 정수 번호와 겹치지 않는다', () => {
        expect(P.usedNumbers(logs, 5)).toEqual([])
        expect(P.usedNumbers(logs, 9)).toEqual([])
    })
    it('배열이 아니면 빈 배열', () => expect(P.usedNumbers(undefined, 1)).toEqual([]))
})

describe('성능 — 큰 대장에서도 한 번 훑는다', () => {
    it('1~5000번이 찬 대장에서 nextFreePair 가 즉시 끝난다', () => {
        const logs = Array.from({ length: 5000 }, (_, i) => ({ receptionNumber: String(i + 1) }))
        const t = performance.now()
        expect(P.nextFreePair(logs, 1)).toBe(5001)
        expect(performance.now() - t).toBeLessThan(200)
    })
})

describe('nextFreePair — 비어 있는 연속 번호', () => {
    it('base 부터 둘 다 빈 첫 짝', () => {
        const logs = [{ receptionNumber: '7' }, { receptionNumber: '10' }]
        expect(P.nextFreePair(logs, 6)).toBe(8)
        expect(P.nextFreePair(logs, 9)).toBe(11)
        expect(P.nextFreePair(logs, 20)).toBe(20)
    })
})

describe('buildLiquidRecord — 액비 레코드', () => {
    const compost = {
        id: 'c1', groupId: 'g1', receptionNumber: '12', sampleType: '가축분퇴비', animalType: '돼지',
        name: '김가상', phoneNumber: '010-0000-1111', farmName: '합성축산', farmArea: 2000, date: '2027-01-15',
        productionDate: '2027-01-10', sampleCount: '2', rawMaterials: '돈분', purpose: '퇴비', note: '메모', farmerId: 'F-1'
    }
    /** @type {any} */
    let liquid
    beforeAll(() => {
        liquid = P.buildLiquidRecord(compost, {
            id: 'l1', receptionNumber: '13', productionDate: '2027-01-11', sampleCount: '', rawMaterials: '뇨', purpose: '액비', note: ''
        })
    })
    it('따로 쓰는 칸과 번호·종류만 바뀐다', () => {
        expect(liquid).toMatchObject({ id: 'l1', receptionNumber: '13', sampleType: '가축분뇨발효액',
            productionDate: '2027-01-11', rawMaterials: '뇨', purpose: '액비', note: '' })
        expect(liquid.sampleCount).toBe('1')
    })
    it('나머지는 퇴비와 같다 — groupId 포함', () => {
        for (const k of ['groupId', 'animalType', 'name', 'phoneNumber', 'farmName', 'farmArea', 'date'])
            expect(liquid[k]).toEqual(/** @type {any} */ (compost)[k])
    })
    it('농가 연결 표시는 복사하지 않는다 — 저장 직전 두 건에 같이 붙는다', () => {
        expect(liquid.farmerId).toBeUndefined()
    })
    it('원본 퇴비 객체를 바꾸지 않는다', () => {
        expect(compost.sampleType).toBe('가축분퇴비')
        expect(compost.farmerId).toBe('F-1')
    })
})
