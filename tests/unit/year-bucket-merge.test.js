// SAMPL-1-217: 연도 대장 쓰기 직전 3자 병합 — 다른 창의 접수·수정·삭제를 덮지 않는다
import { describe, it, expect, beforeAll } from 'vitest'

/** @type {any} */
let M

beforeAll(async () => {
    await import('../../src/shared/year-bucket-merge.js')
    M = /** @type {any} */ (window).YearBucketMerge
})

const r = (id, extra = {}) => ({ id, receptionNumber: String(id), farmName: `농가${id}`, ...extra })
const ids = (logs) => logs.map(l => l.id)

describe('print — 키 순서와 무관한 지문', () => {
    it('같은 내용이면 키 순서가 달라도 같다', () => {
        expect(M.print({ a: 1, b: { c: 2, d: 3 } })).toBe(M.print({ b: { d: 3, c: 2 }, a: 1 }))
    })
    it('값이 다르면 다르다', () => expect(M.print({ a: 1 })).not.toBe(M.print({ a: 2 })))
    it('배열 순서는 본다', () => expect(M.print({ a: [1, 2] })).not.toBe(M.print({ a: [2, 1] })))
})

describe('merge', () => {
    it('다른 창이 새로 저장한 접수를 들인다 (재현: 다른 창의 8번이 사라지던 것)', () => {
        const loaded = [r('1'), r('2')]
        const base = M.snapshot(loaded)
        const stored = [r('1'), r('2'), r('8')]          // 다른 창이 8 을 저장
        const mine = [r('1'), r('2'), r('9')]            // 이 창은 9 를 접수
        const out = M.merge({ mine, stored, base })
        expect(ids(out.logs)).toEqual(['1', '2', '9', '8'])
        expect(ids(out.adopted)).toEqual(['8'])
        expect(out.conflicts).toEqual([])
    })

    it('이 창이 지운 접수는 저장소에 남아 있어도 되살리지 않는다', () => {
        const loaded = [r('1'), r('2')]
        const base = M.snapshot(loaded)
        const out = M.merge({ mine: [r('1')], stored: loaded, base })
        expect(ids(out.logs)).toEqual(['1'])
        expect(out.adopted).toEqual([])
    })

    it('다른 창이 지운 접수를 이 창의 옛 목록으로 되살리지 않는다', () => {
        const loaded = [r('1'), r('2')]
        const base = M.snapshot(loaded)
        const out = M.merge({ mine: [r('1'), r('2'), r('3')], stored: [r('1')], base })
        expect(ids(out.logs)).toEqual(['1', '3'])
        expect(ids(out.removedByOther)).toEqual(['2'])
    })

    it('다른 창의 수정을 이 창의 옛 값으로 되돌리지 않는다', () => {
        const loaded = [r('1'), r('2')]
        const base = M.snapshot(loaded)
        const out = M.merge({ mine: [r('1'), r('2'), r('3')], stored: [r('1', { farmName: '고친농가' }), r('2')], base })
        expect(out.logs.find(l => l.id === '1').farmName).toBe('고친농가')
        expect(ids(out.updatedByOther)).toEqual(['1'])
    })

    it('이 창만 고친 것은 이 창 값으로 쓴다', () => {
        const loaded = [r('1')]
        const base = M.snapshot(loaded)
        const out = M.merge({ mine: [r('1', { note: '내 수정' })], stored: loaded, base })
        expect(out.logs[0].note).toBe('내 수정')
        expect(out.conflicts).toEqual([])
    })

    it('같은 접수를 양쪽이 고쳤으면 고르지 않고 충돌로 돌려준다', () => {
        const base = M.snapshot([r('1')])
        const out = M.merge({ mine: [r('1', { note: '이 창' })], stored: [r('1', { note: '다른 창' })], base })
        expect(out.conflicts.map(c => [c.id, c.kind])).toEqual([['1', 'both-changed']])
    })

    it('이 창이 고친 것을 다른 창이 지웠으면 충돌', () => {
        const base = M.snapshot([r('1'), r('2')])
        const out = M.merge({ mine: [r('1', { note: '이 창' }), r('2')], stored: [r('2')], base })
        expect(out.conflicts.map(c => c.kind)).toEqual(['deleted-by-other'])
    })

    it('이 창이 지운 것을 다른 창이 고쳤으면 충돌', () => {
        const base = M.snapshot([r('1'), r('2')])
        const out = M.merge({ mine: [r('2')], stored: [r('1', { note: '다른 창' }), r('2')], base })
        expect(out.conflicts.map(c => c.kind)).toEqual(['changed-by-other'])
    })

    it('읽기 마이그레이션으로 메모리만 달라진 것은 이 창의 수정이 아니다', () => {
        const raw = [r('1')]
        const migrated = [r('1', { landClass1: '농가의뢰' })]
        const base = M.snapshot(migrated, raw)
        // 다른 창이 1 을 고쳤다 — 이 창은 마이그레이션만 했으니 충돌이 아니라 다른 창 값을 받는다
        const out = M.merge({ mine: migrated, stored: [r('1', { farmName: '고친농가' })], base })
        expect(out.conflicts).toEqual([])
        expect(out.logs[0].farmName).toBe('고친농가')
    })

    it('다른 창이 같은 마이그레이션 결과를 저장했을 뿐이면 바뀐 것으로 보지 않는다', () => {
        const raw = [r('1')]
        const migrated = [r('1', { landClass1: '농가의뢰' })]
        const base = M.snapshot(migrated, raw)
        const mine = [r('1', { landClass1: '농가의뢰', note: '이 창' })]
        const out = M.merge({ mine, stored: migrated, base })
        expect(out.conflicts).toEqual([])
        expect(out.logs[0].note).toBe('이 창')
    })

    it('저장소를 읽을 수 없으면(캐시 정리로 키가 지워짐 등) 이 창 목록을 그대로 쓴다 — 전부 지워진 것으로 읽지 않는다', () => {
        const base = M.snapshot([r('1'), r('2')])
        const out = M.merge({ mine: [r('1'), r('2')], stored: null, base })
        expect(ids(out.logs)).toEqual(['1', '2'])
        expect(out.removedByOther).toEqual([])
    })

    it('이 연도를 읽은 적이 없으면(base 없음) 합집합 — 아무것도 지우지 않는다', () => {
        const out = M.merge({ mine: [r('1', { note: 'x' })], stored: [r('1'), r('2')], base: null })
        expect(ids(out.logs)).toEqual(['1', '2'])
        expect(out.logs[0].note).toBe('x')
        expect(out.conflicts).toEqual([])
    })

    it('클라우드에서 다시 받은 사본처럼 동기화 꼬리표만 달라졌으면 바뀐 것으로 보지 않는다', () => {
        const mine = [r('1', { updatedAt: '2026-01-01T00:00:00.000Z' }), r('2', { done: true })]
        const base = M.snapshot([r('1', { updatedAt: '2026-01-01T00:00:00.000Z' }), r('2')])
        const ts = { seconds: 1800000000, nanoseconds: 0 }
        const stored = [{ ...r('1'), updatedAt: ts, syncedAt: ts, createdAt: ts }, { syncedAt: ts, ...r('2'), updatedAt: ts }]
        const out = M.merge({ mine, stored, base })
        expect(out.conflicts).toEqual([])
        expect(out.updatedByOther).toEqual([])
        expect(out.logs[1].done).toBe(true)
    })

    it('꼬리표 말고 내용이 다르면 여전히 바뀐 것이다', () => {
        const base = M.snapshot([r('1')])
        const out = M.merge({ mine: [r('1', { note: '이 창' })], stored: [r('1', { note: '다른 창', syncedAt: 1 })], base })
        expect(out.conflicts.map(c => c.kind)).toEqual(['both-changed'])
    })

    it('저장소에 이 창이 알던 접수가 하나도 없으면(캐시 정리 뒤 다른 창이 새로 만든 대장) 아무것도 빼지 않고 합친다', () => {
        const base = M.snapshot([r('1'), r('2')])
        const out = M.merge({ mine: [r('1'), r('2'), r('4')], stored: [r('3')], base })
        expect(ids(out.logs).sort()).toEqual(['1', '2', '3', '4'])
        expect(out.removedByOther).toEqual([])
    })

    it('저장소와 이어지는지 모를 때(unrelated)도 이 창이 지운 접수는 다시 들이지 않는다', () => {
        const base = M.snapshot([r('1'), r('2')])
        const out = M.merge({ mine: [r('2')], stored: [r('1'), r('2')], base, unrelated: true })
        expect(ids(out.logs)).toEqual(['2'])
    })

    it('unrelated 면 저장소에 없는 이 창의 접수를 「다른 창이 지운 것」으로 빼지 않는다', () => {
        const base = M.snapshot([r('1'), r('2')])
        const out = M.merge({ mine: [r('1'), r('2')], stored: [r('2')], base, unrelated: true })
        expect(ids(out.logs)).toEqual(['1', '2'])
        expect(out.removedByOther).toEqual([])
    })

    it('명시적으로 넣은 접수(explicit)는 기준과 같아도 다른 창의 삭제와 충돌로 알린다', () => {
        const base = M.snapshot([r('1'), r('2')])
        const out = M.merge({ mine: [r('1'), r('2')], stored: [r('2')], base, explicit: new Set(['1']) })
        expect(out.conflicts.map(c => [c.id, c.kind])).toEqual([['1', 'deleted-by-other']])
    })

    it('이 창의 레코드 객체는 그대로 둔다(토양이 밖에 넘긴 참조를 쓴다)', () => {
        const mine = [r('1')]
        const base = M.snapshot(mine)
        const out = M.merge({ mine, stored: [r('1'), r('2')], base })
        expect(out.logs[0]).toBe(mine[0])
    })
})

describe('assignLegacyIds — ID 없는 옛 접수', () => {
    it('내용으로 정하지 않는다 — 같은 내용의 독립된 사본은 다른 ID(클라우드 같은 문서가 되지 않는다)', () => {
        const mk = () => [{ receptionNumber: '1', farmName: '옛' }, r('2')]
        const id = M.assignLegacyIds(mk())[0].id
        expect(id).toBeTruthy()
        expect(M.assignLegacyIds(mk())[0].id).not.toBe(id)
    })
    it('내용이 같은 두 건은 서로 다른 ID(하나로 합치지 않는다)', () => {
        const out = M.assignLegacyIds([{ farmName: '옛' }, { farmName: '옛' }])
        expect(out[0].id).not.toBe(out[1].id)
    })
    it('이미 ID 가 있으면 건드리지 않는다', () => expect(M.assignLegacyIds([r('7')])[0].id).toBe('7'))
    it('같은 파일을 두 번 들여 이미 같은 ID 가 있으면 다른 ID 를 고른다', () => {
        const first = M.assignLegacyIds([{ farmName: '옛' }])[0]
        const out = M.assignLegacyIds([first, { farmName: '옛' }])
        expect(out[1].id).not.toBe(first.id)
    })
    it('unrelated 여도 명시적으로 들인 접수가 저장소에 없으면 충돌', () => {
        const base = M.snapshot([r('1'), r('2')])
        const out = M.merge({ mine: [r('1'), r('2')], stored: [r('2')], base, unrelated: true, explicit: new Set(['1']) })
        expect(out.conflicts.map(c => c.kind)).toEqual(['deleted-by-other'])
    })
    it('parseStored 는 같은 문자열에 같은 ID 를 붙인다(쓰지 못한 동안 이 창 안에서 같은 접수로 본다)', () => {
        const text = JSON.stringify([{ farmName: '옛' }, r('2'), { farmName: '옛2' }])
        const a = M.parseStoredFilled(text)
        expect(a.filled).toBe(2)
        expect(M.parseStored(text).map(l => l.id)).toEqual(a.logs.map(l => l.id))
        expect(M.parseStored(JSON.stringify([{ farmName: '옛' }]))[0].id).not.toBe(a.logs[0].id) // 다른 문자열이면 새로
        expect(M.parseStoredFilled(JSON.stringify([r('2')])).filled).toBe(0)
    })
    it('merge: 기준에 없는 같은 ID 를 두 창이 각각 다른 내용으로 넣었으면 덮지 않고 충돌', () => {
        const base = M.snapshot([r('1')])
        const out = M.merge({ mine: [r('1'), r('9', { farmName: '이 창' })], stored: [r('1'), r('9', { farmName: '다른 창' })], base })
        expect(out.conflicts.map(c => [c.id, c.kind])).toEqual([['9', 'both-changed']])
        const same = M.merge({ mine: [r('1'), r('9', { syncedAt: 1 })], stored: [r('1'), r('9')], base })
        expect(same.conflicts).toEqual([])
    })
    it('merge 는 클라우드 문서 경로처럼 앞뒤 공백을 뺀 ID 로 맞춘다', () => {
        const base = M.snapshot([r('1')])
        for (const [mineId, storedId] of [[' 9', '9'], ['9', ' 9']]) {
            const out = M.merge({ mine: [r('1'), r(mineId, { farmName: '이 창' })], stored: [r('1'), r(storedId, { farmName: '다른 창' })], base })
            expect(out.conflicts.map(c => c.id)).toEqual(['9'])
        }
    })
})

describe('parseStored', () => {
    it('없음·빈 문자열·깨짐·배열 아님은 null', () => {
        expect(M.parseStored(null)).toBeNull()
        expect(M.parseStored('')).toBeNull()
        expect(M.parseStored('{oops')).toBeNull()
        expect(M.parseStored('{"a":1}')).toBeNull()
    })
    it('빈 배열은 빈 배열(읽었다)', () => expect(M.parseStored('[]')).toEqual([]))
})

describe('overlappingNumbers — 병합으로 들어온 접수와 번호가 겹치는 것', () => {
    const kept = [{ receptionNumber: '8' }, { receptionNumber: ' 012 ' }, { receptionNumber: 'F9' }]
    it('겹치지 않으면 빈 배열', () => expect(M.overlappingNumbers(kept, [{ receptionNumber: '3' }])).toEqual([]))
    it('이미 있는 번호와 겹친다', () => expect(M.overlappingNumbers(kept, [{ receptionNumber: '8' }])).toEqual(['8']))
    it('012 와 12 는 같은 번호', () => expect(M.overlappingNumbers(kept, [{ receptionNumber: '12' }])).toEqual(['12']))
    it('숫자가 아닌 번호도 문자열로 견준다', () => expect(M.overlappingNumbers(kept, [{ receptionNumber: 'F9' }])).toEqual(['F9']))
    it('들어온 것끼리 겹쳐도 알린다', () => expect(M.overlappingNumbers([], [{ receptionNumber: '5' }, { receptionNumber: '5' }])).toEqual(['5']))
    it('번호 없는 접수·null 은 무시', () => expect(M.overlappingNumbers(kept, [{}, null, { receptionNumber: '' }])).toEqual([]))
    it('여러 개는 번호순으로 한 번씩', () => expect(M.overlappingNumbers(kept, [{ receptionNumber: '12' }, { receptionNumber: '8' }, { receptionNumber: '8' }])).toEqual(['8', '12']))
    it('키 함수를 바꿀 수 있다(토양: 경지구분별 번호)', () => {
        const key = (l) => `${l.landClass1} ${l.receptionNumber}`
        expect(M.overlappingNumbers([{ landClass1: '논', receptionNumber: '1' }], [{ landClass1: '밭', receptionNumber: '1' }], key)).toEqual([])
    })
})
