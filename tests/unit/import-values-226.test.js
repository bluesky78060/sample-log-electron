// @ts-check
import { describe, it, expect, beforeAll } from 'vitest'

// SAMPL-1-226: 엑셀 가져오기에서 날짜·면적 값이 바뀌던 결함
/** @type {any} */ let parse
/** @type {any} */ let cropsFromImport
beforeAll(async () => {
    await import('../../src/shared/excel-import-manager.js')
    await import('../../src/soil/soil-log-record.js')
    parse = /** @type {any} */ (window).ExcelImportManager.parseExcelDate
    cropsFromImport = /** @type {any} */ (window).SoilLogRecord.cropsFromImport
})

describe('parseExcelDate — getVal은 셀을 문자열로 넘긴다', () => {
    it('시각이 붙은 시리얼 문자열', () => {
        expect(parse('46086.750601851854')).toBe('2026-03-05')
    })
    it('시각 없는 시리얼 문자열', () => {
        expect(parse('46086')).toBe('2026-03-05')
    })
    it('숫자 그대로도 같다 (대조군)', () => {
        expect(parse(46086.999988)).toBe('2026-03-05')
    })
    it('텍스트 날짜·범위 밖 숫자·빈 값은 기존대로', () => {
        expect(parse('2026.03.05')).toBe('2026-03-05')
        expect(parse('20260305')).toBe('20260305')
        expect(parse('3월 5일')).toBe('3월 5일')
        expect(parse('')).toBe('')
    })
})

describe('cropsFromImport — 텍스트 면적의 천 단위 쉼표', () => {
    it('"1,200"은 1200이다', () => {
        expect(cropsFromImport('고추', '1,200')[0].area).toBe('1200')
    })
    it('쉼표 없는 값은 그대로 (대조군)', () => {
        expect(cropsFromImport('고추', '1500')[0].area).toBe('1500')
    })
})

describe('parseImportArea', () => {
    it('쉼표·숫자·빈 값', () => {
        const f = /** @type {any} */ (window).SoilLogRecord.parseImportArea
        expect([f('1,200'), f(300), f(''), f(undefined)]).toEqual([1200, 300, 0, 0])
    })
})
