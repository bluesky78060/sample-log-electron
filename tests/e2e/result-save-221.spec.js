// @ts-check
// SAMPL-1-221: 분석결과 저장소({type}TestResults_{year})를 못 쓰면 성공 안내·창 닫기·클라우드 반영을 하지 않는다.
// 결과는 썼는데 접수를 못 쓰면 그 결과 한 건을 되돌려 한쪽만 저장된 채 남기지 않는다.
//
// 합성 데이터만 쓴다. 클라우드로 나가는 길은 전부 abort 한다.
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
const { test, expect } = require('@playwright/test');

const YEAR = String(new Date().getFullYear());
const CLOUD = /firebaseio\.com|firestore\.googleapis|identitytoolkit|securetoken|juso\.go\.kr|foodsafetykorea|rda\.go\.kr|nongsaro|api\.ipify|vworld/;
const base = { date: `${YEAR}-03-02`, name: '합성농가', phoneNumber: '010-0000-0000', isComplete: false,
    createdAt: `${YEAR}-03-02T00:00:00.000Z`, updatedAt: `${YEAR}-03-02T00:00:00.000Z` };

/** @param {import('@playwright/test').BrowserContext} context @param {Record<string, any>} items */
async function seed(context, items) {
    await context.route(CLOUD, (r) => r.abort());
    await context.addInitScript((it) => {
        if (localStorage.getItem('__seeded')) return;
        for (const [k, v] of Object.entries(it)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
        localStorage.setItem('__seeded', '1');
    }, items);
}

/** @param {import('@playwright/test').Page} page @param {string} prefix 이 접두의 키 쓰기만 용량 초과로 실패시킨다 */
async function failWrites(page, prefix) {
    await page.evaluate((p) => {
        const orig = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
            if (String(k).startsWith(p)) throw new DOMException('quota', 'QuotaExceededError');
            return orig.call(this, k, v);
        };
    }, prefix);
}

const read = (page, key, fallback = '{}') => page.evaluate(([k, f]) => JSON.parse(localStorage.getItem(k) || f), [key, fallback]);
const toast = (page, text) => page.locator('[class*="toast"]').filter({ hasText: text });

/** @param {import('@playwright/test').Page} page @param {string} path @param {string} mgr */
async function open(page, path, mgr) {
    page.on('dialog', (d) => d.accept().catch(() => {}));
    await page.goto(path);
    await page.waitForFunction((m) => !!(/** @type {any} */ (window))[m]?.selectedYear, mgr);
    await page.waitForLoadState('networkidle');
}

// 접수 화면의 분석결과 입력 창 4종
const MODALS = [
    { key: 'water', path: '/water/', mgr: 'waterManager', logs: 'waterSampleLogs', results: 'waterTestResults',
        log: { ...base, id: 'w-1', receptionNumber: '1', purpose: '농업용수' },
        resultKey: 'w-1_0',
        // 농업용수는 총대장균군 입력 대상이 아니다 — 저장값은 보존돼야 한다 (SAMPL-1-218)
        prev: { testDate: `${YEAR}-03-03`, pH: '6.1', totalColiform: '7', judgment: '' },
        openFn: 'openAnalysisModal', modal: '#analysisResultModal', save: '#saveAnalysisBtn',
        fill: async (page) => {
            await page.fill('#af_pH', '7.2');
            await page.evaluate(() => { const r = /** @type {HTMLInputElement} */ (document.querySelector('input[name="analysisJudgment"][value="pass"]')); r.checked = true; });
        },
        input: '#af_pH' },
    { key: 'heavy-metal', path: '/heavy-metal/', mgr: 'heavyMetalManager', logs: 'heavyMetalSampleLogs', results: 'heavyMetalTestResults',
        log: { ...base, id: 'h-1', receptionNumber: '1' }, resultKey: 'h-1', prev: undefined,
        openFn: 'openHeavyMetalAnalysisModal', modal: '#heavyMetalAnalysisModal', save: '#saveHeavyMetalAnalysisBtn',
        fill: async (page) => { await page.fill('#hmTestDate', `${YEAR}-03-04`).catch(() => {}); },
        input: null },
    { key: 'compost', path: '/compost/', mgr: 'compostManager', logs: 'compostSampleLogs', results: 'compostTestResults',
        log: { ...base, id: 'c-1', receptionNumber: '1', sampleType: '가축분퇴비', animalType: '소' }, resultKey: 'c-1',
        prev: { id: 'c-1', testDate: `${YEAR}-03-03`, judgment: 'pass', animalType: '소' },
        openFn: 'openCompostAnalysisModal', modal: '#compostAnalysisModal', save: '#saveCompostAnalysisBtn',
        fill: async () => {}, input: null },
    { key: 'pesticide', path: '/pesticide/', mgr: 'pesticideManager', logs: 'pesticideSampleLogs', results: 'pesticideTestResults',
        log: { ...base, id: 'p-1', receptionNumber: '1' }, resultKey: 'p-1', prev: undefined,
        openFn: 'openPesticideAnalysisModal', modal: '#pesticideAnalysisModal', save: '#savePesticideAnalysisBtn',
        fill: async () => {}, input: null },
];

for (const t of MODALS) {
    test.describe(`${t.key} — 분석결과 입력 창 (SAMPL-1-221)`, () => {
        const LOGS = `${t.logs}_${YEAR}`;
        const RESULTS = `${t.results}_${YEAR}`;
        const seedItems = () => ({ [LOGS]: [t.log], ...(t.prev ? { [RESULTS]: { [t.resultKey]: t.prev } } : {}) });

        async function openModal(page) {
            await page.evaluate(({ m, fn, id }) => (/** @type {any} */ (window))[m][fn](id), { m: t.mgr, fn: t.openFn, id: t.log.id });
            await expect(page.locator(t.modal)).toBeVisible();
            await t.fill(page);
        }

        test('결과 저장소를 못 쓰면 성공 안내 없이 창과 입력이 남고 클라우드에 올리지 않는다', async ({ context }) => {
            await seed(context, seedItems());
            const page = await context.newPage();
            await open(page, t.path, t.mgr);
            await openModal(page);
            await page.evaluate(() => {
                const w = /** @type {any} */ (window);
                w.__cloudCalls = 0;
                w.firestoreDb = { ...(w.firestoreDb || {}), isEnabled: () => true, batchSave: async () => { w.__cloudCalls++; } };
            });
            await failWrites(page, t.results);
            await page.click(t.save);

            await expect(toast(page, '분석결과를 저장하지 못했습니다').first()).toBeVisible();
            await expect(toast(page, '분석결과가 저장되었습니다')).toHaveCount(0);
            await expect(page.locator(t.modal)).toBeVisible();
            if (t.input) await expect(page.locator(t.input)).toHaveValue('7.2');
            expect(await page.evaluate(() => /** @type {any} */ (window).__cloudCalls)).toBe(0);
            expect(await read(page, RESULTS)).toEqual(t.prev ? { [t.resultKey]: t.prev } : {});
            expect((await read(page, LOGS, '[]'))[0].testResult).toBeUndefined();
        });

        test('결과는 썼는데 접수를 못 쓰면 그 결과를 되돌리고 창을 닫지 않는다', async ({ context }) => {
            await seed(context, seedItems());
            const page = await context.newPage();
            await open(page, t.path, t.mgr);
            await openModal(page);
            await failWrites(page, t.logs);
            await page.click(t.save);

            await expect(toast(page, '저장 공간이 부족해 저장하지 못했습니다').first()).toBeVisible();
            await expect(toast(page, '분석결과가 저장되었습니다')).toHaveCount(0);
            await expect(page.locator(t.modal)).toBeVisible();
            // 한쪽만 남지 않는다 — 결과는 넣기 전 그대로(대상이 아닌 항목의 저장값 포함), 접수도 그대로
            expect(await read(page, RESULTS)).toEqual(t.prev ? { [t.resultKey]: t.prev } : {});
            expect((await read(page, LOGS, '[]'))[0].testResult).toBeUndefined();
            expect(await page.evaluate((m) => window[m].sampleLogs[0].testResult, t.mgr)).toBeUndefined();
        });

        test('접수를 못 쓴 사이 다른 창이 같은 결과를 저장했으면 되돌리지 않고 알린다', async ({ context }) => {
            await seed(context, seedItems());
            const page = await context.newPage();
            await open(page, t.path, t.mgr);
            await openModal(page);
            const theirs = { testDate: `${YEAR}-03-09`, judgment: 'fail', by: 'other-window' };
            // 이 창의 결과 쓰기 뒤·되돌리기 전에 다른 창이 같은 키를 저장한 것처럼 끼워 넣고, 이 창의 접수 쓰기는 실패시킨다
            await page.evaluate(({ logs, results, rk, v }) => {
                const orig = Storage.prototype.setItem;
                Storage.prototype.setItem = function (k, val) {
                    if (String(k).startsWith(logs)) {
                        const key = Object.keys(localStorage).find(x => x.startsWith(results)) || results;
                        const map = JSON.parse(localStorage.getItem(key) || '{}');
                        map[rk] = v;
                        orig.call(this, key, JSON.stringify(map));
                        throw new DOMException('quota', 'QuotaExceededError');
                    }
                    return orig.call(this, k, val);
                };
            }, { logs: t.logs, results: t.results, rk: t.resultKey, v: theirs });
            await page.click(t.save);

            await expect(toast(page, '그 사이 다른 창이 이 분석결과를 저장해').first()).toBeVisible();
            await expect(toast(page, '분석결과가 저장되었습니다')).toHaveCount(0);
            await expect(page.locator(t.modal)).toBeVisible();
            expect((await read(page, RESULTS))[t.resultKey]).toEqual(theirs);
        });

        test('둘 다 쓰면 창을 닫고 성공을 알린다', async ({ context }) => {
            await seed(context, seedItems());
            const page = await context.newPage();
            await open(page, t.path, t.mgr);
            await openModal(page);
            await page.click(t.save);
            await expect(toast(page, '분석결과가 저장되었습니다').first()).toBeVisible();
            await expect(page.locator(t.modal)).toBeHidden();
            const saved = (await read(page, RESULTS))[t.resultKey];
            expect(saved).toBeTruthy();
            if (t.key === 'water') expect(saved).toMatchObject({ pH: '7.2', totalColiform: '7', judgment: 'pass' });
        });
    });
}

test.describe('수질 분석결과 화면 (SAMPL-1-221)', () => {
    const RESULTS = `waterTestResults_${YEAR}`;
    const logs = [{ ...base, id: 'w-1', receptionNumber: '1', purpose: '농업용수' }, { ...base, id: 'w-2', receptionNumber: '2', purpose: '농업용수' }];

    test('일괄 적용이 저장되지 않으면 성공 안내 없이 알린다', async ({ context }) => {
        await seed(context, { [`waterSampleLogs_${YEAR}`]: logs, waterAnalysis_year: YEAR });
        const page = await context.newPage();
        page.on('dialog', (d) => d.accept().catch(() => {}));
        await page.goto('/water-analysis/');
        await page.waitForFunction(() => (/** @type {any} */ (window)).waterAnalysisManager?.flatRows?.length > 0);
        await failWrites(page, 'waterTestResults');
        await page.evaluate(() => {
            const m = /** @type {any} */ (window).waterAnalysisManager;
            for (const r of m.flatRows) m.selectedKeys.add(r.key);
            m.bulkResultSelect.value = 'pass';
            m.applyBulkValues();
        });
        await expect(toast(page, '분석결과를 저장하지 못했습니다').first()).toBeVisible();
        await expect(toast(page, '일괄 적용했습니다')).toHaveCount(0);
        expect(await read(page, RESULTS)).toEqual({});
    });
});

test.describe('흙토람 결과 입력 (SAMPL-1-221)', () => {
    const logs = [{ ...base, id: 's-1', receptionNumber: '1', parcels: [] }, { ...base, id: 's-2', receptionNumber: '2', parcels: [] }];

    test('주 저장소(IndexedDB)를 못 쓰면 일괄 적용 성공을 알리지 않는다', async ({ context }) => {
        await seed(context, { [`soilSampleLogs_${YEAR}`]: logs, heuktoram_year: YEAR });
        const page = await context.newPage();
        page.on('dialog', (d) => d.accept().catch(() => {}));
        await page.goto('/heuktoram/');
        await page.waitForFunction(() => (/** @type {any} */ (window)).heuktoramManager?.flatRows?.length > 0);
        const idb = await page.evaluate(() => !!(/** @type {any} */ (window)).AnalysisDB?.isReady?.());
        expect(idb, '이 검사는 IndexedDB 가 주 저장소일 때를 본다').toBe(true);
        await page.evaluate(() => {
            const w = /** @type {any} */ (window);
            w.AnalysisDB.updateKeys = () => Promise.reject(new Error('합성 실패'));
            const m = w.heuktoramManager;
            for (const r of m.flatRows) m.selectedKeys.add(r.key);
            m.bulkTestDateInput.value = '2026-03-05';
            m.applyBulkValues();
        });
        await expect(toast(page, '분석결과를 저장하지 못했습니다').first()).toBeVisible();
        await expect(toast(page, '일괄 적용했습니다')).toHaveCount(0);
    });

    test('저장되면 일괄 적용 성공을 알린다', async ({ context }) => {
        await seed(context, { [`soilSampleLogs_${YEAR}`]: logs, heuktoram_year: YEAR });
        const page = await context.newPage();
        page.on('dialog', (d) => d.accept().catch(() => {}));
        await page.goto('/heuktoram/');
        await page.waitForFunction(() => (/** @type {any} */ (window)).heuktoramManager?.flatRows?.length > 0);
        await page.evaluate(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            for (const r of m.flatRows) m.selectedKeys.add(r.key);
            m.bulkTestDateInput.value = '2026-03-05';
            m.applyBulkValues();
        });
        await expect(toast(page, '2건에 일괄 적용했습니다').first()).toBeVisible();
        await expect(toast(page, '분석결과를 저장하지 못했습니다')).toHaveCount(0);
    });
});

test('흙토람 가져오기 — 저장을 기다리는 사이 다시 연 창은 이전 저장이 끝나도 닫지 않는다 (SAMPL-1-221)', async ({ context }) => {
    const logs = [{ ...base, id: 's-1', receptionNumber: '1', parcels: [] }];
    await seed(context, { [`soilSampleLogs_${YEAR}`]: logs, heuktoram_year: YEAR });
    const page = await context.newPage();
    page.on('dialog', (d) => d.accept().catch(() => {}));
    await page.goto('/heuktoram/');
    await page.waitForFunction(() => (/** @type {any} */ (window)).heuktoramManager?.flatRows?.length > 0);
    // 저장이 끝나지 않게 붙잡아 둔다
    await page.evaluate(() => {
        const w = /** @type {any} */ (window);
        w.heuktoramManager.saveTestResults = () => new Promise((r) => { w.__finishSave = r; });
    });
    const modal = page.locator('#resultImporterModal');
    const pasteAndSave = async (tsv) => {
        await page.locator('#importResultBtn').click();
        await expect(modal).not.toHaveClass(/hidden/);
        await page.locator('input[name="importerMode"][value="paste"]').check();
        await page.locator('#importerTextarea').fill(tsv);
        await page.locator('#autoMapImporterBtn').click();
    };
    await pasteAndSave('시료번호\tpH\n1\t6.5');
    await page.locator('#saveResultImporterBtn').click();
    await page.evaluate(() => (/** @type {any} */ (window)).heuktoramManager.resultImporter.close());
    await expect(modal).toHaveClass(/hidden/);

    await pasteAndSave('시료번호\tpH\n1\t7.1');
    await page.evaluate(() => (/** @type {any} */ (window)).__finishSave(true));
    await expect(toast(page, '셀 저장 완료').first()).toBeVisible();
    await expect(modal).not.toHaveClass(/hidden/);
    await expect(page.locator('#importerTextarea')).toHaveValue('시료번호\tpH\n1\t7.1');
});
