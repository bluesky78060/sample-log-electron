// @ts-check
// SAMPL-1-217 (PR #76 재리뷰): ID 없는 옛 접수는 대장을 읽는 자리에서 무작위 ID 를 받아 곧바로 저장된다.
// 독립된 대장 B 에서 고쳐 내보낸 것을 A 에 「추가」하면 둘 다 남고, ID 가 같고 내용이 다르면 묻고 지금 것을 둔다.
// 합성 데이터만 쓴다. 클라우드로 나가는 길은 전부 abort 한다. ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
const { test, expect } = require('@playwright/test')

const YEAR = new Date().getFullYear()
const CLOUD = /firebaseio\.com|firestore\.googleapis|identitytoolkit|securetoken|juso\.go\.kr|foodsafetykorea|rda\.go\.kr|nongsaro|api\.ipify|vworld/

const TYPES = [
    { key: 'soil', mgr: 'soilManager', path: '/soil/', storage: `soilSampleLogs_${YEAR}` },                // 중복 제거
    { key: 'pesticide', mgr: 'pesticideManager', path: '/pesticide/', storage: `pesticideSampleLogs_${YEAR}` }, // 중복 제거
    { key: 'water', mgr: 'waterManager', path: '/water/', storage: `waterSampleLogs_${YEAR}` },             // 중복 제거 안 함
    { key: 'compost', mgr: 'compostManager', path: '/compost/', storage: `compostSampleLogs_${YEAR}` },     // 중복 제거 안 함
]

const legacy = () => ({ receptionNumber: '7', name: '같은농가', phoneNumber: '010-0000-0000', date: `${YEAR}-03-02` })
/** @param {import('@playwright/test').Page} page @param {string} key */
const stored = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), key)

/** @param {import('@playwright/test').Page} page @param {any} t @param {any[]} ledger */
async function open(page, t, ledger) {
    await page.route(CLOUD, r => r.abort())
    page.on('dialog', d => d.accept().catch(() => {}))
    await page.goto(t.path)
    await page.evaluate(({ k, v }) => { localStorage.clear(); localStorage.setItem(k, JSON.stringify(v)) }, { k: t.storage, v: ledger })
    await page.reload()
    await page.waitForLoadState('networkidle')
}

/** @param {import('@playwright/test').Page} page @param {any[]} data */
const importJson = (page, data) => page.setInputFiles('#loadJsonInput', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) })

for (const t of TYPES) {
    test(`${t.key}: ID 없는 옛 접수는 열 때 ID 가 저장되고, 다른 대장에서 고친 같은 접수를 추가하면 둘 다 남는다`, async ({ page }) => {
        await open(page, t, [legacy()])
        const mine = await page.evaluate((mgr) => String(/** @type {any} */ (window)[mgr].sampleLogs[0].id), t.mgr)
        expect(String((await stored(page, t.storage))[0].id)).toBe(mine) // 읽자마자 저장됐다 — 다른 창도 이 ID 를 읽는다
        const fileB = await page.evaluate((rec) => {
            const b = /** @type {any} */ (window).YearBucketMerge.assignLegacyIds([rec]) // 다른 컴퓨터의 대장 B
            Object.assign(b[0], { receptionNumber: '8', name: '고친농가' })
            return b
        }, legacy())
        expect(fileB[0].id).not.toBe(mine)
        await importJson(page, fileB)
        await expect.poll(async () => (await stored(page, t.storage)).length).toBe(2)
        const after = await stored(page, t.storage)
        expect(after.map(r => r.name).sort()).toEqual(['같은농가', '고친농가'])
        expect(new Set(after.map(r => String(r.id))).size).toBe(2)
    })

    test(`${t.key}: ID 가 같고 내용이 다른 접수를 추가하면 묻고(확인) 지금 접수를 둔다 — 같은 문서 경로 두 행이 생기지 않는다`, async ({ page }) => {
        await open(page, t, [{ ...legacy(), id: 'same-1' }])
        await importJson(page, [{ ...legacy(), id: ' same-1', name: '파일의 이름' }, { ...legacy(), id: 'new-2', receptionNumber: '9' }])
        await expect.poll(async () => (await stored(page, t.storage)).length).toBe(2)
        const after = await stored(page, t.storage)
        expect(after.filter(r => String(r.id).trim() === 'same-1').map(r => r.name)).toEqual(['같은농가'])
        expect(after.some(r => r.id === 'new-2')).toBe(true)
    })
}
