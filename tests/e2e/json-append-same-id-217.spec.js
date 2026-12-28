// @ts-check
// SAMPL-1-217: ID 없는 옛 접수는 읽을 때 메모리에서만 ID 를 받는다(저장소는 그대로).
// JSON 「추가」에서 ID 가 같고 내용이 다른 접수는 사본을 만들지 않고 들이지 않으며, 건수·접수번호를 알린다.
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
const SKIP_MSG = /1건은 같은 접수가 이미 있고 내용이 달라 불러오지 않았습니다\(접수번호 9\)/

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
    test(`${t.key}: ID 없는 옛 접수는 열어도 저장소가 그대로이고, 다른 대장에서 고친 같은 접수를 추가하면 둘 다 남는다`, async ({ page }) => {
        await open(page, t, [legacy()])
        const raw = await page.evaluate((k) => localStorage.getItem(k), t.storage)
        expect(JSON.parse(raw || '[]')[0].id).toBeUndefined() // 읽는 자리는 쓰지 않는다
        const fileB = await page.evaluate((rec) => {
            const b = /** @type {any} */ (window).YearBucketMerge.assignLegacyIds([rec]) // 다른 컴퓨터의 대장 B
            Object.assign(b[0], { receptionNumber: '8', name: '고친농가' })
            return b
        }, legacy())
        await importJson(page, fileB)
        await expect.poll(async () => (await stored(page, t.storage)).length).toBe(2)
        const after = await stored(page, t.storage)
        expect(after.map(r => r.name).sort()).toEqual(['같은농가', '고친농가'])
        expect(new Set(after.map(r => String(r.id))).size).toBe(2)
    })

    test(`${t.key}: ID 가 같고 내용이 다른 접수는 묻지 않고 들이지 않으며 접수번호를 알린다 — 같은 백업을 다시 추가해도 늘지 않는다`, async ({ page }) => {
        await open(page, t, [{ ...legacy(), id: 'same-1' }])
        const backup = [{ ...legacy(), id: ' same-1', name: '파일의 이름', receptionNumber: '9' }, { ...legacy(), id: 'new-2', receptionNumber: '10' }]
        await importJson(page, backup)
        await expect.poll(async () => (await stored(page, t.storage)).length).toBe(2)
        await expect(page.getByText(SKIP_MSG).first()).toBeVisible()
        await importJson(page, backup)
        await page.waitForTimeout(800)
        const after = await stored(page, t.storage)
        expect(after).toHaveLength(2)
        expect(after.filter(r => String(r.id).trim() === 'same-1').map(r => r.name)).toEqual(['같은농가'])
        expect(after.some(r => r.id === 'new-2')).toBe(true)
    })
}

const soilLog = (o) => Object.assign({
    id: 'a', receptionNumber: '5', date: `${YEAR}-03-01`, name: '합성농가', phoneNumber: '010-0000-0000',
    address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접', note: '',
    isComplete: false, cropsDisplay: '고추', area: '1000', subCategory: '밭', purpose: '무농약', lotAddress: '내성리 1',
    parcels: [{ id: 'pa', lotAddress: '내성리 1', isMountain: false, subLots: [], crops: [{ name: '고추', area: '1000' }], category: '밭', purpose: '무농약', note: '' }],
}, o)

test('soil: 내용 다른 같은 ID 를 추가한 뒤 원본 수정과 흙토람 결과 입력은 원본만 바꾼다', async ({ page }) => {
    const t = TYPES[0]
    await open(page, t, [soilLog({})])
    await importJson(page, [soilLog({ name: '사본농가', receptionNumber: '9' })])
    await expect(page.getByText(SKIP_MSG).first()).toBeVisible()
    expect((await stored(page, t.storage)).map(r => [r.id, r.name, r.receptionNumber])).toEqual([['a', '합성농가', '5']])

    await page.click('.nav-btn[data-view="list"]')
    await page.evaluate(() => /** @type {any} */ (window).soilManager.editSample('a'))
    await page.waitForSelector('.parcel-card', { state: 'visible' })
    await page.waitForTimeout(200)
    await page.fill('#note', '원본만 고침')
    await page.evaluate(() => /** @type {any} */ (window).soilManager.form.requestSubmit())
    await expect.poll(async () => (await stored(page, t.storage)).map(r => [r.id, r.name, r.receptionNumber, r.note]))
        .toEqual([['a', '합성농가', '5', '원본만 고침']])

    await page.evaluate((y) => localStorage.setItem('heuktoram_year', String(y)), YEAR)
    await page.goto('/heuktoram/')
    await page.waitForFunction(() => /** @type {any} */ (window).heuktoramManager?.flatRows?.length === 1, null, { timeout: 15000 })
    await page.locator('#importResultBtn').click()
    await page.locator('input[name="importerMode"][value="paste"]').check()
    await page.locator('#importerTextarea').fill('시료번호\tpH\n5\t6.5\n9\t7.1')
    await page.locator('#autoMapImporterBtn').click()
    await page.locator('#saveResultImporterBtn').click()
    const results = await page.evaluate(async (y) => {
        await /** @type {any} */ (window).heuktoramManager?._pendingLsSave
        return JSON.parse(localStorage.getItem(`soilTestResults_${y}`) || '{}')
    }, YEAR)
    const keys = Object.keys(results)
    expect(keys).toHaveLength(1)
    expect(keys[0].startsWith('a_')).toBe(true) // 원본 접수의 행 하나 — 9 는 대장에 없어 어디에도 들어가지 않는다
    expect(results[keys[0]].pH).toBe('6.5')
    expect((await stored(page, t.storage)).map(r => r.id)).toEqual(['a'])
})
