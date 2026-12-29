// @ts-check
// SAMPL-1-225 독립 리뷰 후속 — 그룹 수정의 날짜·신규 생성, 중금속 빈 접수일자, 옛 저장 키의 새해 재복사.
// 자기 시계를 직접 건다(TEST_NOW 와 무관).
const { test, expect } = require('@playwright/test')

test.use({ timezoneId: 'Asia/Seoul' })

const NOW = '2027-01-05T10:00:00+09:00'

/** @param {import('@playwright/test').Page} page @param {string} now @param {Record<string, any>} seed localStorage 키 → 값 */
async function openWith(page, path, mgr, now, seed) {
    await page.clock.install({ time: new Date(now) })
    await page.addInitScript((s) => {
        if (sessionStorage.getItem('__seeded')) return
        sessionStorage.setItem('__seeded', '1')
        for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v))
    }, seed)
    await page.goto(path)
    await page.waitForFunction(m => !!(/** @type {any} */ (window))[m]?.sampleLogs && !!(/** @type {HTMLInputElement | null} */ (document.getElementById('receptionNumber')))?.value, mgr)
}

const dates = (page, key) => page.evaluate(k => JSON.parse(localStorage.getItem(k) || '[]').map(r => `${r.receptionNumber}|${r.date}|${r.samplingLocation || ''}`), key)

const waterGroup = (d1, d2) => ['1', '2'].map((n, i) => ({
    id: `wg-${n}`, groupId: 'wg', receptionNumber: n, date: i ? d2 : d1, name: '합성', phoneNumber: '010-0000-0000',
    sampleName: '지하수', sampleCount: '1', samplingLocation: `장소${n}`, mainCrop: '', sampleNote: '',
    applicantType: '개인', receptionMethod: '방문', isComplete: false, testResult: '', mailDate: '',
}))

/** 2026 대장의 수질 그룹을 수정 모드로 연다 */
async function editWaterGroup(page, rows) {
    await openWith(page, '/water/', 'waterManager', NOW, { waterSampleLogs_2026: rows })
    await page.selectOption('#yearSelect', '2026')
    await page.evaluate(() => /** @type {any} */ (window).waterManager.editSample('wg-1'))
}

const trySave = async (page, messages, answer) => {
    page.on('dialog', async d => { messages.push(d.message()); await (answer ? d.accept() : d.dismiss()) })
    await page.evaluate(() => /** @type {any} */ (window).waterManager.submitForm())
}

test.describe('그룹 수정은 저장할 레코드마다 날짜 변경·신규 생성을 본다', () => {
    test('water: 건마다 날짜가 다른 그룹을 한 건의 날짜로 맞춰 저장하면 확인창이 뜨고, 취소하면 아무것도 바뀌지 않는다', async ({ page }) => {
        await editWaterGroup(page, waterGroup('2026-06-01', '2026-07-02'))
        await page.fill('#date', '2026-07-02')
        const messages = []
        await trySave(page, messages, false)
        expect(messages).toHaveLength(1)
        expect(await dates(page, 'waterSampleLogs_2026')).toEqual(['1|2026-06-01|장소1', '2|2026-07-02|장소2'])
    })

    test('water: 날짜를 그대로 두고 채취장소를 늘려도 새 레코드가 만들어지기 전에 확인창이 뜬다', async ({ page }) => {
        await editWaterGroup(page, waterGroup('2026-06-01', '2026-06-01'))
        await page.fill('#sampleCount', '3')
        await page.locator('#sampleCount').dispatchEvent('change')
        await page.evaluate(() => document.querySelectorAll('[name="samplingLocations[]"]').forEach(e => {
            const i = /** @type {HTMLInputElement} */ (e)
            if (!i.value) i.value = '새장소'
        }))
        const messages = []
        await trySave(page, messages, false)
        expect(messages).toHaveLength(1)
        expect(await dates(page, 'waterSampleLogs_2026')).toHaveLength(2)
    })

    test('water: 날짜도 건수도 그대로인 수정은 묻지 않는다(옛 해 접수의 이름 수정)', async ({ page }) => {
        await editWaterGroup(page, waterGroup('2026-06-01', '2026-06-01'))
        await page.fill('#name', '이름만수정')
        const messages = []
        await trySave(page, messages, false)
        expect(messages).toHaveLength(0)
        expect(await page.evaluate(() => JSON.parse(localStorage.getItem('waterSampleLogs_2026') || '[]').map(r => r.name))).toEqual(['이름만수정', '이름만수정'])
    })
})

test('heavy-metal: 접수일자를 비운 채 상단 저장 버튼 — 오늘(2027)로 채워 2026 대장에 들어가기 전에 확인창이 뜬다', async ({ page }) => {
    await openWith(page, '/heavy-metal/', 'heavyMetalManager', NOW, { heavyMetalSampleLogs_2026: [{ id: 'h1', receptionNumber: '1', date: '2026-06-01', name: '합성' }] })
    await page.selectOption('#yearSelect', '2026')
    await page.fill('#name', '합성접수자')
    await page.fill('#phoneNumber', '010-0000-0000')
    await page.fill('#samplingLocation', '봉화군 내성리')
    await page.fill('#cropName', '벼')
    await page.fill('#samplingDate', '2026-12-01')
    await page.locator('label.analysis-item').first().click()
    await page.locator('input[name="purpose"]').first().evaluate((el) => /** @type {HTMLElement} */ (el).click())
    await page.click('.reception-method-btn[data-method="우편"]')
    await page.fill('#date', '')

    const messages = []
    page.on('dialog', async d => { messages.push(d.message()); await d.dismiss() })
    await page.click('#navSubmitBtn')
    await expect.poll(() => messages.length).toBe(1)
    expect(messages[0]).toContain('2027-01-05')
    expect(await dates(page, 'heavyMetalSampleLogs_2026')).toHaveLength(1)
})

test.describe('연도 없는 옛 저장 키는 새해 첫날 올해 대장으로 복사되지 않는다', () => {
    const legacyRow = (n) => ({ id: `old-${n}`, receptionNumber: String(n), date: '2019-05-0' + n, name: `옛${n}` })
    const types = [
        { type: 'soil', key: 'soilSampleLogs', mgr: 'soilManager' },
        { type: 'compost', key: 'compostSampleLogs', mgr: 'compostManager' },
        { type: 'pesticide', key: 'pesticideSampleLogs', mgr: 'pesticideManager' },
    ]
    for (const t of types) {
        test(`${t.type}: 옛 키 + 작년 대장이 있는 채 1월 2일에 열어도 2027 대장은 비어 있고 옛 키·2026 대장은 그대로다`, async ({ page }) => {
            await openWith(page, `/${t.type}/`, t.mgr, '2027-01-02T10:00:00+09:00', {
                [t.key]: [legacyRow(1), legacyRow(2)],
                [`${t.key}_2026`]: [{ id: 'n1', receptionNumber: '1', date: '2026-12-30', name: '작년' }],
            })
            expect(await page.evaluate(k => localStorage.getItem(`${k}_2027`), t.key)).toBeNull()
            expect(await page.evaluate(k => JSON.parse(localStorage.getItem(k) || '[]').length, t.key)).toBe(2)
            expect(await page.evaluate(k => JSON.parse(localStorage.getItem(`${k}_2026`) || '[]').length, t.key)).toBe(1)
            expect(await page.evaluate(m => /** @type {any} */ (window)[m].sampleLogs.length, t.mgr)).toBe(0)
        })
    }

    test('soil: 연도별 저장소가 하나도 없는 옛 사용자는 그대로 옛 자료가 열린 대장에 들어온다(자료를 잃지 않는다)', async ({ page }) => {
        await openWith(page, '/soil/', 'soilManager', '2027-01-02T10:00:00+09:00', { soilSampleLogs: [legacyRow(1)] })
        expect(await page.evaluate(() => JSON.parse(localStorage.getItem('soilSampleLogs_2027') || '[]').length)).toBe(1)
        expect(await page.evaluate(() => JSON.parse(localStorage.getItem('soilSampleLogs') || '[]').length)).toBe(1)
    })
})
