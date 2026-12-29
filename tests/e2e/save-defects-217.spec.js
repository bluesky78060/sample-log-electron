// @ts-check
// SAMPL-1-217: (1) 저장이 실패하면 성공 안내·입력 비우기를 하지 않는다
//              (2) 같은 컴퓨터의 다른 창이 저장한 접수를 이 창의 옛 목록으로 덮어쓰지 않는다
//              (3) 퇴비 통계 — 예전 표기(가축분액비·닭/오리)도 지금 표기와 같은 막대로 센다
//
// 합성 데이터만 쓴다. 클라우드로 나가는 길은 전부 abort 한다. 두 창은 같은 브라우저 컨텍스트의 두 페이지다(localStorage 공유).
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
const { test, expect } = require('@playwright/test');

const YEAR = String(new Date().getFullYear());
const CLOUD = /firebaseio\.com|firestore\.googleapis|identitytoolkit|securetoken|juso\.go\.kr|foodsafetykorea|rda\.go\.kr|nongsaro|api\.ipify|vworld/;

const base = { date: `${YEAR}-03-02`, name: '합성농가', phoneNumber: '010-0000-0000', isComplete: false,
    createdAt: `${YEAR}-03-02T00:00:00.000Z`, updatedAt: `${YEAR}-03-02T00:00:00.000Z` };
const TYPES = [
    { key: 'soil', path: '/soil/', mgr: 'soilManager', storage: 'soilSampleLogs',
        rec: (n) => ({ ...base, id: `s-${n}`, receptionNumber: String(n), landClass1: '농가의뢰', address: '경북 봉화군 봉화읍 내성리',
            parcels: [], cropsDisplay: '고추', area: '1000', subCategory: '밭', purpose: '무농약' }) },
    { key: 'water', path: '/water/', mgr: 'waterManager', storage: 'waterSampleLogs',
        rec: (n) => ({ ...base, id: `w-${n}`, receptionNumber: String(n), purpose: '농업용수' }) },
    { key: 'compost', path: '/compost/', mgr: 'compostManager', storage: 'compostSampleLogs',
        rec: (n) => ({ ...base, id: `c-${n}`, receptionNumber: String(n), sampleType: '가축분퇴비', animalType: '소' }) },
    { key: 'heavy-metal', path: '/heavy-metal/', mgr: 'heavyMetalManager', storage: 'heavyMetalSampleLogs',
        rec: (n) => ({ ...base, id: `h-${n}`, receptionNumber: String(n) }) },
    { key: 'pesticide', path: '/pesticide/', mgr: 'pesticideManager', storage: 'pesticideSampleLogs',
        rec: (n) => ({ ...base, id: `p-${n}`, receptionNumber: String(n) }) },
];

/** 한 컨텍스트에 시드를 한 번만 넣는다 — 둘째 창이 첫째 창의 저장을 덮지 않게 */
async function seedContext(context, key, logs) {
    await context.route(CLOUD, (r) => r.abort());
    await context.addInitScript(({ k, l }) => {
        try {
            if (!localStorage.getItem('__seeded')) {
                localStorage.setItem(k, JSON.stringify(l));
                localStorage.setItem('__seeded', '1');
            }
        } catch (e) { /* noop */ }
    }, { k: key, l: logs });
}

/** @param {import('@playwright/test').Page} page */
async function openWindow(page, t) {
    page.on('dialog', (d) => d.accept().catch(() => {}));
    await page.goto(t.path);
    await page.waitForFunction((m) => !!(/** @type {any} */ (window))[m]?.selectedYear, t.mgr);
    await page.waitForLoadState('networkidle');
}

const stored = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), key);
const toast = (page, text) => page.locator('[class*="toast"]').filter({ hasText: text });

/** 저장소의 시료 버킷 쓰기만 용량 초과로 실패시킨다 */
async function failBucketWrites(page, prefix) {
    await page.evaluate((p) => {
        const orig = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
            if (String(k).startsWith(p)) throw new DOMException('quota', 'QuotaExceededError');
            return orig.call(this, k, v);
        };
    }, prefix);
}

for (const t of TYPES) {
    test.describe(`${t.key} — 목록 저장 (SAMPL-1-217)`, () => {
        const KEY = `${t.storage}_${YEAR}`;

        test('다른 창이 지우고 새로 저장한 것을 이 창의 삭제가 덮어쓰지 않는다', async ({ context }) => {
            await seedContext(context, KEY, [t.rec(1), t.rec(2)]);
            const a = await context.newPage();
            await openWindow(a, t);
            const b = await context.newPage();
            await openWindow(b, t);

            // 다른 창: 2 를 지우고 8 을 저장
            await b.evaluate(({ m, id }) => window[m].deleteSample(id, '2'), { m: t.mgr, id: t.rec(2).id });
            await b.evaluate(({ m, r }) => { window[m].sampleLogs.push(r); return window[m].saveLogs(); }, { m: t.mgr, r: t.rec(8) });
            expect((await stored(b, KEY)).map(r => r.receptionNumber).sort()).toEqual(['1', '8']);

            // 이 창(2 와 8 을 모르는 옛 목록): 1 을 지운다
            await a.evaluate(({ m, id }) => window[m].deleteSample(id, '1'), { m: t.mgr, id: t.rec(1).id });
            expect((await stored(a, KEY)).map(r => r.receptionNumber)).toEqual(['8']);
            expect(await a.evaluate((m) => window[m].sampleLogs.map(l => l.receptionNumber), t.mgr)).toEqual(['8']);
        });

        test('삭제가 저장되지 않으면 성공 안내 없이 목록에 남는다', async ({ context }) => {
            await seedContext(context, KEY, [t.rec(1), t.rec(2)]);
            const a = await context.newPage();
            await openWindow(a, t);
            await failBucketWrites(a, t.storage);
            await a.evaluate(({ m, id }) => window[m].deleteSample(id, '1'), { m: t.mgr, id: t.rec(1).id });
            await expect(toast(a, '저장 공간이 부족').first()).toBeVisible();
            await expect(toast(a, '삭제되었습니다')).toHaveCount(0);
            expect(await a.evaluate((m) => window[m].sampleLogs.map(l => l.receptionNumber).sort(), t.mgr)).toEqual(['1', '2']);
            expect((await stored(a, KEY)).map(r => r.receptionNumber).sort()).toEqual(['1', '2']);
        });
    });
}

test.describe('퇴비 1건 접수 — 화면에서 (SAMPL-1-217)', () => {
    const KEY = `compostSampleLogs_${YEAR}`;
    const seed = Array.from({ length: 7 }, (_, i) => TYPES[2].rec(i + 1));

    async function fillAndSubmit(page, number) {
        await page.fill('#receptionNumber', number);
        await page.fill('#farmName', '합성축산');
        await page.fill('#name', '김가상');
        await page.fill('#phoneNumber', '010-0000-1111');
        await page.fill('#farmAddressFull', '봉화군 가상리 1');
        await page.fill('#farmArea', '2000');
        await page.locator('.animal-type-options label.checkbox-card').filter({ hasText: '돼지' }).click();
        await page.click('#navSubmitBtn');
    }

    test('재현: 다른 창이 8번 저장 → 이 창에서 접수 → 8번이 남는다', async ({ context }) => {
        await seedContext(context, KEY, seed);
        const a = await context.newPage();
        await openWindow(a, TYPES[2]);
        const b = await context.newPage();
        await openWindow(b, TYPES[2]);

        await fillAndSubmit(b, '8');
        await expect(b.locator('#registrationResultModal')).toBeVisible();

        await fillAndSubmit(a, '9');
        await expect(a.locator('#registrationResultModal')).toBeVisible();
        const nums = (await stored(a, KEY)).map(r => r.receptionNumber).sort((x, y) => Number(x) - Number(y));
        expect(nums).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9']);
        await expect(toast(a, '다른 창에서 저장된 접수 1건').first()).toBeVisible();
    });

    test('같은 번호를 두 창이 따로 접수해도 둘 다 남기고 번호가 겹친다고 알린다', async ({ context }) => {
        await seedContext(context, KEY, seed);
        const a = await context.newPage();
        await openWindow(a, TYPES[2]);
        const b = await context.newPage();
        await openWindow(b, TYPES[2]);
        await fillAndSubmit(b, '8');
        await expect(b.locator('#registrationResultModal')).toBeVisible();
        await fillAndSubmit(a, '8');
        await expect(a.locator('#registrationResultModal')).toBeVisible();
        expect((await stored(a, KEY)).filter(r => r.receptionNumber === '8')).toHaveLength(2);
        await expect(toast(a, '접수번호가 겹칩니다: 8번').first()).toBeVisible();
    });

    test('다른 창이 고친 접수를 이 창의 완료 표시가 옛 값으로 되돌리지 않는다', async ({ context }) => {
        await seedContext(context, KEY, seed);
        const a = await context.newPage();
        await openWindow(a, TYPES[2]);
        const b = await context.newPage();
        await openWindow(b, TYPES[2]);
        await b.evaluate(() => {
            const m = window.compostManager;
            m.sampleLogs.find(l => l.id === 'c-1').farmName = '다른창이고침';
            return m.saveLogs();
        });
        await a.evaluate(() => window.compostManager.toggleComplete('c-2'));
        const rows = await stored(a, KEY);
        expect(rows.find(r => r.id === 'c-1').farmName).toBe('다른창이고침');
        expect(rows.find(r => r.id === 'c-2').isComplete).toBe(true);
    });

    test('같은 접수를 두 창이 고치면 덮어쓰지 않고 알린다', async ({ context }) => {
        await seedContext(context, KEY, seed);
        const a = await context.newPage();
        await openWindow(a, TYPES[2]);
        const b = await context.newPage();
        await openWindow(b, TYPES[2]);
        await b.evaluate(() => window.compostManager.toggleComplete('c-1'));
        await a.evaluate(() => window.compostManager.updateMaturity('c-1', '부숙완료'));
        await expect(toast(a, '덮어쓰지 않도록').first()).toBeVisible();
        const row = (await stored(a, KEY)).find(r => r.id === 'c-1');
        expect(row.isComplete).toBe(true);
        expect(row.maturity).toBeUndefined();
        // 다시 읽었다 — 이 창에도 다른 창의 완료 표시가 보인다
        await expect.poll(() => a.evaluate(() => window.compostManager.sampleLogs.find(l => l.id === 'c-1').isComplete)).toBe(true);
    });

    test('저장이 실패하면 성공 안내·결과 창 없이 입력이 남는다', async ({ context }) => {
        await seedContext(context, KEY, seed);
        const a = await context.newPage();
        await openWindow(a, TYPES[2]);
        await failBucketWrites(a, 'compostSampleLogs');
        await fillAndSubmit(a, '8');
        await expect(toast(a, '저장 공간이 부족').first()).toBeVisible();
        await expect(toast(a, '시료가 등록되었습니다')).toHaveCount(0);
        await expect(a.locator('#registrationResultModal')).toBeHidden();
        await expect(a.locator('#farmName')).toHaveValue('합성축산');
        await expect(a.locator('#receptionNumber')).toHaveValue('8');
        expect(await a.evaluate(() => window.compostManager.sampleLogs.length)).toBe(7);
    });

    test('우편 발송일 일괄 입력이 저장되지 않으면 창을 닫지 않고 성공 안내도 없다', async ({ context }) => {
        await seedContext(context, KEY, seed);
        const a = await context.newPage();
        await openWindow(a, TYPES[2]);
        await a.click('.nav-btn[data-view="list"]');
        await a.locator('.row-checkbox').first().check();
        await a.click('#btnBulkMailDate');
        await expect(a.locator('#mailDateModal')).toBeVisible();
        await failBucketWrites(a, 'compostSampleLogs');
        await a.click('#confirmMailDateBtn');
        await expect(toast(a, '저장 공간이 부족').first()).toBeVisible();
        await expect(toast(a, '발송일자가 입력되었습니다')).toHaveCount(0);
        await expect(a.locator('#mailDateModal')).toBeVisible();
        expect(await a.evaluate(() => window.compostManager.sampleLogs.some(l => l.mailDate))).toBe(false);
    });
});

test.describe('퇴비 통계 — 저장값과 예전 표기를 합쳐 센다 (SAMPL-1-217)', () => {
    test('가축분뇨발효액·가축분액비는 한 막대, 닭·오리 등·닭/오리도 한 막대', async ({ context }) => {
        const KEY = `compostSampleLogs_${YEAR}`;
        const r = TYPES[2].rec;
        const seed = [
            { ...r(1), sampleType: '가축분퇴비', animalType: '소' },
            { ...r(2), sampleType: '가축분뇨발효액', animalType: '닭·오리 등' },
            { ...r(3), sampleType: '가축분액비', animalType: '닭/오리' },
        ];
        await seedContext(context, KEY, seed);
        const a = await context.newPage();
        await openWindow(a, TYPES[2]);
        await a.click('.nav-btn[data-view="list"]');
        await a.click('#statsBtn');
        const bars = async (id) => a.locator(`#${id} .stat-bar-item`).evaluateAll(items =>
            items.map(i => [i.querySelector('.stat-bar-label')?.textContent, i.querySelector('.stat-bar-value-outside')?.textContent]));
        const types = await bars('statsByCompostType');
        expect(types).toEqual(expect.arrayContaining([['💧 가축분뇨발효액', '2'], ['🐄 가축분퇴비', '1']]));
        expect(types).toHaveLength(2);
        const animals = await bars('statsByAnimalType');
        expect(animals).toEqual(expect.arrayContaining([['🐔 닭·오리 등', '2'], ['🐄 소', '1']]));
        expect(animals.some(([label]) => String(label).includes('닭/오리'))).toBe(false);
        // 저장값은 바꾸지 않는다
        expect((await stored(a, KEY)).map(l => l.sampleType)).toEqual(['가축분퇴비', '가축분뇨발효액', '가축분액비']);
    });
});

test('토양 — 주소 검증을 기다리는 사이 연도를 바꾸면 옛 연도 접수를 새 연도 클라우드·대장에 올리지 않는다', async ({ context }) => {
    const PREV = String(Number(YEAR) - 1);
    await context.route(CLOUD, (r) => r.abort());
    await context.addInitScript(({ y, p }) => {
        if (!localStorage.getItem('__seeded')) {
            localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify([{ id: 's-1', receptionNumber: '1', name: '합성농가', date: `${y}-03-02`,
                landClass1: '농가의뢰', parcels: [], lotAddress: '경북 봉화군 봉화읍 내성리 1', isComplete: false }]));
            localStorage.setItem(`soilSampleLogs_${p}`, JSON.stringify([{ id: 's-9', receptionNumber: '9', name: '작년농가', date: `${p}-03-02`,
                landClass1: '농가의뢰', parcels: [], isComplete: false }]));
            localStorage.setItem('__seeded', '1');
        }
    }, { y: YEAR, p: PREV });
    const a = await context.newPage();
    await openWindow(a, TYPES[0]);
    await a.evaluate(() => {
        const m = /** @type {any} */ (window).soilManager;
        const w = /** @type {any} */ (window);
        w.__saves = [];
        w.firestoreDb = { isEnabled: () => true, save: async (type, year, id) => { w.__saves.push([type, year, id]); return true; } };
        m.validateParcelAddress = () => new Promise((r) => { w.__release = () => r(true); });
        w.__validating = m.validateAndMarkLogs(m.sampleLogs.slice());
    });
    await a.evaluate(async (p) => {
        const m = /** @type {any} */ (window).soilManager;
        m.syncYearSelects(p);
        await m.loadYearData(p);
    }, PREV);
    await a.evaluate(async () => { const w = /** @type {any} */ (window); w.__release(); await w.__validating; });
    expect(await a.evaluate(() => /** @type {any} */ (window).__saves)).toEqual([]);
    expect((await stored(a, `soilSampleLogs_${PREV}`)).map(r => r.id)).toEqual(['s-9']);
    expect((await stored(a, `soilSampleLogs_${YEAR}`)).map(r => r.id)).toEqual(['s-1']);
});
