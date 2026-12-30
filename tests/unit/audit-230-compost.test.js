import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// SAMPL-1-230 감사 20(부숙후기, 환경부고시 제2025-165호) + 퇴비 엑셀 가져오기 면적
let M
beforeAll(() => {
    const src = readFileSync(resolve(process.cwd(), 'src/compost/compost-script.js'), 'utf8')
        .replace(/document\.addEventListener\('DOMContentLoaded'[\s\S]*$/, '')
    M = new Function('window', `${src}\nreturn CompostSampleManager;`)({ BaseSampleManager: class {} }) // eslint-disable-line no-new-func
})
const m = () => Object.create(M.prototype)
const judge = (maturity, area) => m().autoJudgeCompost({ maturity }, '기타', { farmArea: String(area), farmAreaUnit: 'm2' })

describe('부숙도 기준', () => {
    it('1,500㎡ 이상에서 부숙후기·부숙완료는 적합, 부숙중기는 부적합', () => {
        expect(judge('부숙후기', 2000)).toBe('pass')
        expect(judge('부숙완료', 2000)).toBe('pass')
        expect(judge('완전부숙', 2000)).toBe('pass')
        expect(judge('부숙중기', 2000)).toBe('fail')
    })
    it('입력 화면 표시도 1,500㎡ 이상 부숙후기를 ✓로 본다', () => {
        const mark = (value, area) => {
            const x = m(); x._caAreaSqm = area
            const el = document.createElement('td')
            x.checkCompostFieldStatus({ key: 'maturity' }, value, el)
            return el.textContent
        }
        expect(mark('부숙후기', 2000)).toBe('✓')
        expect(mark('부숙중기', 2000)).toBe('✕')
        expect(mark('부숙중기', 1000)).toBe('✓')
    })
    it('1,500㎡ 미만 기준은 그대로 부숙중기 이상', () => {
        expect(judge('부숙중기', 1000)).toBe('pass')
        expect(judge('부숙초기', 1000)).toBe('fail')
    })
    it('입력 선택지에 부숙후기가 부숙중기와 부숙완료 사이에 있다', () => {
        for (const type of ['가축분퇴비', '가축분뇨발효액']) {
            const opts = m().getFieldsForSample(type, '소').find(f => f.key === 'maturity').options
            expect(opts.slice(opts.indexOf('부숙중기'), opts.indexOf('부숙완료') + 1)).toEqual(['부숙중기', '부숙후기', '부숙완료'])
        }
    })
})

describe('퇴비 엑셀 가져오기 면적', () => {
    let cfg
    beforeAll(() => {
        globalThis.SampleUtils = { generateUUID: () => 'u' }
        globalThis.ExcelImportManager = class { constructor(c) { cfg = c } init() {} }
        m().setupExcelImport()
    })
    const build = (vals) => cfg.buildRecord((k) => vals[k] ?? '', () => '', { date: 'd', now: 'n' }, 0)
    it('면적 칸을 읽는다 (쉼표·평)', () => {
        expect(build({ farmArea: '2,000' })).toMatchObject({ farmArea: '2000', farmAreaUnit: 'm2' })
        expect(build({ farmArea: '600평' })).toMatchObject({ farmArea: '600', farmAreaUnit: 'pyeong' })
        // 소수를 지킨다 — 453.8평(≈1,500.17㎡)을 453평으로 내리면 1,500㎡ 기준이 낮게 잡힌다
        expect(build({ farmArea: '453.8평' })).toMatchObject({ farmArea: '453.8', farmAreaUnit: 'pyeong' })
        expect(build({ farmArea: '1499.5' }).farmArea).toBe('1499.5')
        expect(cfg.autoMapRules['농장면적']).toBe('farmArea')
        expect(cfg.templateConfig.headers).toContain('농장면적')
    })
    it('면적이 없으면 0이 아니라 빈 값', () => {
        expect(build({}).farmArea).toBe('')
    })
})

describe('면적 소수 (리뷰 MAJOR)', () => {
    it('453.8평 부숙중기는 1,500㎡ 이상이라 부적합', () => {
        expect(m().autoJudgeCompost({ maturity: '부숙중기' }, '기타', { farmArea: '453.8', farmAreaUnit: 'pyeong' })).toBe('fail')
    })
    it('수정 화면 면적 칸이 소수점을 지운다면 1499.5가 14995가 된다 — 지키는지', () => {
        expect(m().formatNumberWithCommas('1499.5')).toBe('1,499.5')
        expect(m().formatNumberWithCommas('1500.')).toBe('1,500.')
        expect(m().formatNumberWithCommas('12,345')).toBe('12,345')
        expect(m().formatNumberWithCommas('')).toBe('')
    })
})

describe('목록에서 부숙도를 고치면 분석결과도 같은 값 (리뷰 MAJOR)', () => {
    it('저장된 분석결과의 부숙도를 함께 바꾼다', () => {
        localStorage.clear()
        const log = { id: 'L1', maturity: '부숙중기' }
        localStorage.setItem('compostTestResults_2027', JSON.stringify({ L1: { id: 'L1', maturity: '부숙중기', salinity: '1' } }))
        const x = m()
        Object.assign(x, {
            selectedYear: '2027', findLog: () => log, saveLogs: () => true, log: () => {},
            syncCompostTestResultsToFirestore: () => {}, filterAndRenderLogs: () => {},
            commitResultWithLog(key, results, k, prev, touch) {
                localStorage.setItem(key, JSON.stringify(results)); touch?.(); return this.saveLogs()
            }
        })
        x.updateMaturity('L1', '부숙후기')
        expect(log.maturity).toBe('부숙후기')
        expect(JSON.parse(localStorage.getItem('compostTestResults_2027')).L1).toMatchObject({ maturity: '부숙후기', salinity: '1' })
    })
})

describe('목록 수정 — 판정·업로드·함수율 (재리뷰)', () => {
    let synced
    const setup = (log, result) => {
        localStorage.clear()
        localStorage.setItem('compostTestResults_2027', JSON.stringify({ L1: result, L2: { id: 'L2', moisture: '10' } }))
        synced = []
        const x = m()
        Object.assign(x, {
            selectedYear: '2027', findLog: () => log, saveLogs: () => true, log: () => {}, showToast: () => {},
            syncCompostTestResultsToFirestore: (r) => synced.push(Object.keys(r)), filterAndRenderLogs: () => {},
            commitResultWithLog(key, results, k, prev, touch) {
                localStorage.setItem(key, JSON.stringify(results)); touch?.(); return this.saveLogs()
            }
        })
        return x
    }
    const stored = () => JSON.parse(localStorage.getItem('compostTestResults_2027')).L1
    const big = () => ({ id: 'L1', farmArea: '2000', farmAreaUnit: 'm2', animalType: '기타', maturity: '부숙완료', testResult: 'pass' })

    it('2,000㎡ 부숙완료·적합을 부숙중기로 바꾸면 판정을 비운다', () => {
        const log = big()
        setup(log, { id: 'L1', maturity: '부숙완료', judgment: 'pass' }).updateMaturity('L1', '부숙중기')
        expect(stored()).toMatchObject({ maturity: '부숙중기', judgment: '' })
        expect(log.testResult).toBe('')
    })
    it('판정과 맞는 변경(부숙완료→부숙후기)은 판정을 둔다', () => {
        const log = big()
        setup(log, { id: 'L1', maturity: '부숙완료', judgment: 'pass' }).updateMaturity('L1', '부숙후기')
        expect(stored()).toMatchObject({ maturity: '부숙후기', judgment: 'pass' })
        expect(log.testResult).toBe('pass')
    })
    it('바꾼 한 건만 올린다', () => {
        setup(big(), { id: 'L1', maturity: '부숙완료', judgment: 'pass' }).updateMaturity('L1', '부숙후기')
        expect(synced).toEqual([['L1']])
    })
    it('함수율도 결과에 쓰고 어긋난 판정을 비운다', () => {
        const log = { ...big(), moisture: '50' }
        setup(log, { id: 'L1', maturity: '부숙완료', moisture: '50', judgment: 'pass' }).updateMoisture('L1', '80')
        expect(stored()).toMatchObject({ moisture: '80', judgment: '' })
        expect(log).toMatchObject({ moisture: '80', testResult: '' })
        expect(synced).toEqual([['L1']])
    })
})

describe('평 환산은 반올림 전 값으로 판정 (재리뷰)', () => {
    it('453.6평(1,499.5㎡) 부숙중기는 1,500㎡ 미만 기준이라 적합', () => {
        expect(m().getAreaInSqm('453.6', 'pyeong')).toBeLessThan(1500)
        expect(m().autoJudgeCompost({ maturity: '부숙중기' }, '기타', { farmArea: '453.6', farmAreaUnit: 'pyeong' })).toBe('pass')
    })
    it('표시는 환산 뒤 소수 첫째 자리 내림 — 경계 아래가 1,500으로 보이지 않는다', () => {
        expect(m().formatAreaSqm(m().getAreaInSqm('453.5', 'pyeong'))).toBe('1,499.1')
        expect(m().formatAreaSqm(1499.96)).toBe('1,499.9')
        expect(m().formatAreaSqm(2000)).toBe('2,000')
    })
})
