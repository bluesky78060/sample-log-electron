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

test.describe('연도 없는 옛 저장 키 — 옮겼는지는 표식으로 기억한다: 수정·삭제 뒤에도 새해에 다시 복사하지 않고, 아직 안 옮긴 자료는 잃지 않는다', () => {
    const legacyRow = (n) => ({ id: `old-${n}`, receptionNumber: String(n), date: '2019-05-0' + n, name: `옛${n}` })
    const LEGACY = [legacyRow(1), legacyRow(2)]
    const OTHER = [{ id: 'n1', receptionNumber: '9', date: '2025-12-30', name: '무관' }]
    const JAN2 = '2027-01-02T10:00:00+09:00'
    const types = [
        { type: 'soil', key: 'soilSampleLogs', mgr: 'soilManager' },
        { type: 'compost', key: 'compostSampleLogs', mgr: 'compostManager' },
        { type: 'pesticide', key: 'pesticideSampleLogs', mgr: 'pesticideManager' },
        { type: 'heavy-metal', key: 'heavyMetalSampleLogs', mgr: 'heavyMetalManager' },
    ]
    const count = (page, k) => page.evaluate(x => { const v = localStorage.getItem(x); return v === null ? null : JSON.parse(v).length }, k)
    const marked = (page, k) => page.evaluate(x => !!localStorage.getItem(`${x}_migrated`), k)
    const shown = (page, mgr) => page.evaluate(m => /** @type {any} */ (window)[m].sampleLogs.length, mgr)
    for (const t of types) {
        test(`${t.type}: 작년 대장으로 옮겨진 옛 자료(접수 하나는 지움)는 1월 2일에 올해 대장으로 다시 복사되지 않는다`, async ({ page }) => {
            await openWith(page, `/${t.type}/`, t.mgr, JAN2, { [t.key]: LEGACY, [`${t.key}_2026`]: [LEGACY[1]] })
            expect(await count(page, `${t.key}_2027`)).toBeNull()
            expect(await count(page, t.key)).toBe(2)
            expect(await count(page, `${t.key}_2026`)).toBe(1)
            expect(await shown(page, t.mgr)).toBe(0)
            expect(await marked(page, t.key)).toBe(true)
        })

        test(`${t.type}: 재현 A — 옮긴 접수의 이름을 고쳐 새 ID 가 붙었어도 수정 전 원본이 올해 대장에 다시 들어오지 않는다`, async ({ page }) => {
            await openWith(page, `/${t.type}/`, t.mgr, JAN2, {
                [t.key]: [{ receptionNumber: '1', date: '2019-05-01', name: '옛1' }],
                [`${t.key}_2026`]: [{ id: 'new-uuid', receptionNumber: '1', date: '2019-05-01', name: '고친이름' }],
            })
            expect(await count(page, `${t.key}_2027`)).toBeNull()
            expect(await shown(page, t.mgr)).toBe(0)
            expect(await marked(page, t.key)).toBe(true)
        })

        test(`${t.type}: 재현 B — 옮긴 대장을 모두 비우고 다른 해에 무관한 접수만 남았어도 지운 접수가 되살아나지 않는다`, async ({ page }) => {
            await openWith(page, `/${t.type}/`, t.mgr, JAN2, { [t.key]: LEGACY, [`${t.key}_2026`]: [], [`${t.key}_2025`]: OTHER })
            expect(await count(page, `${t.key}_2027`)).toBeNull()
            expect(await count(page, `${t.key}_2025`)).toBe(1)
            expect(await shown(page, t.mgr)).toBe(0)
        })

        test(`${t.type}: 표식이 있으면 대장이 전부 비어 있어도 옮기지 않는다(옮긴 뒤 전부 지운 다음 해)`, async ({ page }) => {
            await openWith(page, `/${t.type}/`, t.mgr, JAN2, { [t.key]: LEGACY, [`${t.key}_2026`]: [], [`${t.key}_migrated`]: 1 })
            expect(await count(page, `${t.key}_2027`)).toBeNull()
            expect(await shown(page, t.mgr)).toBe(0)
        })

        test(`${t.type}: 빈 대장만 있으면 옛 자료는 올해 대장으로 옮겨지고, 다시 열어도 한 번만 옮겨져 있다`, async ({ page }) => {
            await openWith(page, `/${t.type}/`, t.mgr, JAN2, { [t.key]: LEGACY, [`${t.key}_2026`]: [], [`${t.key}_2025`]: [] })
            expect(await count(page, `${t.key}_2027`)).toBe(2)
            expect(await count(page, t.key)).toBe(2)
            expect(await marked(page, t.key)).toBe(true)
            await page.reload()
            await page.waitForFunction(m => (/** @type {any} */ (window))[m]?.sampleLogs?.length === 2, t.mgr)
            expect(await count(page, `${t.key}_2027`)).toBe(2)
        })
    }

    test('soil: 연도별 저장소가 하나도 없는 옛 사용자는 열린 대장으로 옛 자료가 옮겨진다', async ({ page }) => {
        await openWith(page, '/soil/', 'soilManager', JAN2, { soilSampleLogs: [legacyRow(1)] })
        expect(await count(page, 'soilSampleLogs_2027')).toBe(1)
        expect(await count(page, 'soilSampleLogs')).toBe(1)
        expect(await marked(page, 'soilSampleLogs')).toBe(true)
    })
})

test('soil: 하위필지 없이 작물 둘인 단독 접수의 이름만 고치면(날짜·작물 그대로) 연도 확인창이 뜨지 않는다', async ({ page }) => {
    const rec = {
        id: 'sg', receptionNumber: '1', date: '2026-03-01', name: '합성', phoneNumber: '010-0000-0000',
        address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접',
        subCategory: '밭', purpose: '일반재배', note: '', groupId: 'G-sg', sampleBundleId: '', parcelIndex: 1, totalParcels: 1,
        isComplete: false, mailDate: '', createdAt: '2026-03-01T00:00:00.000Z', updatedAt: '2026-03-01T00:00:00.000Z',
        parcels: [{ id: 'z-sg', lotAddress: '내성리 100', isMountain: false, subLots: [],
            crops: [{ name: '고추', area: '100', unit: 'm2' }, { name: '배추', area: '50', unit: 'm2' }],
            category: '밭', purpose: '일반재배', note: '' }],
        lotAddress: '내성리 100', area: '150', cropsDisplay: '고추, 배추',
    }
    await openWith(page, '/soil/', 'soilManager', NOW, { soilSampleLogs_2026: [rec] })
    await page.selectOption('#yearSelect', '2026')
    await page.evaluate(() => /** @type {any} */ (window).soilManager.editSample('sg'))
    await page.fill('#name', '이름만수정')
    expect(await page.evaluate(() => /** @type {any} */ (window).soilManager.plannedRecordCount())).toBe(1)
    const messages = []
    page.on('dialog', async d => { messages.push(d.message()); await d.dismiss() })
    expect(await page.evaluate(() => /** @type {any} */ (window).soilManager.confirmReceptionYear())).toBe(true)
    expect(messages).toHaveLength(0)
})
