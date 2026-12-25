// @ts-check
const { test, expect } = require('@playwright/test')

/**
 * SAMPL-1-205: 수정 중 편집 내용이 어긋나는 경로 (soil 쪽 PR #13 에서 고친 3건의 electron 대응).
 * 합성 자료만 쓴다.
 */
const YEAR = new Date().getFullYear()

const mk = (o) => Object.assign({
    date: `${YEAR}-03-01`, name: '합성농가', phoneNumber: '010-0000-0000',
    address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접', note: '',
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), isComplete: false,
    parcels: [], cropsDisplay: '고추', area: '1000', subCategory: '밭', purpose: '무농약',
}, o)

const group = (gid, base, n) => Array.from({ length: n }, (_, i) => mk({
    id: `${gid}-${i + 1}`, groupId: gid, receptionNumber: String(base + i),
    parcelIndex: i + 1, totalParcels: n, lotAddress: `내성리 ${100 + i}`,
    parcels: [{ id: `${gid}-p${i}`, lotAddress: `내성리 ${100 + i}`, isMountain: false, subLots: [],
        crops: [{ name: '고추', area: '1000' }], category: '밭', purpose: '무농약', note: '' }],
}))

async function seed(page, logs, otherYearLogs) {
    page.on('dialog', d => d.accept())
    await page.goto('/soil/')
    await page.evaluate(() => localStorage.clear())
    await page.evaluate(({ y, logs, other }) => {
        localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(logs))
        if (other) localStorage.setItem(`soilSampleLogs_${y - 1}`, JSON.stringify(other))
    }, { y: YEAR, logs, other: otherYearLogs })
    await page.reload()
    await page.waitForLoadState('networkidle')
    await page.click('.nav-btn[data-view="list"]')
    await page.waitForSelector('#listView', { state: 'visible' })
}

const stored = (page, y = YEAR) => page.evaluate((y) =>
    JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]'), y)

async function openGroupEdit(page, n) {
    await page.locator('#logTableBody .btn-edit').first().click()
    await page.waitForSelector('.parcel-card', { state: 'visible' })
    await page.waitForTimeout(200)
    expect(await page.evaluate(() => window.soilManager.editingGroupIds.length)).toBe(n)
}

test.describe('토양 수정 중 어긋남 (SAMPL-1-205)', () => {
    test('① 그룹 수정 중 연도 전환 — 수정이 취소되고 새 연도에 저장되지 않는다', async ({ page }) => {
        await seed(page, group('g1', 501, 3), group('old', 301, 1))
        await openGroupEdit(page, 3)
        await page.selectOption('#yearSelect', String(YEAR - 1))
        await page.waitForTimeout(500)
        const st = await page.evaluate(() => ({ e: window.soilManager.isEditing(), y: window.soilManager.selectedYear }))
        expect(st.y).toBe(String(YEAR - 1))
        expect(st.e).toBe(false)
        await page.evaluate(() => window.soilManager.form.requestSubmit())
        await page.waitForTimeout(500)
        const prev = await stored(page, YEAR - 1)
        expect(prev.some(r => r.groupId === 'g1')).toBe(false)
    })

    for (const how of ['deleteSample', 'deleteGroup', 'bulk']) {
        test(`② 그룹 수정 중 구성원 삭제(${how}) — 저장해도 되살아나지 않는다`, async ({ page }) => {
            await seed(page, group('g1', 501, 3).concat(group('g2', 601, 2)))
            await openGroupEdit(page, 3)
            if (how === 'deleteSample') {
                await page.evaluate(() => window.soilManager.deleteSample('g1-2', '502'))
            } else if (how === 'deleteGroup') {
                await page.evaluate(() => window.soilManager.deleteGroup('g1', '501'))
            } else {
                await page.evaluate(() => {
                    const cb = /** @type {HTMLInputElement|null} */ (document.querySelector('#logTableBody .row-checkbox[data-id="g1-2"]'))
                    if (cb) cb.checked = true
                })
                await page.evaluate(() => /** @type {HTMLElement} */ (document.getElementById('btnBulkDelete')).click())
            }
            await page.waitForTimeout(400)
            const editing = await page.evaluate(() => window.soilManager.isEditing())
            await page.evaluate(() => window.soilManager.form.requestSubmit())
            await page.waitForTimeout(800)
            const after = await stored(page)
            const g1 = after.filter(r => r.groupId === 'g1').length
            console.log(`[${how}] 삭제 뒤 수정모드 유지=${editing}, 저장 뒤 g1 레코드=${g1}`)
            expect(editing).toBe(false)
            expect(g1).toBe(how === 'deleteGroup' ? 0 : 2)
        })
    }

    for (const mode of ['replace', 'merge']) {
        test(`③ 수정 중 JSON 가져오기(${mode}) — 가져온 기록이 옛 폼에 덮어써지지 않는다`, async ({ page }) => {
            await seed(page, group('g1', 501, 1).concat(group('g2', 601, 1)))
            page.removeAllListeners('dialog')
            page.on('dialog', d => (mode === 'merge' ? d.accept() : d.dismiss()))
            await page.locator('#logTableBody .btn-edit').first().click()
            await page.waitForSelector('.parcel-card', { state: 'visible' })
            await page.waitForTimeout(200)
            const editedId = await page.evaluate(() => window.soilManager.editingId || window.soilManager.editingGroupIds[0])
            await page.fill('#name', '폼에서고친이름')
            const imported = group('g1', 501, 1).map(r => ({ ...r, name: '가져온이름' }))
            await page.setInputFiles('#loadJsonInput', {
                name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(imported)),
            })
            await page.waitForTimeout(600)
            const editing = await page.evaluate(() => window.soilManager.isEditing())
            await page.evaluate(() => window.soilManager.form.requestSubmit())
            await page.waitForTimeout(800)
            const after = await stored(page)
            const rec = after.find(r => String(r.id) === String(editedId))
            console.log(`[${mode}] 가져오기 뒤 수정모드 유지=${editing}, 저장 뒤 이름=${rec && rec.name}`)
            expect(editing).toBe(false)
            // 옛 폼 값이 가져온 기록(replace)이나 기존 기록(merge — 같은 id 는 기존이 남는다)을 덮지 않는다
            expect(rec && rec.name).toBe(mode === 'replace' ? '가져온이름' : '합성농가')
        })
    }
})
