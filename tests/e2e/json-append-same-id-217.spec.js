// @ts-check
// SAMPL-1-217: ID 없는 옛 접수는 읽을 때 ID 를 받지 않는다(PR 이전과 같다 — 저장 때 붙는다).
// JSON 「추가」에서 ID 가 같고 내용이 다른 접수는 사본을 만들지 않고 들이지 않으며, 건수·접수번호를 알린다.
// ID 없는 접수는 PR 이전 그대로 추가한다(중복 제거 화면은 지금 목록에도 ID 없는 접수가 있으면 들이지 않는다).
// 합성 데이터만 쓴다. 클라우드로 나가는 길은 전부 abort 한다. ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
const { test, expect } = require('@playwright/test')
const fs = require('fs')

const YEAR = new Date().getFullYear()
const CLOUD = /firebaseio\.com|firestore\.googleapis|identitytoolkit|securetoken|juso\.go\.kr|foodsafetykorea|rda\.go\.kr|nongsaro|api\.ipify|vworld/

const TYPES = [
    { key: 'soil', mgr: 'soilManager', path: '/soil/', storage: `soilSampleLogs_${YEAR}`, dedup: true },
    { key: 'pesticide', mgr: 'pesticideManager', path: '/pesticide/', storage: `pesticideSampleLogs_${YEAR}`, dedup: true },
    { key: 'water', mgr: 'waterManager', path: '/water/', storage: `waterSampleLogs_${YEAR}`, dedup: false },
    { key: 'compost', mgr: 'compostManager', path: '/compost/', storage: `compostSampleLogs_${YEAR}`, dedup: false },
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
        expect(await page.evaluate((m) => /** @type {any} */ (window)[m].sampleLogs[0].id, t.mgr)).toBeUndefined() // 메모리에도 붙이지 않는다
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

const UNNAMED_MSG = /옛 접수\(ID 없음\)를 두 번 넣지 않도록 저장하지 않았습니다/

for (const t of TYPES) {
    // 리뷰 MAJOR 1: 내용이 같다고 ID 없는 가져온 접수를 버렸다(「0건의 데이터를 불러왔습니다」)
    test(`${t.key}: 내용이 같은 ID 없는 별개 접수를 추가하면 버리지 않는다`, async ({ page }) => {
        await open(page, t, [{ ...legacy(), id: 'a-1' }])
        const { id: _id, ...same } = await page.evaluate((m) => JSON.parse(JSON.stringify(/** @type {any} */ (window)[m].sampleLogs[0])), t.mgr)
        await importJson(page, [{ ...same, createdAt: `${YEAR}-04-01T00:00:00.000Z` }])
        await expect.poll(async () => (await stored(page, t.storage)).length).toBe(2)
        await expect(page.getByText('1건의 데이터를 불러왔습니다').first()).toBeVisible()
        expect(new Set((await stored(page, t.storage)).map(r => String(r.id))).size).toBe(2)
    })

    // 리뷰 MAJOR 2: 읽을 때 메모리에 붙인 ID 가 내보낸 파일에 들어가, 새로고침 뒤 그 파일을 추가하면 두 건이 됐다
    test(`${t.key}: ID 없는 옛 대장을 내보내고 새로고침한 뒤 그 파일을 추가 — PR 이전과 같은 ${t.dedup ? 1 : 2}건`, async ({ page }) => {
        await page.addInitScript(() => Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true })) // 다운로드로 저장
        await open(page, t, [legacy()])
        const [download] = await Promise.all([
            page.waitForEvent('download'),
            page.evaluate(() => document.getElementById('saveJsonBtn')?.click()),
        ])
        const file = JSON.parse(fs.readFileSync(await download.path(), 'utf8'))
        expect(file.data.map((/** @type {any} */ r) => r.id)).toEqual([undefined]) // 저장되지 않은 ID 가 파일로 나가지 않는다
        await page.reload()
        await page.waitForLoadState('networkidle')
        await importJson(page, file)
        await expect.poll(async () => (await stored(page, t.storage)).every(r => r.id)).toBe(true) // 가져오기의 저장이 끝났다
        expect(await stored(page, t.storage)).toHaveLength(t.dedup ? 1 : 2)
    })

    // 리뷰 MAJOR 2: 빈 연도를 미리 연 두 창이 같은 ID 없는 파일을 차례로 가져오면 두 건이 됐다
    test(`${t.key}: 빈 연도의 두 창이 같은 ID 없는 파일을 차례로 가져와도 한 건이다`, async ({ context }) => {
        const a = await context.newPage()
        await open(a, t, [])
        const b = await context.newPage()
        await b.route(CLOUD, r => r.abort())
        b.on('dialog', d => d.accept().catch(() => {}))
        await b.goto(t.path)
        await b.waitForLoadState('networkidle')
        await importJson(a, [legacy()])
        await expect.poll(async () => (await stored(a, t.storage)).length).toBe(1)
        await importJson(b, [legacy()])
        await expect(b.getByText(UNNAMED_MSG).first()).toBeVisible()
        expect(await stored(b, t.storage)).toHaveLength(1)
        await expect.poll(() => b.evaluate((m) => /** @type {any} */ (window)[m].sampleLogs.length, t.mgr)).toBe(1) // 다시 읽어 앞 창의 접수가 보인다
        await expect(b.getByText('1건의 데이터를 불러왔습니다')).toHaveCount(0)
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
