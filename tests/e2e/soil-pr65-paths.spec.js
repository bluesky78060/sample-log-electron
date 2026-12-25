// @ts-check
const { test, expect } = require('@playwright/test')

/** SAMPL-1-206 (PR #65 재리뷰 MAJOR): 그룹 삭제 확인 취소 / 복원 경로의 옛 subLotTarget 이관. 합성 자료만 쓴다. */
const YEAR = new Date().getFullYear()

const mk = (o) => Object.assign({
    date: `${YEAR}-03-01`, name: '합성농가', phoneNumber: '010-0000-0000',
    address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접', note: '',
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), isComplete: false,
    parcels: [], cropsDisplay: '고추', area: '1000', subCategory: '밭', purpose: '무농약',
}, o)

const grp = (gid, base, n) => Array.from({ length: n }, (_, i) => mk({
    id: `${gid}-${i + 1}`, groupId: gid, receptionNumber: String(base + i),
    parcelIndex: i + 1, totalParcels: n, lotAddress: `내성리 ${100 + i}`,
    parcels: [{ id: `${gid}-p${i}`, lotAddress: `내성리 ${100 + i}`, isMountain: false, subLots: [],
        crops: [{ name: '고추', area: '1000' }], category: '밭', purpose: '무농약', note: '' }],
}))

const legacyLog = () => mk({
    id: 'L1', receptionNumber: '701', lotAddress: '내성리 1', cropsDisplay: '고추, 마늘', area: '15',
    parcels: [{ id: 'lp', lotAddress: '내성리 1', isMountain: false,
        crops: [{ name: '고추', area: '10', subLotTarget: '내성리 1-1' }, { name: '마늘', area: '5', subLotTarget: 'all' }],
        subLots: [{ lotAddress: '내성리 1-1', crops: [] }], category: '밭', purpose: '무농약', note: '' }],
})

const stored = (page) => page.evaluate((y) => JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]'), YEAR)

async function seed(page, logs) {
    await page.goto('/soil/')
    await page.evaluate(() => localStorage.clear())
    await page.evaluate(({ y, logs }) => localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(logs)), { y: YEAR, logs })
    await page.reload()
    await page.waitForLoadState('networkidle')
    await page.click('.nav-btn[data-view="list"]')
    await page.waitForSelector('#listView', { state: 'visible' })
}

test.describe('PR #65 재리뷰 (SAMPL-1-206)', () => {
    test('그룹 삭제 확인을 취소하면 단건 삭제도 한 번 더 묻고, 거절하면 아무것도 지우지 않는다', async ({ page }) => {
        await seed(page, grp('g1', 501, 3))
        const msgs = []
        page.on('dialog', d => { msgs.push(d.message()); d.dismiss() })
        await page.locator('#logTableBody .btn-delete').first().click()
        await page.waitForTimeout(500)
        expect(msgs.length).toBe(2)
        expect((await stored(page)).length).toBe(3)
    })

    test('JSON 가져오기로 들어온 옛 subLotTarget 은 작물 모달 없이 저장해도 하위필지로 옮겨져 있다', async ({ page }) => {
        await seed(page, [])
        page.on('dialog', d => d.accept())
        await page.setInputFiles('#loadJsonInput', {
            name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify([legacyLog()])),
        })
        await page.waitForTimeout(700)
        const live = await page.evaluate(() => window.soilManager.sampleLogs[0].parcels[0].crops.map(c => c.name))
        expect(live).toEqual(['마늘'])
        const saved = await stored(page)
        expect(saved[0].parcels[0].subLots[0].crops.map(c => c.name)).toEqual(['고추'])
    })

    test('자동저장 복원 경로도 같은 이관을 거친다', async ({ page }) => {
        await seed(page, [])
        const r = await page.evaluate((log) => {
            const m = window.soilManager
            m.sampleLogs = []
            return m.restoreSavedLogs([log]).map(l => l.parcels[0].crops.map(c => c.name))
        }, legacyLog())
        expect(r[0]).toEqual(['마늘'])
    })
})
