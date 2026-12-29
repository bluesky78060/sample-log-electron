// @ts-check
const { test, expect } = require('@playwright/test')

/**
 * SAMPL-1-218: 수질 pH 단독 접수 + 총대장균군(대장균) 입력 대상 제한.
 *   - 검사항목에 pH 추가 (pH 접수의 분석결과는 pH 한 칸만, 기준은 농업용수 6.0~8.5)
 *   - 총대장균군: 생활용수 + (농업용수 중 목적이 글로벌GAP) 만 입력. 기존 'GAP' 은 대상 아님
 *   - 이미 저장된 값은 지우지 않고 계속 보인다
 * 합성 데이터만 쓴다 (localStorage 시드, 클라우드 설정 없음).
 */

const YEAR = new Date().getFullYear()
const NOW = new Date().toISOString()

/** @param {string} id @param {string} no @param {string} testItems @param {string} purpose */
function log(id, no, testItems, purpose) {
    return {
        id, receptionNumber: no, date: `${YEAR}-03-01`, name: `합성${no}`, phoneNumber: '010-0000-0000',
        sampleType: '물', sampleName: '지하수', testItems, purpose, samplingLocation: `합성지 ${no}`,
        mainCrop: '벼', receptionMethod: '방문', sampleCount: '1', isComplete: false,
        createdAt: NOW, updatedAt: NOW,
    }
}

const LOGS = [
    log('L-living', '1', '생활용수', '참고용'),
    log('L-agri', '2', '농업용수', '참고용'),
    log('L-agri-gap', '3', '농업용수', 'GAP'),
    log('L-agri-global', '4', '농업용수', '글로벌GAP'),
    log('L-ph', '5', 'pH', '참고용'),
]

/** @param {import('@playwright/test').Page} page @param {any[]} logs @param {Record<string, any>} [results] */
async function seed(page, logs, results = {}) {
    await page.goto('/water/')
    await page.evaluate(([y, l, r]) => {
        localStorage.clear()
        localStorage.setItem(`waterSampleLogs_${y}`, JSON.stringify(l))
        localStorage.setItem(`waterTestResults_${y}`, JSON.stringify(r))
    }, /** @type {const} */ ([YEAR, logs, results]))
    await page.reload()
    await page.waitForLoadState('networkidle')
}

/** 모달을 열고 보이는 항목 키(af_ 접두 제거)를 돌려준다 */
async function openModal(page, id) {
    await page.click('.nav-btn[data-view="list"]')
    await page.waitForSelector('#listView', { state: 'visible' })
    await page.locator(`.btn-analysis-open[data-id="${id}"]`).click()
    await expect(page.locator('#analysisResultModal')).toBeVisible()
    return page.$$eval('#analysisFieldsBody .analysis-result-input', els => els.map(e => e.id.replace(/^af_/, '')))
}

test.describe('SAMPL-1-218 접수 폼', () => {
    test('검사항목에 pH 가, 목적에 글로벌GAP 이 있고 「기타」는 선택지에서 빠졌다', async ({ page }) => {
        await page.goto('/water/')
        await page.waitForLoadState('networkidle')
        await expect(page.locator('input[name="testItems"]')).toHaveCount(3)
        await expect(page.locator('input[name="testItems"][value="pH"]')).toHaveCount(1)
        await expect(page.locator('input[name="testItems"][value="생활용수"]')).toBeChecked()
        const purposes = await page.$$eval('input[name="purpose"]', els => els.map(e => /** @type {HTMLInputElement} */ (e).value))
        expect(purposes).toEqual(['참고용', '무농약', '유기농', 'GAP', '글로벌GAP'])   // 「기타」→「글로벌GAP」 교체
        // 라벨 클릭으로 선택된다
        await page.locator('label.test-item-option').filter({ hasText: 'pH' }).click()
        await expect(page.locator('input[name="testItems"][value="pH"]')).toBeChecked()
    })

    test('pH + 글로벌GAP 접수를 등록하면 그 값이 그대로 저장된다', async ({ page }) => {
        const errors = []
        page.on('pageerror', e => errors.push(e.message))
        await seed(page, [])
        await page.fill('#name', '합성접수')
        await page.fill('#phoneNumber', '010-1111-2222')
        await page.locator('.reception-method-btn[data-method="방문"]').click()
        await page.selectOption('#sampleName', '지하수')
        await page.locator('#samplingLocationsList .sampling-location-input').first().fill('합성 채취장소')
        await page.locator('label.test-item-option').filter({ hasText: 'pH' }).click()
        await page.locator('label.purpose-option').filter({ hasText: '글로벌GAP' }).click()
        await page.click('#navSubmitBtn')
        await page.waitForTimeout(500)
        const saved = await page.evaluate(y => JSON.parse(localStorage.getItem(`waterSampleLogs_${y}`) || '[]'), YEAR)
        expect(saved).toHaveLength(1)
        expect(saved[0].testItems).toBe('pH')
        expect(saved[0].purpose).toBe('글로벌GAP')
        expect(errors).toEqual([])
    })

    test('수정 화면은 pH·글로벌GAP 라디오를 복원한다', async ({ page }) => {
        await seed(page, [log('L-x', '1', 'pH', '글로벌GAP')])
        await page.click('.nav-btn[data-view="list"]')
        await page.locator('#logTableBody .btn-edit').first().click()
        await expect(page.locator('input[name="testItems"][value="pH"]')).toBeChecked()
        await expect(page.locator('input[name="purpose"][value="글로벌GAP"]')).toBeChecked()
    })
})

test.describe('SAMPL-1-218 저장된 목적 「기타」는 바뀌지 않는다', () => {
    const LEGACY = log('L-etc', '7', '농업용수', '기타')

    test('목록·통계에 계속 「기타」로 보인다', async ({ page }) => {
        await seed(page, [LEGACY, log('L-g', '8', '농업용수', '글로벌GAP')])
        await page.click('.nav-btn[data-view="list"]')
        await expect(page.locator('#logTableBody tr', { hasText: '합성7' })).toContainText('기타')
        await page.click('#btnStatistics')
        await expect(page.locator('#statsByPurpose')).toContainText('기타')
        await expect(page.locator('#statsByPurpose')).toContainText('글로벌GAP')
    })

    test('수정 폼을 열어 다른 칸만 고쳐 저장해도 목적은 「기타」다 (참고용·빈 값으로 바뀌지 않는다)', async ({ page }) => {
        await seed(page, [LEGACY])
        await page.click('.nav-btn[data-view="list"]')
        await page.locator('#logTableBody .btn-edit').first().click()
        // 옛 값이 임시 선택지로 살아 있고 선택돼 있다
        await expect(page.locator('input[name="purpose"][value="기타"]')).toBeChecked()
        await expect(page.locator('input[name="purpose"]:checked')).toHaveCount(1)
        await page.fill('#name', '이름만수정')
        await page.click('#navSubmitBtn')
        await page.waitForTimeout(500)
        const saved = await page.evaluate(y => JSON.parse(localStorage.getItem(`waterSampleLogs_${y}`) || '[]'), YEAR)
        expect(saved).toHaveLength(1)
        expect(saved[0].name).toBe('이름만수정')
        expect(saved[0].purpose).toBe('기타')
        // 저장 후 새 접수 폼에는 임시 선택지가 남지 않는다
        await expect(page.locator('input[name="purpose"][value="기타"]')).toHaveCount(0)
        await expect(page.locator('input[name="purpose"]')).toHaveCount(5)
    })

    test('사용자가 직접 글로벌GAP 을 고르면 그때만 바뀐다', async ({ page }) => {
        await seed(page, [LEGACY])
        await page.click('.nav-btn[data-view="list"]')
        await page.locator('#logTableBody .btn-edit').first().click()
        await page.locator('label.purpose-option').filter({ hasText: '글로벌GAP' }).click()
        await page.click('#navSubmitBtn')
        await page.waitForTimeout(500)
        const saved = await page.evaluate(y => JSON.parse(localStorage.getItem(`waterSampleLogs_${y}`) || '[]'), YEAR)
        expect(saved[0].purpose).toBe('글로벌GAP')
    })

    test('다른 접수를 이어서 수정해도 앞 접수의 임시 「기타」 선택지가 따라오지 않는다', async ({ page }) => {
        await seed(page, [LEGACY, log('L-r', '9', '농업용수', '무농약')])
        await page.click('.nav-btn[data-view="list"]')
        await page.locator('#logTableBody tr', { hasText: '합성7' }).locator('.btn-edit').click()
        await expect(page.locator('input[name="purpose"][value="기타"]')).toHaveCount(1)
        await page.click('.nav-btn[data-view="list"]')
        await page.locator('#logTableBody tr', { hasText: '합성9' }).locator('.btn-edit').click()
        await expect(page.locator('input[name="purpose"][value="기타"]')).toHaveCount(0)
        await expect(page.locator('input[name="purpose"][value="무농약"]')).toBeChecked()
    })

    test('엑셀 내보내기에도 목적 「기타」가 그대로 나온다', async ({ page }) => {
        await seed(page, [LEGACY])
        await page.click('.nav-btn[data-view="list"]')
        const [download] = await Promise.all([page.waitForEvent('download'), page.click('#exportBtn')])
        const XLSX = require('xlsx-js-style')
        const wb = XLSX.readFile(await download.path())
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]])
        expect(rows).toHaveLength(1)
        expect(rows[0]['목적']).toBe('기타')
    })
})

test.describe('SAMPL-1-218 분석결과 모달(접수 화면)', () => {
    test('입력 항목: 생활용수=전 항목, 농업용수=대장균 제외(글로벌GAP 만 포함), pH=pH 한 칸', async ({ page }) => {
        await seed(page, LOGS)
        const living = await openModal(page, 'L-living')
        expect(living).toHaveLength(21)
        expect(living).toContain('totalColiform')
        await page.click('#cancelAnalysisBtn')

        const agri = await openModal(page, 'L-agri')
        expect(agri).toHaveLength(16)
        expect(agri).not.toContain('totalColiform')
        expect(agri).not.toContain('benzene')
        await page.click('#cancelAnalysisBtn')

        // 기존 GAP(국내 GAP) 은 대상이 아니다
        expect(await openModal(page, 'L-agri-gap')).not.toContain('totalColiform')
        await page.click('#cancelAnalysisBtn')

        const global = await openModal(page, 'L-agri-global')
        expect(global).toHaveLength(17)
        expect(global).toContain('totalColiform')
        await expect(page.locator('#af_totalColiform')).toBeEditable()
        await page.click('#cancelAnalysisBtn')

        const ph = await openModal(page, 'L-ph')
        expect(ph).toEqual(['pH'])
        // 기준: 농업용수 기준 (소유자 결정)
        await expect(page.locator('#analysisFieldsBody .af-col-standard')).toHaveText('6.0~8.5')
    })

    test('pH 접수는 pH 만 저장하고 기준을 벗어나면 경고 표시가 뜬다', async ({ page }) => {
        await seed(page, LOGS)
        await openModal(page, 'L-ph')
        await page.fill('#af_pH', '5.5')
        await expect(page.locator('#af_pH')).toHaveClass(/out-of-range/)
        await page.fill('#af_pH', '7.2')
        await expect(page.locator('#af_pH')).not.toHaveClass(/out-of-range/)
        await page.fill('#analysisTestDate', `${YEAR}-03-05`)
        await page.click('#saveAnalysisBtn')
        const res = await page.evaluate(y => JSON.parse(localStorage.getItem(`waterTestResults_${y}`) || '{}'), YEAR)
        expect(res['L-ph_0']).toEqual({ testDate: `${YEAR}-03-05`, pH: '7.2', judgment: '' })
    })

    test('농업용수(비대상)의 기존 대장균 값은 화면에 내지 않고, 저장해도 지워지거나 바뀌지 않는다', async ({ page }) => {
        const before = { testDate: `${YEAR}-02-01`, pH: '7.0', totalColiform: '120', judgment: 'pass' }
        await seed(page, LOGS, { 'L-agri_0': before })
        const keys = await openModal(page, 'L-agri')
        expect(keys).not.toContain('totalColiform')          // 입력 칸도, 값도 없다
        await expect(page.locator('#analysisResultModal')).not.toContainText('120')
        // 다른 항목을 고치고 저장
        await page.fill('#af_pH', '6.8')
        await page.click('#saveAnalysisBtn')
        const res = await page.evaluate(y => JSON.parse(localStorage.getItem(`waterTestResults_${y}`) || '{}'), YEAR)
        expect(res['L-agri_0'].totalColiform).toBe('120')   // 지우거나 바꾸지 않는다
        expect(res['L-agri_0'].pH).toBe('6.8')
    })

    test('목적을 글로벌GAP 으로 바꾸면 보존돼 있던 대장균 값이 다시 보인다', async ({ page }) => {
        await seed(page, LOGS, { 'L-agri_0': { totalColiform: '120' } })
        expect(await openModal(page, 'L-agri')).not.toContain('totalColiform')
        await page.click('#cancelAnalysisBtn')
        // 수정 화면에서 목적을 직접 글로벌GAP 으로
        await page.locator('#logTableBody tr', { hasText: '합성2' }).locator('.btn-edit').click()
        await page.locator('label.purpose-option').filter({ hasText: '글로벌GAP' }).click()
        await page.click('#navSubmitBtn')
        await page.waitForTimeout(500)
        const keys = await openModal(page, 'L-agri')
        expect(keys).toContain('totalColiform')
        await expect(page.locator('#af_totalColiform')).toHaveValue('120')
        await expect(page.locator('#af_totalColiform')).toBeEditable()
    })

    test('대장균을 입력하지 않아도 미완료·판정 대상이 되지 않는다 (농업용수 비대상)', async ({ page }) => {
        await seed(page, LOGS)
        await openModal(page, 'L-agri')
        await page.fill('#af_pH', '7.0')
        await page.locator('label:has(input[name="analysisJudgment"][value="pass"])').click()
        await page.click('#saveAnalysisBtn')
        const state = await page.evaluate(y => ({
            logs: JSON.parse(localStorage.getItem(`waterSampleLogs_${y}`) || '[]'),
            res: JSON.parse(localStorage.getItem(`waterTestResults_${y}`) || '{}'),
        }), YEAR)
        const row = state.logs.find(l => l.id === 'L-agri')
        expect(row.testResult).toBe('pass')                     // 판정이 그대로 저장된다
        expect(state.res['L-agri_0'].judgment).toBe('pass')
        expect('totalColiform' in state.res['L-agri_0']).toBe(false)   // 입력하지 않은 칸을 만들지 않는다
        expect(row.isComplete).toBe(false)                      // 완료는 수동 토글 — 대장균 유무로 바뀌지 않는다
    })

    test('글로벌GAP 농업용수와 생활용수는 대장균을 저장한다', async ({ page }) => {
        await seed(page, LOGS)
        await openModal(page, 'L-agri-global')
        await page.fill('#af_totalColiform', '30')
        await page.click('#saveAnalysisBtn')
        await openModal(page, 'L-living')
        await page.fill('#af_totalColiform', '40')
        await page.click('#saveAnalysisBtn')
        const res = await page.evaluate(y => JSON.parse(localStorage.getItem(`waterTestResults_${y}`) || '{}'), YEAR)
        expect(res['L-agri-global_0'].totalColiform).toBe('30')
        expect(res['L-living_0'].totalColiform).toBe('40')
    })
})

test.describe('SAMPL-1-218 통계', () => {
    test('목적별에 글로벌GAP(0건 포함), 검사항목별에 pH 가 나온다', async ({ page }) => {
        await seed(page, LOGS)
        await page.click('.nav-btn[data-view="list"]')
        await page.click('#btnStatistics')
        await expect(page.locator('#statsByPurpose')).toContainText('글로벌GAP')
        await expect(page.locator('#statsByTestItems')).toContainText('pH')
        await expect(page.locator('#statsByTestItems .stat-bar-fill.test-ph')).toHaveCount(1)
    })
})

test.describe('SAMPL-1-218 분석결과 입력 페이지', () => {
    async function openAnalysis(page, results = {}) {
        await seed(page, LOGS, results)
        await page.goto('/water-analysis/')
        await page.waitForLoadState('networkidle')
        await expect(page.locator('#tableBody tr')).toHaveCount(LOGS.length)
    }
    /** 접수번호 행의 해당 항목 셀 */
    const cell = (page, no, field) =>
        page.locator(`#tableBody tr:has(td.col-num:text-is("${no}")) td[data-field="${field}"]`)

    test('대장균 칸: 생활용수·글로벌GAP 만 편집 가능, 나머지 농업용수는 비대상', async ({ page }) => {
        await openAnalysis(page)
        await expect(cell(page, '1', 'totalColiform')).toHaveAttribute('contenteditable', 'true')
        await expect(cell(page, '2', 'totalColiform')).toHaveAttribute('contenteditable', 'false')
        await expect(cell(page, '2', 'totalColiform')).toHaveClass(/irrelevant-field/)
        await expect(cell(page, '3', 'totalColiform')).toHaveAttribute('contenteditable', 'false')   // 기존 GAP
        await expect(cell(page, '4', 'totalColiform')).toHaveAttribute('contenteditable', 'true')    // 글로벌GAP
        // 대장균 외 항목은 농업용수에서도 그대로 편집된다
        await expect(cell(page, '2', 'nitrate')).toHaveAttribute('contenteditable', 'true')
    })

    test('비대상 칸은 저장된 값이 있어도 「-」만 보이고 입력할 수 없다 (값은 남는다)', async ({ page }) => {
        await openAnalysis(page, {
            'L-agri_0': { totalColiform: '120' }, 'L-agri-gap_0': { totalColiform: '77' },
            'L-ph_0': { ec: '300' }, 'L-living_0': { totalColiform: '9' }, 'L-agri-global_0': { totalColiform: '33' },
        })
        for (const no of ['2', '3']) {                              // 농업용수(참고용), 기존 GAP
            await expect(cell(page, no, 'totalColiform')).toHaveText('-')
            await expect(cell(page, no, 'totalColiform')).toHaveAttribute('contenteditable', 'false')
        }
        await expect(cell(page, '5', 'ec')).toHaveText('-')        // pH 접수의 다른 항목
        await expect(cell(page, '1', 'totalColiform')).toHaveText('9')    // 생활용수는 그대로
        await expect(cell(page, '4', 'totalColiform')).toHaveText('33')   // 글로벌GAP 농업용수는 그대로
        // 일괄 적용(검사일자·판정)과 셀 편집 뒤에도 저장값은 그대로
        await page.click('#selectAllBtn')
        await page.selectOption('#bulkResult', 'pass')
        await page.click('#applyBulkBtn')
        await cell(page, '2', 'nitrate').click()
        await cell(page, '2', 'nitrate').fill('3')
        await cell(page, '2', 'nitrate').blur()
        const stored = await page.evaluate(y => JSON.parse(localStorage.getItem(`waterTestResults_${y}`) || '{}'), YEAR)
        expect(stored['L-agri_0'].totalColiform).toBe('120')
        expect(stored['L-agri-gap_0'].totalColiform).toBe('77')
        expect(stored['L-ph_0'].ec).toBe('300')
        expect(stored['L-agri_0'].nitrate).toBe('3')
        expect(stored['L-agri_0'].judgment).toBe('pass')
    })

    test('비대상 칸에 붙여넣어도 값이 들어가지 않는다', async ({ page }) => {
        await openAnalysis(page, { 'L-agri_0': { totalColiform: '120' } })
        // 농업용수(2행) pH 칸에서 4칸 오른쪽 붙여넣기 → pH, EC, 총대장균군(비대상), 질산성질소
        const target = cell(page, '2', 'pH')
        await target.click()
        await page.evaluate(() => {
            const el = /** @type {HTMLElement} */ (document.activeElement)
            const dt = new DataTransfer()
            dt.setData('text/plain', '7.0\t100\t999\t5')
            el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
        })
        const stored = await page.evaluate(y => JSON.parse(localStorage.getItem(`waterTestResults_${y}`) || '{}'), YEAR)
        expect(stored['L-agri_0'].pH).toBe('7.0')
        expect(stored['L-agri_0'].nitrate).toBe('5')
        expect(stored['L-agri_0'].totalColiform).toBe('120')   // 999 로 덮이지 않는다
    })

    test('pH 접수 행은 pH 칸만 편집 가능하고 기준 경고는 농업용수 기준이다', async ({ page }) => {
        await openAnalysis(page)
        await expect(cell(page, '5', 'pH')).toHaveAttribute('contenteditable', 'true')
        for (const f of ['ec', 'totalColiform', 'nitrate', 'lead', 'benzene']) {
            await expect(cell(page, '5', f)).toHaveAttribute('contenteditable', 'false')
        }
        const c = cell(page, '5', 'pH')
        await c.click()
        await c.fill('5.9')           // 생활용수 기준(5.8~)이면 정상, 농업용수 기준(6.0~)이면 범위 밖
        await c.blur()
        await expect(c).toHaveClass(/out-of-range/)
        await c.click()
        await c.fill('7')
        await c.blur()
        await expect(c).not.toHaveClass(/out-of-range/)
    })

    test('검사항목 필터 pH: pH·검사일자·판정 열만 남는다', async ({ page }) => {
        await openAnalysis(page)
        await page.selectOption('#testItemFilter', 'pH')
        await expect(cell(page, '5', 'pH')).toBeVisible()
        await expect(cell(page, '5', 'testDate')).toBeVisible()
        await expect(cell(page, '5', 'judgment')).toBeVisible()
        await expect(cell(page, '5', 'ec')).toBeHidden()
        await expect(cell(page, '1', 'totalColiform')).toBeHidden()
        await expect(page.locator('th[data-field="nitrate"]')).toBeHidden()
        await page.selectOption('#testItemFilter', 'all')
        await expect(cell(page, '1', 'totalColiform')).toBeVisible()
    })

    test('열 필터를 건 채 일괄 적용(다시 그리기)해도 숨긴 열이 되살아나지 않는다', async ({ page }) => {
        await openAnalysis(page)
        await page.selectOption('#testItemFilter', 'pH')
        await expect(cell(page, '5', 'ec')).toBeHidden()
        // 행 선택 → 판정 일괄 적용 → render() 가 본문을 새로 그린다
        await page.click('#selectAllBtn')
        await page.selectOption('#bulkResult', 'pass')
        await page.click('#applyBulkBtn')
        await expect(cell(page, '5', 'judgment')).toHaveText('적합')   // 다시 그려졌다
        for (const f of ['ec', 'totalColiform', 'nitrate', 'benzene']) {
            await expect(cell(page, '5', f)).toBeHidden()
            await expect(cell(page, '1', f)).toBeHidden()
        }
        await expect(cell(page, '5', 'pH')).toBeVisible()
        await expect(page.locator('th[data-field="ec"]')).toBeHidden()
        // 필터를 풀면 다시 보인다
        await page.selectOption('#testItemFilter', 'all')
        await expect(cell(page, '5', 'ec')).toBeVisible()
    })

    test('농업용수 필터(생활용수 전용 열 숨김)도 다시 그린 뒤 유지된다', async ({ page }) => {
        await openAnalysis(page)
        await page.selectOption('#testItemFilter', '농업용수')
        await expect(cell(page, '2', 'benzene')).toBeHidden()
        await page.click('#selectAllBtn')
        await page.selectOption('#bulkResult', 'fail')
        await page.click('#applyBulkBtn')
        await expect(cell(page, '2', 'judgment')).toHaveText('부적합')
        await expect(cell(page, '2', 'benzene')).toBeHidden()
        await expect(cell(page, '1', 'xylene')).toBeHidden()
        await expect(cell(page, '2', 'nitrate')).toBeVisible()
    })

    test('엑셀 내보내기에 pH 시트가 pH 한 열로 들어간다', async ({ page }) => {
        await openAnalysis(page, { 'L-ph_0': { pH: '7.1' }, 'L-agri_0': { totalColiform: '120' }, 'L-agri-global_0': { totalColiform: '33' } })
        const [download] = await Promise.all([
            page.waitForEvent('download'),
            page.click('#exportBtn'),
        ])
        const path = await download.path()
        const XLSX = require('xlsx-js-style')
        const wb = XLSX.readFile(path)
        expect(wb.SheetNames).toEqual(['생활용수', '농업용수', 'pH'])
        const ph = XLSX.utils.sheet_to_json(wb.Sheets['pH'], { header: 1 })
        expect(ph[0].filter(Boolean)).toEqual(['접수번호', '성명', '채취장소', '시료명', '접수일자', '검사일자', 'pH', '판정'])
        expect(ph[1]).toContain('6.0~8.5')
        expect(ph[2]).toContain('7.1')
        // 비대상 농업용수의 대장균은 값 대신 「-」, 글로벌GAP 농업용수는 값이 나온다
        const agri = XLSX.utils.sheet_to_json(wb.Sheets['농업용수'], { header: 1 })
        const head = agri[0].map(h => String(h).split('\n')[0])
        const cf = head.indexOf('총대장균군')
        const rowOf = no => agri.find(r => r[0] === no)
        expect(rowOf('2')[cf]).toBe('-')
        expect(rowOf('3')[cf]).toBe('-')
        expect(rowOf('4')[cf]).toBe('33')
        expect(agri.flat()).not.toContain('120')
        // 내보내기가 저장값을 건드리지 않는다
        const stored = await page.evaluate(y => JSON.parse(localStorage.getItem(`waterTestResults_${y}`) || '{}'), YEAR)
        expect(stored['L-agri_0'].totalColiform).toBe('120')
    })
})
