// @ts-check
// SAMPL-1-225 — 접수 5개 화면이 항상 올해로 열리고, 접수일자 해가 다르면 확인하고, 새벽에도 「오늘」이 오늘이다.
// 이 spec 은 자기 시계를 직접 건다(TEST_NOW 와 무관) — 그래서 fixtures 가 아니라 @playwright/test 를 쓴다.
const { test, expect } = require('@playwright/test')

test.use({ timezoneId: 'Asia/Seoul' })

const TYPES = [
    { type: 'soil', key: 'soilSampleLogs', mgr: 'soilManager' },
    { type: 'water', key: 'waterSampleLogs', mgr: 'waterManager' },
    { type: 'compost', key: 'compostSampleLogs', mgr: 'compostManager' },
    { type: 'heavy-metal', key: 'heavyMetalSampleLogs', mgr: 'heavyMetalManager' },
    { type: 'pesticide', key: 'pesticideSampleLogs', mgr: 'pesticideManager' },
]

const rec = (year, n, extra = {}) => ({ id: `syn-${year}-${n}`, receptionNumber: String(n), date: `${year}-06-1${n}`, name: `합성${n}`, ...extra })

/**
 * 시계를 걸고 시드를 넣은 뒤 화면을 연다.
 * @param {import('@playwright/test').Page} page
 * @param {{ now: string, type: string, key: string, mgr: string, years?: number[] }} o
 */
async function open(page, { now, type, key, mgr, years = [] }) {
    await page.clock.install({ time: new Date(now) })
    await page.addInitScript(([k, ys]) => {
        if (sessionStorage.getItem('__seeded')) return
        sessionStorage.setItem('__seeded', '1')
        for (const y of ys) {
            localStorage.setItem(`${k}_${y}`, JSON.stringify([1, 2, 3].map(n =>
                ({ id: `syn-${y}-${n}`, receptionNumber: String(n), date: `${y}-06-1${n}`, name: `합성${n}` }))))
        }
    }, [key, years])
    await page.goto(`/${type}/`)
    await page.waitForFunction(m => !!(/** @type {any} */ (window))[m]?.sampleLogs && !!(/** @type {HTMLInputElement | null} */ (document.getElementById('receptionNumber')))?.value, mgr)
}

const read = (page, id) => page.evaluate(i => /** @type {HTMLInputElement} */ (document.getElementById(i)).value, id)
const stored = (page, key) => page.evaluate(k => Object.fromEntries(Object.keys(localStorage)
    .filter(x => x.startsWith(k + '_')).map(x => [x, JSON.parse(localStorage[x]).map(r => `${r.receptionNumber}|${r.date}|${r.name}`)])), key)

/** 퇴비·수질 접수 폼을 채운다 (둘 다 접수일자를 접수 뒤에도 그대로 둔다) */
async function fill(page, type) {
    await page.fill('#name', '합성접수자')
    await page.fill('#phoneNumber', '010-0000-0000')
    if (type === 'compost') {
        await page.selectOption('#applicantType', { index: 1 })
        await page.locator('label.checkbox-card').first().click()
    } else {
        await page.evaluate(() => { /** @type {HTMLInputElement} */ (document.getElementById('receptionMethod')).value = '방문' })
        await page.selectOption('#applicantType', { index: 1 })
        await page.selectOption('#sampleName', { index: 1 })
        await page.fill('#sampleCount', '1')
        await page.evaluate(() => document.querySelectorAll('[name="samplingLocations[]"]').forEach(e => {
            const i = /** @type {HTMLInputElement} */ (e)
            if (!i.value) i.value = '합성장소'
        }))
    }
}

const submit = (page) => page.evaluate(() => /** @type {HTMLFormElement} */ (document.querySelector('form')).requestSubmit())

test.describe('올해가 기본 연도 (1월 2일, 올해 자료 없음)', () => {
    for (const t of TYPES) {
        test(`${t.type}: 작년 자료만 있어도 2027 대장 · 번호 1 · 날짜 2027-01-02`, async ({ page }) => {
            await open(page, { ...t, now: '2027-01-02T10:00:00+09:00', years: [2026] })
            expect(await read(page, 'yearSelect')).toBe('2027')
            expect(await read(page, 'receptionNumber')).toBe('1')
            expect(await read(page, 'date')).toBe('2027-01-02')
        })

        test(`${t.type}: 올해 자료가 있으면 올해 번호를 잇는다`, async ({ page }) => {
            await open(page, { ...t, now: '2027-01-02T10:00:00+09:00', years: [2026, 2027] })
            expect(await read(page, 'yearSelect')).toBe('2027')
            expect(await read(page, 'receptionNumber')).toBe('4')
        })
    }

    for (const t of TYPES.filter(x => x.type === 'compost' || x.type === 'water')) {
        test(`${t.type}: 접수하면 2027 대장에 번호 1로 들어가고 2026 대장은 그대로다 (확인창 없음)`, async ({ page }) => {
            page.on('dialog', async d => { throw new Error(`확인창이 뜨면 안 된다: ${d.message()}`) })
            await open(page, { ...t, now: '2027-01-02T10:00:00+09:00', years: [2026] })
            await fill(page, t.type)
            await submit(page)
            await expect.poll(() => stored(page, t.key)).toHaveProperty(`${t.key}_2027`)
            const s = await stored(page, t.key)
            expect(s[`${t.key}_2027`]).toEqual(['1|2027-01-02|합성접수자'])
            expect(s[`${t.key}_2026`]).toHaveLength(3)
        })
    }
})

test.describe('접수일자 해 확인', () => {
    for (const t of TYPES.filter(x => x.type === 'compost' || x.type === 'water')) {
        test(`${t.type}: 작년 대장을 연 채 올해 날짜로 접수 — 취소하면 저장도 입력 변화도 없고, 확인하면 저장된다`, async ({ page }) => {
            await open(page, { ...t, now: '2027-01-02T10:00:00+09:00', years: [2026] })
            await page.selectOption('#yearSelect', '2026')
            await expect.poll(() => read(page, 'receptionNumber')).toBe('4')
            await fill(page, t.type)

            const messages = []
            page.once('dialog', async d => { messages.push(d.message()); await d.dismiss() })
            await submit(page)
            await expect.poll(() => messages.length).toBe(1)
            expect(messages[0]).toContain('2027-01-02')
            expect(messages[0]).toContain('2026년 대장')
            // 취소: 저장 없음, 입력 그대로
            expect((await stored(page, t.key))[`${t.key}_2026`]).toHaveLength(3)
            expect(await read(page, 'name')).toBe('합성접수자')
            expect(await read(page, 'date')).toBe('2027-01-02')
            expect(await read(page, 'yearSelect')).toBe('2026')

            page.once('dialog', async d => { messages.push(d.message()); await d.accept() })
            await submit(page)
            await expect.poll(async () => (await stored(page, t.key))[`${t.key}_2026`]?.length).toBe(4)
            expect(messages).toHaveLength(2)
            expect((await stored(page, t.key))[`${t.key}_2026`][3]).toBe('4|2027-01-02|합성접수자')
        })
    }

    test('compost: 12/31 에 켜 둔 채 해가 바뀌면(날짜 12/31·대장 2026, 오늘 2027) 확인창이 뜨고, 취소하면 저장되지 않는다', async ({ page }) => {
        const t = TYPES[2]
        await open(page, { ...t, now: '2026-12-31T23:50:00+09:00', years: [2026] })
        expect(await read(page, 'date')).toBe('2026-12-31')
        await page.clock.fastForward('20:00') // 2027-01-01 00:10
        await fill(page, 'compost')
        const messages = []
        page.once('dialog', async d => { messages.push(d.message()); await d.dismiss() })
        await submit(page)
        await expect.poll(() => messages.length).toBe(1)
        expect(messages[0]).toContain('올해(2027년)가 아닙니다')
        expect((await stored(page, t.key))[`${t.key}_2026`]).toHaveLength(3)
        expect(await read(page, 'name')).toBe('합성접수자')
    })

    test('compost: 옛 해 접수의 이름만 고치면(접수일자 그대로) 묻지 않고, 접수일자를 올해로 바꾸면 묻는다', async ({ page }) => {
        const t = TYPES[2]
        await open(page, { ...t, now: '2027-01-02T10:00:00+09:00', years: [2026] })
        await page.selectOption('#yearSelect', '2026')
        await page.click('.nav-btn[data-view="list"]')
        await page.locator('.btn-edit').first().click()
        await expect(page.locator('#formView')).toHaveClass(/active/)

        const messages = []
        page.on('dialog', async d => { messages.push(d.message()); await d.dismiss() })
        await fill(page, 'compost') // 시드가 최소 필드뿐이라 필수 칸을 채운다
        await page.fill('#name', '이름만수정')
        await submit(page)
        await expect.poll(async () => (await stored(page, t.key))[`${t.key}_2026`].some(x => x.endsWith('|이름만수정'))).toBe(true)
        expect(messages).toHaveLength(0)

        // 저장 뒤 폼이 닫혔다 — 다시 수정으로 들어가 접수일자를 바꾼다
        await page.click('.nav-btn[data-view="list"]')
        await page.locator('.btn-edit').first().click()
        await expect(page.locator('#formView')).toHaveClass(/active/)
        await fill(page, 'compost')
        await page.fill('#date', '2027-01-03')
        await submit(page)
        await expect.poll(() => messages.length).toBe(1)
        expect(messages[0]).toContain('2027-01-03')
    })
})

test.describe('자정 직후(한국 시간 새벽)에도 「오늘」은 오늘이다', () => {
    for (const t of TYPES) {
        test(`${t.type}: 2027-01-01 00:30 — 접수일자 · 가져오기 일자가 2027-01-01`, async ({ page }) => {
            await open(page, { ...t, now: '2027-01-01T00:30:00+09:00' })
            expect(await read(page, 'date')).toBe('2027-01-01')
            expect(await read(page, 'importDate')).toBe('2027-01-01')
        })
    }

    test('heavy-metal: 채취일자 기본값도 2027-01-01 (열 때·접수 뒤 초기화 때)', async ({ page }) => {
        await open(page, { ...TYPES[3], now: '2027-01-01T00:30:00+09:00' })
        expect(await read(page, 'samplingDate')).toBe('2027-01-01')
        await page.evaluate(() => { /** @type {HTMLInputElement} */ (document.getElementById('samplingDate')).value = '' })
        await page.evaluate(() => /** @type {any} */ (window).heavyMetalManager.resetForm())
        expect(await read(page, 'samplingDate')).toBe('2027-01-01')
    })

    test('soil·heavy-metal·pesticide: 접수 뒤 폼 초기화의 접수일자도 2027-01-01', async ({ page }) => {
        for (const t of [TYPES[0], TYPES[3], TYPES[4]]) {
            await open(page, { ...t, now: '2027-01-01T00:30:00+09:00' })
            await page.evaluate(m => { /** @type {any} */ (window)[m].resetForm() }, t.mgr)
            expect(await read(page, 'date')).toBe('2027-01-01')
        }
    })

    for (const t of TYPES) {
        test(`${t.type}: 우편발송일자 입력창의 기본값이 2027-01-01`, async ({ page }) => {
            await open(page, { ...t, now: '2027-01-01T00:30:00+09:00' })
            await page.evaluate(([m, k]) => {
                const w = /** @type {any} */ (window)
                const log = { id: 'syn-1', receptionNumber: '1', date: '2027-01-01', name: '합성', parcels: [], analysisItems: [], testItems: '', samplingLocations: [] }
                w[m].sampleLogs = [log]
                w[m].filterAndRenderLogs?.()
            }, [t.mgr, t.key])
            await page.click('.nav-btn[data-view="list"]')
            await page.locator('.row-checkbox').first().check()
            await page.click('#btnBulkMailDate')
            expect(await read(page, 'mailDateInput')).toBe('2027-01-01')
        })
    }
})

test.describe('통계 창 제목은 보고 있는 연도', () => {
    const WITH_STATS = ['soil', 'compost', 'pesticide', 'heavy-metal']
    for (const t of TYPES.filter(x => WITH_STATS.includes(x.type))) {
        test(`${t.type}: 2027년 1월에 2026 대장을 보면 「2026년 1월 ~ 12월」`, async ({ page }) => {
            await open(page, { ...t, now: '2027-01-02T10:00:00+09:00', years: [2026] })
            await page.selectOption('#yearSelect', '2026')
            await expect.poll(() => read(page, 'receptionNumber')).toBe('4')
            await page.evaluate(([m, type]) => {
                const w = /** @type {any} */ (window)
                const fn = { soil: 'openStatisticsModal', compost: 'showStatistics', pesticide: 'openStatisticsModal', 'heavy-metal': 'updateStatistics' }[type]
                w[m][fn]()
            }, [t.mgr, t.type])
            await expect(page.locator('#statsMonthRange')).toHaveText('2026년 1월 ~ 12월')
        })
    }
})
