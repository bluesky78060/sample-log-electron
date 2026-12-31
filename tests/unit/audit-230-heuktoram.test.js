import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// SAMPL-1-230 감사 15 — 흙토람 주소 분해, 퇴액비 결과 내보내기의 축종별 항목
const read = (p) => readFileSync(resolve(process.cwd(), p), 'utf8')
let parse
let Viewer
beforeAll(async () => {
    await import('../../src/shared/address-parser.js')
    const H = new Function(`${read('src/heuktoram/heuktoram-script.js')}\nreturn HeuktoramManager;`)() // eslint-disable-line no-new-func
    parse = (a) => H.prototype.parseLotAddress.call(Object.create(H.prototype), a)
    const src = read('src/compost-analysis/compost-analysis-script.js').replace(/document\.addEventListener\('DOMContentLoaded'[\s\S]*$/, '')
    Viewer = new Function(`${src}\nreturn CompostAnalysisViewer;`)() // eslint-disable-line no-new-func
})

describe('parseLotAddress', () => {
    it('시·도 약칭 「경북」을 알아본다', () => {
        expect(parse('경북 봉화군 봉화읍 문단리 699-2')).toMatchObject({
            sido: '경상북도', sigungu: '봉화군', eupmyeondong: '봉화읍', ri: '문단리', jibun1: '699', jibun2: '2' })
    })
    it('붙여 쓴 「산12-3」은 산·본번·부번으로 나뉜다', () => {
        expect(parse('경상북도 봉화군 봉화읍 문단리 산12-3')).toMatchObject({ isMountain: true, jibun1: '12', jibun2: '3' })
    })
    it('띄어 쓴 「산 12-3」도 그대로 된다', () => {
        expect(parse('경북 봉화군 봉화읍 문단리 산 12-3')).toMatchObject({ sido: '경상북도', ri: '문단리', isMountain: true, jibun1: '12', jibun2: '3' })
    })
    it('「번지」를 뗀다', () => {
        expect(parse('경상북도 봉화군 봉화읍 문단리 699-2번지')).toMatchObject({ jibun1: '699', jibun2: '2' })
        expect(parse('경상북도 봉화군 봉화읍 문단리 699번지')).toMatchObject({ jibun1: '699', jibun2: '' })
    })
})

describe('퇴액비 검정결과 내보내기', () => {
    it('축종을 소→돼지로 고치면 소의 염분 값은 나가지 않는다', () => {
        const v = Object.create(Viewer.prototype)
        v.selectedYear = '2027'
        v.preSelectedLogIds = null
        v.sampleLogs = [{ id: 'a', receptionNumber: '1', animalType: '돼지' }, { id: 'b', receptionNumber: '2', animalType: '소' }]
        v.testResults = { a: { salinity: '2.0', copper: '100', zinc: '200' }, b: { salinity: '1.5', copper: '9', zinc: '9' } }
        let aoa = null
        globalThis.XLSX = {
            utils: { book_new: () => ({}), aoa_to_sheet: (d) => { aoa = d; return {} }, encode_col: () => 'A', book_append_sheet: () => {} },
            writeFile: () => {}
        }
        v.exportToExcel()
        expect(aoa[1].slice(9, 12)).toEqual(['', '100', '200'])
        expect(aoa[2].slice(9, 12)).toEqual(['1.5', '', ''])
    })
})
