// @ts-check
// SAMPL-1-219: ID 없는 옛 접수 2건 중 하나를 골라 조작하면 그 접수에만 적용된다.
// 행의 dataset.id 가 모두 "undefined" 라 하나를 고르면 둘 다 지워지거나, 수정이 새 접수로 들어갔다.
// 합성 데이터만 쓴다. 클라우드로 나가는 길은 전부 abort 한다. ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
const { test, expect } = require('@playwright/test')
const fs = require('fs')

const YEAR = new Date().getFullYear()
const CLOUD = /firebaseio\.com|firestore\.googleapis|identitytoolkit|securetoken|juso\.go\.kr|foodsafetykorea|rda\.go\.kr|nongsaro|api\.ipify|vworld/

const soilRecord = () => ({
    date: `${YEAR}-03-01`, name: '합성농가', phoneNumber: '010-0000-0000',
    address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접', note: '',
    isComplete: false, parcels: [], cropsDisplay: '고추', area: '1000', subCategory: '밭', purpose: '무농약',
    lotAddress: '내성리 100',
})

const TYPES = [
    { key: 'soil', path: '/soil/', mgr: 'soilManager', storage: `soilSampleLogs_${YEAR}`, bulkDelete: '#btnBulkDelete', base: soilRecord },
    {
        key: 'water', path: '/water/', mgr: 'waterManager', storage: `waterSampleLogs_${YEAR}`, bulkDelete: '#btnBulkDelete',
        fill: async (page) => {
            await page.click('.reception-method-btn[data-method="방문"]')
            await page.selectOption('#sampleName', '지하수')
            await page.locator('.sampling-location-input').first().fill('내성리 지하수')
        },
    },
    {
        key: 'compost', path: '/compost/', mgr: 'compostManager', storage: `compostSampleLogs_${YEAR}`, bulkDelete: '#deleteSelectedBtn',
        fill: async (page) => {
            await page.fill('#farmName', '합성농장')
            await page.locator('.animal-type-options label.checkbox-card').filter({ hasText: '소' }).click()
        },
    },
    {
        key: 'heavy-metal', path: '/heavy-metal/', mgr: 'heavyMetalManager', storage: `heavyMetalSampleLogs_${YEAR}`, bulkDelete: '#btnBulkDelete',
        fill: async (page) => {
            await page.fill('#samplingLocation', '봉화군 내성리')
            await page.fill('#cropName', '벼')
            await page.fill('#samplingDate', new Date().toISOString().split('T')[0])
            await page.locator('label.analysis-item').first().click()
            await page.locator('input[name="purpose"]').first().evaluate(el => /** @type {HTMLElement} */ (el).click())
            await page.click('.reception-method-btn[data-method="우편"]')
        },
    },
    {
        key: 'pesticide', path: '/pesticide/', mgr: 'pesticideManager', storage: `pesticideSampleLogs_${YEAR}`, bulkDelete: '#btnBulkDelete',
        fill: async (page) => {
            await page.locator('.request-item .request-crop-name').first().fill('사과')
            await page.selectOption('#purpose', '참고용')
            await page.click('.reception-method-btn[data-method="우편"]')
        },
    },
]

/** @param {import('@playwright/test').Page} page @param {string} key */
const stored = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), key)

/**
 * ID 없는 옛 접수 2건(갑·을)을 심고 목록을 연다. 레코드 모양은 화면으로 한 건 등록해 복제한다(토양은 합성 레코드).
 * @param {import('@playwright/test').Page} page @param {any} t
 */
async function seedTwo(page, t) {
    await page.route(CLOUD, r => r.abort())
    page.on('dialog', d => d.accept().catch(() => {}))
    await page.goto(t.path)
    await page.evaluate(() => localStorage.clear())
    await page.reload()
    await page.waitForLoadState('networkidle')
    let base = t.base ? t.base() : null
    if (!base) {
        await page.fill('#name', '합성농가')
        await page.fill('#phoneNumber', '010-0000-0000')
        await t.fill(page)
        await page.click('#navSubmitBtn')
        await page.waitForTimeout(500)
        base = (await stored(page, t.storage))[0]
    }
    const { id: _i, groupId: _g, parcelIndex: _p, totalParcels: _n, ...plain } = base
    const two = [{ ...plain, receptionNumber: '11', name: '갑농가' }, { ...plain, receptionNumber: '12', name: '을농가' }]
    await page.evaluate(({ k, v }) => { localStorage.clear(); localStorage.setItem(k, JSON.stringify(v)) }, { k: t.storage, v: two })
    await page.reload()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(300)
    await page.click('.nav-btn[data-view="list"]')
    await page.waitForSelector('#listView', { state: 'visible' })
    expect((await stored(page, t.storage)).every(r => r.id === undefined)).toBe(true)
}

/** @param {import('@playwright/test').Page} page @param {string} name */
const row = (page, name) => page.locator('#logTableBody tr', { hasText: name }).first()

for (const t of TYPES) {
    test.describe(`${t.key}: ID 없는 옛 접수 하나만 고른 조작 (SAMPL-1-219)`, () => {
        test('일괄 삭제는 고른 접수만 지운다', async ({ page }) => {
            await seedTwo(page, t)
            await row(page, '갑농가').locator('.row-checkbox').check()
            await page.click(t.bulkDelete)
            await expect.poll(async () => (await stored(page, t.storage)).map(r => r.name)).toEqual(['을농가'])
        })

        test('행의 삭제 버튼은 그 접수만 지운다', async ({ page }) => {
            await seedTwo(page, t)
            await row(page, '을농가').locator('.btn-delete').click()
            await expect.poll(async () => (await stored(page, t.storage)).map(r => r.name)).toEqual(['갑농가'])
        })

        test('완료 표시는 그 접수에만 붙는다', async ({ page }) => {
            await seedTwo(page, t)
            await row(page, '을농가').locator('.btn-complete').click()
            await expect.poll(async () => (await stored(page, t.storage)).length).toBe(2)
            await expect.poll(async () => Object.fromEntries((await stored(page, t.storage)).map(r => [r.name, !!r.isComplete])))
                .toEqual({ 갑농가: false, 을농가: true })
        })

        test('수정은 그 접수를 고치고 새 접수를 만들지 않는다', async ({ page }) => {
            await seedTwo(page, t)
            await row(page, '을농가').locator('.btn-edit').click()
            await page.waitForTimeout(400)
            expect(await page.inputValue('#name')).toBe('을농가')
            await page.fill('#name', '고친을농가')
            await page.evaluate((m) => /** @type {any} */ (window)[m].form.requestSubmit(), t.mgr)
            await expect.poll(async () => (await stored(page, t.storage)).map(r => r.name).sort()).toEqual(['갑농가', '고친을농가'])
            // 고친 접수가 새 접수번호로 늘지 않았다
            expect((await stored(page, t.storage)).find(r => r.name === '고친을농가')?.receptionNumber).toBe('12')
        })

        test('우편 발송일은 고른 접수에만 들어간다', async ({ page }) => {
            await seedTwo(page, t)
            // 둘째 건을 고른다 — 첫 건부터 찾는 코드가 우연히 맞지 않게
            await row(page, '을농가').locator('.row-checkbox').check()
            await page.click('#btnBulkMailDate')
            await page.fill('#mailDateInput', `${YEAR}-05-05`)
            await page.click('#confirmMailDateBtn')
            await expect.poll(async () => Object.fromEntries((await stored(page, t.storage)).map(r => [r.name, r.mailDate || ''])))
                .toEqual({ 갑농가: '', 을농가: `${YEAR}-05-05` })
        })

        test('우편 발송일 창이 열린 동안 다른 저장이 ID 를 붙여도 고른 접수에 들어간다', async ({ page }) => {
            await seedTwo(page, t)
            await row(page, '을농가').locator('.row-checkbox').check()
            await page.click('#btnBulkMailDate')
            // 창이 열린 동안의 다른 저장(예: 분석 결과 동기화) — 목록은 다시 그리지 않는다
            expect(await page.evaluate((m) => /** @type {any} */ (window)[m].saveLogs(), t.mgr)).toBe(true)
            await page.fill('#mailDateInput', `${YEAR}-05-06`)
            await page.click('#confirmMailDateBtn')
            await expect.poll(async () => Object.fromEntries((await stored(page, t.storage)).map(r => [r.name, r.mailDate || ''])))
                .toEqual({ 갑농가: '', 을농가: `${YEAR}-05-06` })
        })

        test('화면에서 가리키는 값은 접수에 붙지 않는다 — 메모리·내보낸 파일에 ID 가 없다', async ({ page }) => {
            await page.addInitScript(() => Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true })) // 다운로드로 저장
            await seedTwo(page, t)
            const refs = await page.locator('#logTableBody .row-checkbox').evaluateAll(els => els.map(e => /** @type {HTMLElement} */ (e).dataset.id))
            expect(new Set(refs).size).toBe(2)
            await row(page, '을농가').locator('.row-checkbox').check()
            const mem = await page.evaluate((m) => JSON.stringify(/** @type {any} */ (window)[m].sampleLogs), t.mgr)
            expect(mem).not.toContain('unnamed/')
            expect(JSON.parse(mem).every((/** @type {any} */ r) => r.id === undefined)).toBe(true)
            const [download] = await Promise.all([
                page.waitForEvent('download'),
                page.evaluate(() => document.getElementById('saveJsonBtn')?.click()),
            ])
            const text = fs.readFileSync(await download.path(), 'utf8')
            expect(text).not.toContain('unnamed/')
            expect(JSON.parse(text).data.map((/** @type {any} */ r) => r.id)).toEqual([undefined, undefined])
        })

        test('수정을 열기 전 저장이 거부되면(그 사이 다른 창이 대장을 바꿈) 수정하지 않고 다시 읽는다', async ({ page }) => {
            await seedTwo(page, t)
            // 다른 창이 대장을 저장했다 — ID 없는 접수는 견줄 수 없어 이 창의 저장이 거부된다(SAMPL-1-217)
            await page.evaluate((k) => {
                const v = JSON.parse(localStorage.getItem(k) || '[]')
                v.push({ ...v[0], id: 'other-1', receptionNumber: '13', name: '병농가' })
                localStorage.setItem(k, JSON.stringify(v))
            }, t.storage)
            await row(page, '을농가').locator('.btn-edit').click()
            await expect(page.getByText(/옛 접수\(ID 없음\)를 두 번 넣지 않도록 저장하지 않았습니다/).first()).toBeVisible()
            expect(await page.evaluate((m) => /** @type {any} */ (window)[m].isEditing(), t.mgr)).toBe(false)
            const after = await stored(page, t.storage)
            expect(after.map(r => r.name).sort()).toEqual(['갑농가', '병농가', '을농가'])
            expect(after.filter(r => r.id === undefined)).toHaveLength(2) // 이 창은 쓰지 않았다
            await expect.poll(async () => page.evaluate((m) => /** @type {any} */ (window)[m].sampleLogs.length, t.mgr)).toBe(3)
        })

        test('한 행을 저장한 뒤(목록을 다시 그리지 않는 저장 포함) 다른 ID 없는 행을 지우면 그 행만 지운다', async ({ page }) => {
            await seedTwo(page, t)
            await row(page, '갑농가').locator('.btn-complete').click()
            await expect.poll(async () => (await stored(page, t.storage)).every(r => r.id)).toBe(true)
            await row(page, '을농가').locator('.btn-delete').click()
            await expect.poll(async () => (await stored(page, t.storage)).map(r => r.name)).toEqual(['갑농가'])
            expect((await stored(page, t.storage))[0].isComplete).toBe(true)
        })

        if (t.key !== 'soil') {
            test('판정 표시는 그 접수에만 바뀐다', async ({ page }) => {
                await seedTwo(page, t)
                await row(page, '을농가').locator('.btn-result').click()
                await expect.poll(async () => Object.fromEntries((await stored(page, t.storage)).map(r => [r.name, r.testResult || ''])))
                    .toEqual({ 갑농가: '', 을농가: 'pass' })
            })
        }
    })
}

test('soil: 일괄 완료는 고른 ID 없는 접수에만 적용된다', async ({ page }) => {
    const t = TYPES[0]
    await seedTwo(page, t)
    await row(page, '을농가').locator('.row-checkbox').check()
    await page.click('#btnBulkComplete')
    await expect.poll(async () => Object.fromEntries((await stored(page, t.storage)).map(r => [r.name, !!r.isComplete])))
        .toEqual({ 갑농가: false, 을농가: true })
})

const ANALYSIS = [
    { key: 'water', id: '_analysisLogId' },
    { key: 'compost', id: '_caLogId' },
    { key: 'heavy-metal', id: '_hmLogId' },
    { key: 'pesticide', id: '_paLogId' },
]
for (const a of ANALYSIS) {
    test(`${a.key}: 분석결과 입력은 고른 접수를 열고, 그 접수는 저장된 ID 로 가리킨다`, async ({ page }) => {
        const t = /** @type {any} */ (TYPES.find(x => x.key === a.key))
        await seedTwo(page, t)
        await row(page, '을농가').locator('.btn-analysis-open').click()
        await expect.poll(async () => (await stored(page, t.storage)).every(r => typeof r.id === 'string' && r.id)).toBe(true)
        const after = await stored(page, t.storage)
        expect(after).toHaveLength(2)
        expect(after.some(r => r.id.startsWith('unnamed/'))).toBe(false)
        const opened = await page.evaluate(({ m, k }) => /** @type {any} */ (window)[m][k], { m: t.mgr, k: a.id })
        expect(opened).toBe(after.find(r => r.name === '을농가')?.id)
    })
}

test('compost: 함수율을 입력한 뒤 곧바로 다른 ID 없는 행을 지우면 그 행만 지운다', async ({ page }) => {
    const t = TYPES[2]
    await seedTwo(page, t)
    await row(page, '갑농가').locator('.moisture-input').fill('55')
    await row(page, '을농가').locator('.btn-delete').click() // blur 가 먼저 저장한다(목록은 다시 그리지 않는다)
    await expect.poll(async () => (await stored(page, t.storage)).map(r => r.name)).toEqual(['갑농가'])
    expect((await stored(page, t.storage))[0].moisture).toBe('55')
})

test('water: 아무것도 고르지 않고 분석결과 창을 열면 ID 없는 접수에 ID 를 붙여 저장한 뒤 연다', async ({ page }) => {
    const t = TYPES[1]
    await seedTwo(page, t)
    const popup = page.waitForEvent('popup')
    await page.click('#waterAnalysisBtn')
    await (await popup).close()
    const after = await stored(page, t.storage)
    expect(after).toHaveLength(2)
    expect(after.every(r => typeof r.id === 'string' && r.id && !r.id.startsWith('unnamed/'))).toBe(true)
    expect(await page.evaluate(() => localStorage.getItem('waterAnalysis_selected_ids'))).toBe('[]')
})

test('compost: 1쪽에서 함수율을 저장한 뒤 2쪽의 ID 없는 행을 지우면 그 행만 지운다(페이지 나눔이 든 옛 객체)', async ({ page }) => {
    const t = TYPES[2]
    await seedTwo(page, t)
    const [plain] = await stored(page, t.storage)
    const many = Array.from({ length: 52 }, (_, i) => ({ ...plain, receptionNumber: String(i + 1), name: `농가${String(i + 1).padStart(2, '0')}` }))
    await page.evaluate(({ k, v }) => { localStorage.setItem(k, JSON.stringify(v)); localStorage.setItem('compostItemsPerPage', '50') }, { k: t.storage, v: many })
    await page.reload()
    await page.waitForLoadState('networkidle')
    await page.click('.nav-btn[data-view="list"]')
    const moisture = row(page, '농가01').locator('.moisture-input')
    await moisture.fill('55')
    await moisture.blur() // blur 로 저장(목록은 다시 그리지 않는다)
    await expect.poll(async () => (await stored(page, t.storage)).every(r => r.id)).toBe(true)
    await page.click('#nextPage')
    await row(page, '농가52').locator('.btn-delete').click()
    await expect.poll(async () => (await stored(page, t.storage)).length).toBe(51)
    expect((await stored(page, t.storage)).some(r => r.name === '농가52')).toBe(false)
})

for (const t of TYPES) {
    test(`${t.key}: 우편 발송일 저장이 충돌로 거부된 뒤 다시 눌러도 성공으로 알리지 않는다`, async ({ page }) => {
        await seedTwo(page, t)
        await row(page, '을농가').locator('.row-checkbox').check()
        await page.click('#btnBulkMailDate')
        await page.evaluate((k) => { // 다른 창이 대장을 저장했다
            const v = JSON.parse(localStorage.getItem(k) || '[]')
            v.push({ ...v[0], id: 'other-1', receptionNumber: '13', name: '병농가' })
            localStorage.setItem(k, JSON.stringify(v))
        }, t.storage)
        await page.fill('#mailDateInput', `${YEAR}-05-07`)
        await page.click('#confirmMailDateBtn')
        await expect(page.getByText(/옛 접수\(ID 없음\)를 두 번 넣지 않도록 저장하지 않았습니다/).first()).toBeVisible()
        await expect.poll(async () => page.evaluate((m) => /** @type {any} */ (window)[m].sampleLogs.length, t.mgr)).toBe(3)
        if (await page.locator('#confirmMailDateBtn').isVisible()) await page.click('#confirmMailDateBtn')
        await expect(page.getByText('고른 접수를 찾지 못했습니다').first()).toBeVisible()
        await expect(page.getByText(/건의 발송일자가 입력되었습니다/)).toHaveCount(0)
        expect((await stored(page, t.storage)).every(r => !r.mailDate)).toBe(true)
    })
}

for (const t of TYPES) {
    test(`${t.key}: 지울 접수를 못 찾으면 저장하지 않고 알린다`, async ({ page }) => {
        await seedTwo(page, t)
        await page.evaluate((m) => /** @type {any} */ (window)[m].deleteSample('없는-접수'), t.mgr)
        await expect(page.getByText('지울 접수를 찾지 못했습니다').first()).toBeVisible()
        const rows = await stored(page, t.storage)
        expect(rows).toHaveLength(2)
        expect(rows.every(r => !r.id)).toBe(true) // 0건 삭제로 ID 없는 접수에 ID 를 붙여 쓰지 않았다
    })
}
