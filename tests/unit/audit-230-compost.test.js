import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// SAMPL-1-230 감사 20(부숙후기, 환경부고시 제2025-165호)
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
