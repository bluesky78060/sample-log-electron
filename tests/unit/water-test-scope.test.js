import { describe, it, expect } from 'vitest'
import {
    normalizeTestItems, normalizePurpose, isFieldApplicable, applicableFields, resultText, standardFor, NOT_APPLICABLE_TEXT,
    COLIFORM_PURPOSES,
} from '../../src/shared/water-test-scope.js'

// 두 화면의 WATER_QUALITY_FIELDS 와 같은 모양(검사에 필요한 키만)
const ALL = [
    { key: 'pH', living: '5.8~8.5', agri: '6.0~8.5' },
    { key: 'ec', living: '-', agri: '-' },
    { key: 'totalColiform', living: '5,000 이하', agri: '-' },
    { key: 'nitrate', living: '20 이하', agri: '20 이하' },
    { key: 'benzene', living: '0.015 이하', agri: '-', livingOnly: true },
]
const keys = (/** @type {{key:string}[]} */ fs) => fs.map(f => f.key)

describe('SAMPL-1-218 pH 단독 접수', () => {
    it('pH 접수는 pH 한 칸만 입력 대상이다', () => {
        expect(keys(applicableFields(ALL, { testItems: 'pH', purpose: '글로벌GAP' }))).toEqual(['pH'])
    })
    it('목적이 글로벌GAP 이어도 pH 접수에는 대장균이 열리지 않는다', () => {
        expect(isFieldApplicable(ALL[2], { testItems: 'pH', purpose: '글로벌GAP' })).toBe(false)
    })
    it('pH 접수의 기준은 농업용수 기준(6.0~8.5)이다 — 생활용수 기준(5.8~8.5)이 아니다', () => {
        expect(standardFor(ALL[0], 'pH')).toBe('6.0~8.5')
        expect(standardFor(ALL[0], 'PH')).toBe('6.0~8.5')
    })
    it('PH·ph·"pH 단독" 표기도 pH 접수로 본다(가져오기 값 흔들림)', () => {
        for (const v of ['PH', 'ph', ' pH ', 'pH 단독']) {
            expect(normalizeTestItems(v)).toBe('pH')
            expect(keys(applicableFields(ALL, { testItems: v }))).toEqual(['pH'])
        }
    })
    it('다른 검사항목 이름은 건드리지 않는다', () => {
        expect(normalizeTestItems('농업용수')).toBe('농업용수')
        expect(normalizeTestItems('phosphorus')).toBe('phosphorus')
        expect(normalizeTestItems(undefined)).toBe('')
    })
})

describe('SAMPL-1-218 대장균(총대장균군) 입력 대상', () => {
    it('생활용수는 대장균을 입력한다(목적 무관)', () => {
        for (const purpose of ['참고용', 'GAP', '글로벌GAP', '']) {
            expect(isFieldApplicable(ALL[2], { testItems: '생활용수', purpose })).toBe(true)
        }
    })
    it('검사항목이 비어 있으면 생활용수처럼 전 항목이다(기존 동작)', () => {
        expect(keys(applicableFields(ALL, { testItems: '' }))).toEqual(keys(ALL))
    })
    it('농업용수 + 글로벌GAP 은 대장균을 입력한다', () => {
        const log = { testItems: '농업용수', purpose: '글로벌GAP' }
        expect(isFieldApplicable(ALL[2], log)).toBe(true)
        expect(keys(applicableFields(ALL, log))).toEqual(['pH', 'ec', 'totalColiform', 'nitrate'])
    })
    it('가져오기 표기(글로벌 GAP, Global GAP, GLOBALG.A.P.)도 글로벌GAP 으로 본다', () => {
        for (const purpose of ['글로벌 GAP', 'Global GAP', 'GLOBALGAP', 'GlobalG.A.P.', ' 글로벌GAP ']) {
            expect(normalizePurpose(purpose)).toBe('글로벌GAP')
            expect(isFieldApplicable(ALL[2], { testItems: '농업용수', purpose })).toBe(true)
        }
    })
    it('기존 GAP(국내 GAP)은 대상이 아니다 — 소유자 결정', () => {
        expect(normalizePurpose('GAP')).toBe('GAP')
        expect(isFieldApplicable(ALL[2], { testItems: '농업용수', purpose: 'GAP' })).toBe(false)
    })
    it.each(['참고용', '무농약', '유기농', 'GAP', '기타', '', undefined])(
        '농업용수 + 목적 %s 는 대장균을 입력하지 않는다', (purpose) => {
            const log = { testItems: '농업용수', purpose }
            expect(isFieldApplicable(ALL[2], log)).toBe(false)
            expect(keys(applicableFields(ALL, log))).toEqual(['pH', 'ec', 'nitrate'])
        })
    it('농업용수는 어떤 목적이든 생활용수 전용 항목을 입력하지 않는다(기존 동작)', () => {
        expect(isFieldApplicable(ALL[4], { testItems: '농업용수', purpose: '글로벌GAP' })).toBe(false)
    })
    it('대장균 대상 목적 값은 글로벌GAP 뿐이다 — 바꾸면 이 테스트로 알게 한다', () => {
        expect(COLIFORM_PURPOSES).toEqual(['글로벌GAP'])
    })
})

describe('SAMPL-1-218 비대상 칸은 값 대신 「-」, 저장값은 건드리지 않는다', () => {
    const coliform = ALL[2]
    const stored = { totalColiform: '120', pH: '7.1', ec: '300' }

    it('비글로벌GAP 농업용수의 대장균은 저장값이 있어도 「-」로 보인다', () => {
        for (const purpose of ['참고용', 'GAP', '무농약', '', undefined]) {
            expect(resultText(coliform, { testItems: '농업용수', purpose }, stored)).toBe(NOT_APPLICABLE_TEXT)
        }
    })
    it('pH 접수는 pH 외 칸이 모두 「-」다 (저장값이 남아 있어도)', () => {
        const log = { testItems: 'pH', purpose: '글로벌GAP' }
        expect(resultText(ALL[0], log, stored)).toBe('7.1')
        for (const f of ALL.slice(1)) expect(resultText(f, log, stored)).toBe('-')
    })
    it('생활용수와 글로벌GAP 농업용수는 저장값을 그대로 보인다', () => {
        expect(resultText(coliform, { testItems: '생활용수', purpose: '참고용' }, stored)).toBe('120')
        expect(resultText(coliform, { testItems: '농업용수', purpose: '글로벌GAP' }, stored)).toBe('120')
    })
    it('목적을 글로벌GAP 으로 바꾸면 같은 저장값이 다시 보인다', () => {
        const base = { testItems: '농업용수' }
        expect(resultText(coliform, { ...base, purpose: '참고용' }, stored)).toBe('-')
        expect(resultText(coliform, { ...base, purpose: '글로벌GAP' }, stored)).toBe('120')
    })
    it('대상 칸의 빈 값은 빈 글자다 (「-」가 아니라)', () => {
        expect(resultText(ALL[0], { testItems: '생활용수' }, {})).toBe('')
        expect(resultText(ALL[0], { testItems: '생활용수' }, null)).toBe('')
    })
    it('저장 대상 목록(applicableFields)에 비대상 키가 없다 — 저장이 그 키를 쓰지 않으므로 기존 값이 남는다', () => {
        const keysSaved = keys(applicableFields(ALL, { testItems: '농업용수', purpose: '참고용' }))
        expect(keysSaved).not.toContain('totalColiform')
    })
})

describe('standardFor', () => {
    it('생활용수·농업용수는 각자의 기준을 쓴다', () => {
        expect(standardFor(ALL[0], '생활용수')).toBe('5.8~8.5')
        expect(standardFor(ALL[0], '농업용수')).toBe('6.0~8.5')
        expect(standardFor(ALL[0], undefined)).toBe('5.8~8.5')
    })
})
