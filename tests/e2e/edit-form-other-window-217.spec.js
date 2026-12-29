// @ts-check
// SAMPL-1-217 (PR #76 리뷰): 수정 폼을 연 사이 다른 창이 같은 접수를 고치면, 폼의 옛 값으로 그 수정을 되돌리지 않는다.
// 합성 데이터만 쓴다. 클라우드로 나가는 길은 전부 abort 한다. 두 창은 같은 컨텍스트의 두 페이지다(localStorage 공유).
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
const { test, expect } = require('@playwright/test')

const YEAR = new Date().getFullYear()
const CLOUD = /firebaseio\.com|firestore\.googleapis|identitytoolkit|securetoken|juso\.go\.kr|foodsafetykorea|rda\.go\.kr|nongsaro|api\.ipify|vworld/

const TYPES = [
    {
        key: 'water', path: '/water/', mgr: 'waterManager', storage: `waterSampleLogs_${YEAR}`,
        fill: async (page) => {
            await page.click('.reception-method-btn[data-method="방문"]')
            await page.selectOption('#sampleName', '지하수')
            await page.locator('.sampling-location-input').first().fill('내성리 지하수')
        },
    },
    {
        key: 'compost', path: '/compost/', mgr: 'compostManager', storage: `compostSampleLogs_${YEAR}`,
        fill: async (page) => {
            await page.fill('#farmName', '합성농장')
            await page.locator('.animal-type-options label.checkbox-card').filter({ hasText: '소' }).click()
        },
    },
    {
        key: 'heavy-metal', path: '/heavy-metal/', mgr: 'heavyMetalManager', storage: `heavyMetalSampleLogs_${YEAR}`,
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
        key: 'pesticide', path: '/pesticide/', mgr: 'pesticideManager', storage: `pesticideSampleLogs_${YEAR}`,
        fill: async (page) => {
            await page.locator('.request-item .request-crop-name').first().fill('사과')
            await page.selectOption('#purpose', '참고용')
            await page.click('.reception-method-btn[data-method="우편"]')
        },
    },
]

const stored = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), key)
const toast = (page, text) => page.locator('[class*="toast"]').filter({ hasText: text })

/** 화면으로 한 건 등록 → 그 모양으로 x-1(수정 대상)·other-1 을 심고, 목록에서 x-1 수정을 연다 */
async function seedAndEdit(page, t) {
    page.on('dialog', d => d.accept().catch(() => {}))
    await page.goto(t.path)
    await page.evaluate(() => localStorage.clear())
    await page.reload()
    await page.waitForLoadState('networkidle')
    await page.fill('#name', '합성농가')
    await page.fill('#phoneNumber', '010-0000-0000')
    await t.fill(page)
    await page.click('#navSubmitBtn')
    await page.waitForTimeout(500)
    await page.evaluate((key) => {
        const base = JSON.parse(localStorage.getItem(key) || '[]')[0]
        localStorage.setItem(key, JSON.stringify([
            { ...base, id: 'x-1' },
            { ...base, id: 'other-1', receptionNumber: '700', name: '무관농가' },
        ]))
    }, t.storage)
    await page.reload()
    await page.waitForLoadState('networkidle')
    await page.click('.nav-btn[data-view="list"]')
    await page.waitForSelector('#listView', { state: 'visible' })
    await page.locator('#logTableBody tr', { hasText: '합성농가' }).first().locator('.btn-edit').click()
    await page.waitForTimeout(400)
    expect(await page.evaluate((m) => /** @type {any} */ (window)[m].editingId, t.mgr)).toBe('x-1')
}

for (const t of TYPES) {
    test.describe(`${t.key} — 수정 폼과 다른 창 (SAMPL-1-217)`, () => {
        test('폼을 연 사이 다른 창이 같은 접수를 고쳤으면, 이 창의 다른 저장으로 그 수정을 들인 뒤에도 폼 값으로 덮지 않는다', async ({ context }) => {
            await context.route(CLOUD, (r) => r.abort())
            const a = await context.newPage()
            await seedAndEdit(a, t)

            const b = await context.newPage()
            await b.goto(t.path)
            await b.waitForLoadState('networkidle')
            await b.evaluate((m) => {
                const mgr = /** @type {any} */ (window)[m]
                mgr.sampleLogs.find(l => l.id === 'x-1').name = '다른창이름'
                return mgr.saveLogs()
            }, t.mgr)

            // 이 창이 다른 접수를 저장한다 — 병합이 다른 창의 x-1 수정을 메모리에 들인다
            expect(await a.evaluate((m) => {
                const mgr = /** @type {any} */ (window)[m]
                mgr.sampleLogs.find(l => l.id === 'other-1').isComplete = true
                return mgr.saveLogs()
            }, t.mgr)).toBe(true)

            await a.fill('#phoneNumber', '010-1111-2222')
            await a.evaluate((m) => /** @type {any} */ (window)[m].form.requestSubmit(), t.mgr)
            await a.waitForTimeout(700)
            const rec = (await stored(a, t.storage)).find(r => r.id === 'x-1')
            expect(rec.name).toBe('다른창이름')
            expect(rec.phoneNumber).toBe('010-0000-0000')
            await expect(toast(a, '수정 화면을 연 뒤').first()).toBeVisible()
        })

        test('아무도 바꾸지 않았으면 수정이 저장된다', async ({ context }) => {
            await context.route(CLOUD, (r) => r.abort())
            const a = await context.newPage()
            await seedAndEdit(a, t)
            await a.fill('#phoneNumber', '010-1111-2222')
            await a.evaluate((m) => /** @type {any} */ (window)[m].form.requestSubmit(), t.mgr)
            await expect.poll(async () => (await stored(a, t.storage)).find(r => r.id === 'x-1')?.phoneNumber).toBe('010-1111-2222')
            await expect(toast(a, '수정 화면을 연 뒤')).toHaveCount(0)
        })
    })
}

test('토양 — 수정 폼을 열면 그때의 내용을 기억한다(제출 때 비교 대상)', async ({ page }) => {
    await page.route(CLOUD, (r) => r.abort())
    await page.addInitScript((y) => {
        if (!localStorage.getItem('__seeded')) {
            localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify([{ id: 's-1', receptionNumber: '1', name: '합성농가',
                date: `${y}-03-02`, landClass1: '농가의뢰', parcels: [], isComplete: false }]))
            localStorage.setItem('__seeded', '1')
        }
    }, String(YEAR))
    await page.goto('/soil/')
    await page.waitForFunction(() => !!(/** @type {any} */ (window)).soilManager?.selectedYear)
    await page.waitForLoadState('networkidle')
    const has = await page.evaluate(() => {
        const m = /** @type {any} */ (window).soilManager
        m.editSample('s-1')
        return m._editOrigin?.prints?.has('s-1') === true
    })
    expect(has).toBe(true)
})
