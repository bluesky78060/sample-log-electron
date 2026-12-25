// @ts-check
const { test, expect } = require('@playwright/test')

/**
 * SAMPL-1-206: 수정 중 편집 내용이 어긋나는 경로 — 토양에서 고친 것(SAMPL-1-205)이
 * 수질·퇴비·중금속·잔류농약에도 있는지. 합성 자료만 쓴다.
 * 레코드 모양을 짐작하지 않으려고 화면으로 한 건을 등록해 그것을 복제한다.
 */
const YEAR = new Date().getFullYear()

const TYPES = [
    {
        key: 'water', path: '/water/', mgr: 'waterManager', storage: (y) => `waterSampleLogs_${y}`,
        fill: async (page) => {
            await page.click('.reception-method-btn[data-method="방문"]')
            await page.selectOption('#sampleName', '지하수')
            await page.locator('.sampling-location-input').first().fill('내성리 지하수')
        },
    },
    {
        key: 'compost', path: '/compost/', mgr: 'compostManager', storage: (y) => `compostSampleLogs_${y}`,
        fill: async (page) => {
            await page.fill('#farmName', '합성농장')
            await page.locator('.animal-type-options label.checkbox-card').filter({ hasText: '소' }).click()
        },
    },
    {
        key: 'heavy-metal', path: '/heavy-metal/', mgr: 'heavyMetalManager', storage: (y) => `heavyMetalSampleLogs_${y}`,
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
        key: 'pesticide', path: '/pesticide/', mgr: 'pesticideManager', storage: (y) => `pesticideSampleLogs_${y}`,
        fill: async (page) => {
            await page.locator('.request-item .request-crop-name').first().fill('사과')
            await page.selectOption('#purpose', '참고용')
            await page.click('.reception-method-btn[data-method="우편"]')
        },
    },
]

/** 화면으로 한 건 등록 → 같은 모양의 N건(그룹)으로 복제해 심고 목록에서 첫 행 수정 진입 */
async function seedAndEdit(page, t, { copies = 1, group = false } = {}) {
    page.on('dialog', d => d.accept())
    await page.goto(t.path)
    await page.evaluate(() => localStorage.clear())
    await page.reload()
    await page.waitForLoadState('networkidle')
    await page.fill('#name', '합성농가')
    await page.fill('#phoneNumber', '010-0000-0000')
    await t.fill(page)
    await page.click('#navSubmitBtn')
    await page.waitForTimeout(500)
    const key = t.storage(YEAR)
    await page.evaluate(({ key, copies, group }) => {
        const base = JSON.parse(localStorage.getItem(key) || '[]')[0]
        const out = []
        for (let i = 0; i < copies; i++) {
            out.push({ ...base, id: `x-${i + 1}`, receptionNumber: String(Number(base.receptionNumber) + i),
                ...(group ? { groupId: 'gx', parcelIndex: i + 1, totalParcels: copies } : {}) })
        }
        // 편집 대상과 무관한 기록 하나
        out.push({ ...base, id: 'other-1', receptionNumber: '700', groupId: undefined, name: '무관농가' })
        localStorage.setItem(key, JSON.stringify(out))
    }, { key, copies, group })
    await page.reload()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)
    await page.click('.nav-btn[data-view="list"]')
    await page.waitForSelector('#listView', { state: 'visible' })
    // 접수번호가 가장 작은 행(편집 대상)을 연다
    await page.locator('#logTableBody tr', { hasText: '합성농가' }).first().locator('.btn-edit').click()
    await page.waitForTimeout(400)
    expect(await page.evaluate((m) => /** @type {any} */ (window)[m].isEditing(), t.mgr)).toBe(true)
}

const stored = (page, t, y = YEAR) => page.evaluate(({ k }) => JSON.parse(localStorage.getItem(k) || '[]'), { k: t.storage(y) })

for (const t of TYPES) {
    test.describe(`${t.key} 수정 중 어긋남 (SAMPL-1-206)`, () => {
        test('삭제한 편집 대상은 저장 때 되살아나지 않는다 (단건·그룹 구성원)', async ({ page }) => {
            await seedAndEdit(page, t, { copies: 3, group: t.key === 'water' || t.key === 'pesticide' })
            const ids = await page.evaluate((m) => ({ id: /** @type {any} */ (window)[m].editingId, g: /** @type {any} */ (window)[m].editingGroupIds }), t.mgr)
            const victim = ids.g && ids.g.length ? ids.g[ids.g.length - 1] : String(ids.id)
            await page.evaluate(([m, id]) => /** @type {any} */ (window)[m].deleteSample(id), [t.mgr, victim])
            await page.waitForTimeout(400)
            const editing = await page.evaluate((m) => /** @type {any} */ (window)[m].isEditing(), t.mgr)
            await page.evaluate((m) => /** @type {any} */ (window)[m].form.requestSubmit(), t.mgr)
            await page.waitForTimeout(900)
            const after = await stored(page, t)
            const resurrected = after.some(r => String(r.id) === String(victim)) ||
                after.filter(r => r.name === '합성농가').length >= (ids.g && ids.g.length ? 3 : 3)
            console.log(`[${t.key}] 삭제 뒤 수정모드=${editing}, 저장 뒤 합성농가=${after.filter(r => r.name === '합성농가').length}건, 되살아남=${resurrected}`)
            expect(editing).toBe(false)
            expect(after.some(r => String(r.id) === String(victim))).toBe(false)
        })

        test('수정 중 무관한 삭제는 접수번호 입력란을 덮지 않는다', async ({ page }) => {
            await seedAndEdit(page, t, { copies: 1 })
            const before = await page.inputValue('#receptionNumber')
            await page.evaluate((m) => /** @type {any} */ (window)[m].deleteSample('other-1'), t.mgr)
            await page.waitForTimeout(400)
            expect(await page.inputValue('#receptionNumber')).toBe(before)
            expect(await page.evaluate((m) => /** @type {any} */ (window)[m].isEditing(), t.mgr)).toBe(true)
        })

        test('수정 중 JSON 대체 가져오기는 옛 폼 값으로 덮어쓰지 않는다', async ({ page }) => {
            await seedAndEdit(page, t, { copies: 1 })
            page.removeAllListeners('dialog')
            page.on('dialog', d => d.dismiss())   // 병합 아님 → 대체
            await page.fill('#name', '폼에서고친이름')
            const imported = (await stored(page, t)).filter(r => r.id === 'x-1').map(r => ({ ...r, name: '가져온이름' }))
            await page.setInputFiles('#loadJsonInput', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(imported)) })
            await page.waitForTimeout(700)
            const editing = await page.evaluate((m) => /** @type {any} */ (window)[m].isEditing(), t.mgr)
            await page.evaluate((m) => /** @type {any} */ (window)[m].form.requestSubmit(), t.mgr)
            await page.waitForTimeout(900)
            const rec = (await stored(page, t)).find(r => r.id === 'x-1')
            console.log(`[${t.key}] 가져오기 뒤 수정모드=${editing}, 저장 뒤 이름=${rec && rec.name}`)
            expect(editing).toBe(false)
            expect(rec && rec.name).toBe('가져온이름')
        })

        test('수정 중 무관한 기록을 병합하면 입력이 유지된다', async ({ page }) => {
            await seedAndEdit(page, t, { copies: 1 })
            page.removeAllListeners('dialog')
            page.on('dialog', d => d.accept())   // 병합
            await page.fill('#name', '폼에서고친이름')
            const other = (await stored(page, t)).find(r => r.id === 'other-1')
            const imported = [{ ...other, id: 'new-9', receptionNumber: '900', name: '가져온농가' }]
            await page.setInputFiles('#loadJsonInput', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(imported)) })
            await page.waitForTimeout(700)
            expect(await page.evaluate((m) => /** @type {any} */ (window)[m].isEditing(), t.mgr)).toBe(true)
            await page.evaluate((m) => /** @type {any} */ (window)[m].form.requestSubmit(), t.mgr)
            await page.waitForTimeout(900)
            const after = await stored(page, t)
            expect(after.find(r => r.id === 'x-1')?.name).toBe('폼에서고친이름')
            expect(after.some(r => r.id === 'new-9')).toBe(true)
        })

        test('수정 중 연도 전환은 확인 뒤 수정을 취소하고 새 연도에 저장되지 않는다', async ({ page }) => {
            await seedAndEdit(page, t, { copies: 1 })
            await page.selectOption('#yearSelect', String(YEAR - 1))
            await page.waitForTimeout(700)
            expect(await page.evaluate((m) => /** @type {any} */ (window)[m].isEditing(), t.mgr)).toBe(false)
            expect(await page.evaluate((m) => /** @type {any} */ (window)[m].selectedYear, t.mgr)).toBe(String(YEAR - 1))
        })

        test('목록의 삭제 확인에서 취소하면 단건·그룹 모두 지우지 않는다 (SAMPL-1-207 C)', async ({ page }) => {
            await seedAndEdit(page, t, { copies: 3, group: t.key === 'water' || t.key === 'pesticide' })
            const before = (await stored(page, t)).map(r => String(r.id)).sort()
            page.removeAllListeners('dialog')
            const asked = []
            page.on('dialog', d => { asked.push(d.message()); return d.dismiss() })
            await page.click('.nav-btn[data-view="list"]')
            for (const name of ['무관농가', '합성농가']) {
                await page.locator('#logTableBody tr', { hasText: name }).first().locator('.btn-delete').click()
                await page.waitForTimeout(300)
            }
            expect(asked.length).toBeGreaterThanOrEqual(2)
            expect((await stored(page, t)).map(r => String(r.id)).sort()).toEqual(before)
        })

        test('「초기화」 뒤에는 수정 모드와 「수정 완료」 버튼이 남지 않는다', async ({ page }) => {
            await seedAndEdit(page, t, { copies: 1 })
            await page.click('#navResetBtn')
            await page.waitForTimeout(500)
            const st = await page.evaluate((m) => ({
                editing: /** @type {any} */ (window)[m].isEditing(),
                cls: /** @type {HTMLElement} */ (document.getElementById('navSubmitBtn')).className,
                title: /** @type {HTMLElement} */ (document.getElementById('navSubmitBtn')).title,
                name: /** @type {HTMLInputElement} */ (document.getElementById('name')).value,
            }), t.mgr)
            console.log(`[${t.key}] 초기화 뒤`, JSON.stringify(st))
            expect(st.name).toBe('')
            expect(st.editing).toBe(false)
            expect(st.cls).not.toContain('btn-edit-mode')
        })
    })
}
