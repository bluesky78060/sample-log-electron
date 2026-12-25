// @ts-check
// SAMPL-1-207: PR #66 재리뷰 MAJOR 5건 재현 — 결과 이동이 두 창·대기 중 저장·저장 실패와 겹칠 때.
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저. 합성 자료만 쓴다.
const { test, expect } = require('@playwright/test');

const YEAR = new Date().getFullYear();
const RESULTS_KEY = `soilTestResults_${YEAR}`;

/** 한 필지에 작물 crops (하위 지번 없음) */
function rec(id, rn, crops) {
    return {
        id, receptionNumber: rn, date: `${YEAR}-03-01`, name: '이동시험', phoneNumber: '010-0000-2070',
        address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접',
        subCategory: '밭', purpose: '일반재배', note: '', groupId: `G-${id}`, sampleBundleId: '',
        parcelIndex: 1, totalParcels: 1, isComplete: false, mailDate: '',
        createdAt: `${YEAR}-03-01T00:00:00.000Z`, updatedAt: `${YEAR}-03-01T00:00:00.000Z`,
        parcels: [{ id: `z-${id}`, lotAddress: '내성리 100', isMountain: false, subLots: [],
            crops: crops.map(name => ({ name, area: '10', unit: 'm2' })), category: '밭', purpose: '일반재배', note: '' }],
        lotAddress: '내성리 100', area: String(10 * crops.length), cropsDisplay: crops.join(', ')
    };
}

/** @param {import('@playwright/test').Page} page */
async function seed(page, logs, res) {
    await page.goto('/soil/');
    await page.evaluate(({ y, logs, res, rk }) => {
        localStorage.clear();
        localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(logs));
        localStorage.setItem(rk, JSON.stringify(res));
    }, { y: YEAR, logs, res, rk: RESULTS_KEY });
}

/** 토양 화면에서 첫 접수의 수정 화면을 연다 (dialogs 에 확인창 문구를 모은다) @param {import('@playwright/test').Page} page */
async function openEdit(page, /** @type {string[]} */ dialogs = [], answer = (/** @type {string} */ _msg) => true) {
    page.on('dialog', (d) => { dialogs.push(d.message()); return answer(d.message()) ? d.accept() : d.dismiss(); });
    await page.goto('/soil/');
    await page.waitForFunction(() => !!(/** @type {any} */ (window).soilManager), null, { timeout: 15000 });
    await page.evaluate(() => {
        const W = /** @type {any} */ (window);
        W.soilManager.firebaseDeleteRecords = () => {};
        W.soilManager.firebaseSaveRecords = () => {};
    });
    await page.click('.nav-btn[data-view="list"]');
    await page.locator('#logTableBody .btn-edit').first().click();
    await page.waitForSelector('.parcel-card', { state: 'visible' });
}

async function removeCrop(page, i) {
    await page.locator('.btn-add-crop-compact').first().click();
    await page.waitForSelector('#cropAreaModal:not(.hidden)');
    await page.locator('#cropAreaModal .btn-remove-row').nth(i).click();
    await page.click('#confirmCropAreaBtn');
    await page.waitForSelector('#cropAreaModal.hidden', { state: 'attached' });
}

async function save(page) {
    await page.click('#navSubmitBtn');
    await page.waitForSelector('#listView.active', { timeout: 15000 });
}

/** 농가 선택을 붙잡는다 — window.__releaseFarmer() 로 푼다 */
async function holdFarmer(page) {
    await page.evaluate(() => {
        const W = /** @type {any} */ (window);
        const m = W.soilManager;
        const real = m.linkFarmerRecordsInteractive.bind(m);
        m.linkFarmerRecordsInteractive = async (/** @type {any[]} */ ...a) => {
            await new Promise((r) => { W.__releaseFarmer = r; });
            return real(...a);
        };
    });
}

async function stores(page) {
    return page.evaluate(async (rk) => {
        const W = /** @type {any} */ (window);
        await W.AnalysisDB.init();
        return { idb: await W.AnalysisDB.getMap('soil', rk.split('_')[1]), ls: JSON.parse(localStorage.getItem(rk) || '{}') };
    }, RESULTS_KEY);
}

const storedCrops = (page) => page.evaluate((y) =>
    JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]')[0].parcels[0].crops.map((/** @type {any} */ c) => c.name), YEAR);

async function openHeuktoram(context) {
    const h = await context.newPage();
    await h.goto('/heuktoram/');
    await h.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.allRows?.length), null, { timeout: 15000 });
    return h;
}

test.describe('PR #66 재리뷰 MAJOR (SAMPL-1-207)', () => {
    test('1) 두 창에서 같은 수정을 저장해도 먼저 옮긴 결과를 지우지 않는다', async ({ page, context }) => {
        await seed(page, [rec('s', '7', ['고추', '배추'])], { s_0_c0: { pH: '1.1' }, s_0_c1: { pH: '2.2' } });
        await openEdit(page);
        const b = await context.newPage();
        await openEdit(b);
        await holdFarmer(page);
        await removeCrop(page, 0);                  // 창 A: 고추 삭제 — 농가 선택에서 기다린다
        await page.click('#navSubmitBtn');
        await page.waitForFunction(() => typeof /** @type {any} */ (window).__releaseFarmer === 'function');
        await removeCrop(b, 0);                     // 창 B: 같은 수정을 끝까지 저장
        await save(b);
        await expect.poll(async () => (await stores(b)).idb.s_0_c0?.pH).toBe('2.2');
        await page.evaluate(() => /** @type {any} */ (window).__releaseFarmer());
        await expect(page.locator('body')).toContainText('다른 창에서 이 접수를 먼저 저장했습니다', { timeout: 5000 });
        await page.waitForTimeout(500);
        const st = await stores(page);
        expect(st.idb.s_0_c0?.pH, JSON.stringify(st.idb)).toBe('2.2');
        expect(st.ls.s_0_c0?.pH, JSON.stringify(st.ls)).toBe('2.2');
        expect(await storedCrops(page)).toEqual(['배추']);
    });

    test('1-b) 수정 화면을 열어 둔 사이 다른 창이 같은 수정을 저장했으면, 늦게 저장해도 옮긴 결과를 지우지 않는다', async ({ page, context }) => {
        await seed(page, [rec('s', '7', ['고추', '배추'])], { s_0_c0: { pH: '1.1' }, s_0_c1: { pH: '2.2' } });
        await openEdit(page);
        const b = await context.newPage();
        await openEdit(b);
        await removeCrop(b, 0);                     // 창 B: 고추 삭제를 먼저 끝까지 저장
        await save(b);
        await expect.poll(async () => (await stores(b)).idb.s_0_c0?.pH).toBe('2.2');
        await removeCrop(page, 0);                  // 창 A: 열어 둔 옛 화면에서 같은 수정
        await page.click('#navSubmitBtn');
        await expect(page.locator('body')).toContainText('다른 창에서 이 접수를 먼저 저장했습니다', { timeout: 5000 });
        await page.click('#navSubmitBtn');          // 다시 눌러도 옛 목록으로는 저장하지 않는다
        await page.waitForTimeout(1000);
        const st = await stores(page);
        expect(st.idb.s_0_c0?.pH, JSON.stringify(st.idb)).toBe('2.2');
        expect(st.ls.s_0_c0?.pH, JSON.stringify(st.ls)).toBe('2.2');
        expect(await storedCrops(page)).toEqual(['배추']);
    });

    test('2) 앞 저장을 기다리던 흙토람 저장은 결과를 옮긴 뒤 그 작물의 새 자리에 쓴다', async ({ page, context }) => {
        await seed(page, [rec('s', '7', ['고추', '배추'])], { s_0_c0: { pH: '1.1' }, s_0_c1: { pH: '2.2' } });
        await openEdit(page);
        const h = await openHeuktoram(context);
        await h.evaluate(() => {
            const W = /** @type {any} */ (window);
            const m = W.heuktoramManager;
            const real = W.AnalysisDB.updateKeys.bind(W.AnalysisDB);
            let first = true;
            W.AnalysisDB.updateKeys = async (/** @type {any[]} */ ...a) => {
                if (first) { first = false; await new Promise((r) => { W.__releaseIdb = r; }); }
                return real(...a);
            };
            m.handleCellEdit('s_0_c0', 'ec', '0.3');   // 앞 저장 — IndexedDB 쓰기가 멈춘다
            m.testResults.s_0_c1 = { ...m.testResults.s_0_c1, pH: '9.9' };   // 배추의 새 입력 — 대기열에 선다
            m.saveTestResults();
        });
        await removeCrop(page, 0);                  // 고추 삭제 → 배추 c1→c0
        await save(page);
        await expect.poll(async () => (await stores(page)).ls.s_0_c0?.pH).toBe('9.9');
        await h.evaluate(() => /** @type {any} */ (window).__releaseIdb());
        await h.evaluate(() => /** @type {any} */ (window).heuktoramManager._pendingIdbSave);
        await h.waitForTimeout(500);
        const st = await stores(h);
        expect(st.idb.s_0_c0?.pH, JSON.stringify(st.idb)).toBe('9.9');
        expect(st.idb.s_0_c1, JSON.stringify(st.idb)).toBeUndefined();
    });

    for (const noMoveLog of [false, true]) test(`3) 흙토람이 못 쓴 변경은 값이 같은 다른 작물이 그 자리로 옮겨 와도 거기에 쓰지 않는다${noMoveLog ? ' (이동 기록 저장 실패)' : ''}`, async ({ page, context }) => {
        await seed(page, [rec('s', '7', ['고추', '배추', '무'])], { s_0_c0: { pH: '1.1' }, s_0_c1: { pH: '2.2' }, s_0_c2: { pH: '2.2' } });
        await openEdit(page);
        const h = await openHeuktoram(context);
        await h.evaluate(async () => {
            const W = /** @type {any} */ (window);
            const m = W.heuktoramManager;
            const real = W.AnalysisDB.updateKeys;
            W.AnalysisDB.updateKeys = () => Promise.reject(new Error('synthetic IDB failure'));
            m.testResults.s_0_c1 = { ...m.testResults.s_0_c1, pH: '7.0' };   // 배추만 (형제 복사 없이)
            m.saveTestResults();
            await m._pendingIdbSave;
            W.AnalysisDB.updateKeys = real;
        });
        if (noMoveLog) await page.evaluate(() => {
            const real = Storage.prototype.setItem;
            Storage.prototype.setItem = function (k, v) {
                if (String(k).startsWith('soilResultMoves_')) throw new Error('synthetic quota');
                return real.call(this, k, v);
            };
        });
        await removeCrop(page, 0);                  // 고추 삭제 → 배추 c1→c0, 무 c2→c1
        await save(page);
        await h.waitForFunction(() => /** @type {any} */ (window).heuktoramManager.allRows.length === 2, null, { timeout: 10000 });
        await h.waitForTimeout(500);
        const view = await h.evaluate(async () => {
            const m = /** @type {any} */ (window).heuktoramManager;
            const v = { 배추: m.testResults.s_0_c0?.pH, 무: m.testResults.s_0_c1?.pH };
            m.handleCellEdit('s_0_c0', 'ec', '0.4');   // 다음 저장이 못 쓴 변경을 다시 쓴다
            await m._pendingIdbSave;
            return v;
        });
        expect(view.무).toBe('2.2');
        if (!noMoveLog) expect(view.배추).toBe('7.0');
        const st = await stores(h);
        expect(st.idb.s_0_c1?.pH, JSON.stringify(st.idb)).toBe('2.2');
        if (!noMoveLog) expect(st.idb.s_0_c0?.pH, JSON.stringify(st.idb)).toBe('7.0');
    });

    test('4) 결과 백업(localStorage)만 옮기지 못하면 백업에 남은 옛 자리 값이 다른 작물에 보이지 않는다', async ({ page }) => {
        await seed(page, [rec('s', '7', ['고추', '배추'])], { s_0_c0: { pH: '5.0' }, s_0_c1: { pH: '6.0' } });
        await openEdit(page);
        await page.evaluate(async () => {
            const W = /** @type {any} */ (window);
            await W.AnalysisDB.init();
            const real = Storage.prototype.setItem;
            Storage.prototype.setItem = function (k, v) {
                if (String(k).startsWith('soilTestResults_')) throw new Error('synthetic quota');
                return real.call(this, k, v);
            };
        });
        await removeCrop(page, 0);
        await save(page);
        await page.waitForTimeout(500);
        const st = await stores(page);
        expect(st.idb.s_0_c0?.pH, JSON.stringify(st.idb)).toBe('6.0');
        expect(st.ls.s_0_c0?.pH, JSON.stringify(st.ls)).not.toBe('5.0');   // 배추 자리에 고추 값이 남지 않는다
        await expect(page.locator('body')).toContainText('백업', { timeout: 5000 });
    });

    test('5) 손실 확인 뒤 기다리는 동안 지울 행에 결과가 들어오면 다시 묻고, 취소하면 그대로다', async ({ page }) => {
        await seed(page, [rec('s', '7', ['고추', '배추'])], { s_0_c1: { pH: '2.2' } });   // 고추는 결과 없음 — 처음에는 묻지 않는다
        const dialogs = [];
        await openEdit(page, dialogs, (msg) => !msg.includes('검정결과'));
        await holdFarmer(page);
        await removeCrop(page, 0);
        await page.click('#navSubmitBtn');
        await page.waitForFunction(() => typeof /** @type {any} */ (window).__releaseFarmer === 'function');
        expect(dialogs.filter(d => d.includes('검정결과'))).toEqual([]);
        await page.evaluate(async () => {   // 다른 흙토람 창이 고추 행에 결과를 입력·저장했다
            const W = /** @type {any} */ (window);
            await W.AnalysisDB.init();
            await W.AnalysisDB.updateKeys('soil', String(new Date().getFullYear()), ['s_0_c0'], (/** @type {any} */ p) => ({ ...p, s_0_c0: { pH: '9.9' } }));
            const ls = JSON.parse(localStorage.getItem(`soilTestResults_${new Date().getFullYear()}`) || '{}');
            ls.s_0_c0 = { pH: '9.9' };
            localStorage.setItem(`soilTestResults_${new Date().getFullYear()}`, JSON.stringify(ls));
            W.__releaseFarmer();
        });
        await page.waitForTimeout(1000);
        expect(dialogs.filter(d => d.includes('검정결과')).length).toBe(1);
        const st = await stores(page);
        expect(st.idb.s_0_c0?.pH, JSON.stringify(st.idb)).toBe('9.9');
        expect(st.idb.s_0_c1?.pH).toBe('2.2');
        expect(await storedCrops(page)).toEqual(['고추', '배추']);
    });
});

test.describe('옛 하위필지 배정 이관과 결과 (SAMPL-1-207 B)', () => {
    /** 고추는 꼬리표로만 하위 지번 내성리 100-1 에 배정됐다 — 이관하면 상위 c0 자리는 마늘이 된다 */
    const legacy = () => {
        const r = /** @type {any} */ (rec('s', '7', ['고추', '마늘']));
        r.parcels[0].crops[0].subLotTarget = '내성리 100-1';
        r.parcels[0].crops[1].subLotTarget = 'all';
        r.parcels[0].subLots = [{ lotAddress: '내성리 100-1', crops: [] }];
        return r;
    };
    for (const withResult of [true, false]) test(`이관으로 자리가 바뀐 행에 결과가 ${withResult ? '있으면 옮기지 않고 경고한다 — 저장은 막지 않는다' : '없으면 경고하지 않는다'}`, async ({ page, context }) => {
        const res = withResult ? { s_0_c0: { pH: '1.1' } } : {};
        await seed(page, [legacy()], res);
        await openEdit(page);
        const toast = page.locator('#toastContainer');
        if (withResult) {
            await expect(toast).toContainText('옛 하위필지 배정', { timeout: 5000 });
            await expect(toast).toContainText('7 마늘');
        } else {
            await page.waitForTimeout(1000);
            expect(await page.locator('#toastContainer', { hasText: '옛 하위필지 배정' }).count()).toBe(0);
        }
        const h = await openHeuktoram(context);   // 토양에서 저장하기 전(저장본이 아직 옛 꼬리표일 때)
        if (withResult) await expect(h.locator('#toastContainer')).toContainText('옛 하위필지 배정', { timeout: 5000 });
        else expect(await h.locator('#toastContainer', { hasText: '옛 하위필지 배정' }).count()).toBe(0);
        expect(await h.evaluate(() => /** @type {any} */ (window).heuktoramManager.testResults.s_0_c0?.pH)).toBe(withResult ? '1.1' : undefined);
        await save(page);   // 경고가 있어도 저장한다
        const st = await stores(page);
        expect(st.ls).toEqual(res);   // 결과는 옮기지 않는다
        expect(await storedCrops(page)).toEqual(['마늘']);
    });
});


test.describe('실패한 저장과 결과 이동 (SAMPL-1-207 리뷰 MAJOR)', () => {
    test('LS·IDB 가 서로 다른 때에 실패한 변경은 각자의 작물을 따라간다 — 배추 변경이 무에 붙지 않는다', async ({ page, context }) => {
        await seed(page, [rec('s', '7', ['고추', '배추', '무'])], { s_0_c0: { pH: '1.1' }, s_0_c1: { pH: '2.2' }, s_0_c2: { pH: '2.2' } });
        await openEdit(page);
        const h = await openHeuktoram(context);
        await h.evaluate(async () => {
            const W = /** @type {any} */ (window);
            const m = W.heuktoramManager;
            W.__realSetItem = Storage.prototype.setItem;
            Storage.prototype.setItem = function (k, v) {
                if (String(k).startsWith('soilTestResults_')) throw new Error('synthetic quota');
                return W.__realSetItem.call(this, k, v);
            };
            W.__realUpdateKeys = W.AnalysisDB.updateKeys;
            W.AnalysisDB.updateKeys = async () => {
                await new Promise((r) => { W.__releaseIdb = r; });
                throw new Error('synthetic IDB failure');
            };
            m.testResults.s_0_c1 = { ...m.testResults.s_0_c1, pH: '7.0' };   // 배추
            m.testResults.s_0_c2 = { ...m.testResults.s_0_c2, ec: '0.5' };   // 무
            m.saveTestResults();
            await m._pendingLsSave;                                           // LS 는 이동 전에 실패
        });
        await removeCrop(page, 0);                  // 고추 삭제 → 배추 c1→c0, 무 c2→c1
        await save(page);
        await h.evaluate(async () => {
            const W = /** @type {any} */ (window);
            await new Promise((r) => { const t = setInterval(() => { if (W.__releaseIdb) { clearInterval(t); r(undefined); } }, 20); });
            W.__releaseIdb();                       // IDB 는 이동 뒤에 실패
            await W.heuktoramManager._pendingIdbSave;
            Storage.prototype.setItem = W.__realSetItem;
            W.AnalysisDB.updateKeys = W.__realUpdateKeys;
        });
        await h.waitForFunction(() => /** @type {any} */ (window).heuktoramManager.allRows.length === 2, null, { timeout: 10000 });
        await h.waitForTimeout(500);
        await h.evaluate(async () => {
            const m = /** @type {any} */ (window).heuktoramManager;
            m.handleCellEdit('s_0_c0', 'om', '30');   // 다음 저장이 못 쓴 변경을 다시 쓴다
            await m._pendingLsSave;
            await m._pendingIdbSave;
        });
        const st = await stores(h);
        expect(st.ls.s_0_c1?.pH, `🚨 배추 변경이 백업의 무에 붙었다: ${JSON.stringify(st.ls)}`).toBe('2.2');
        expect(st.ls.s_0_c0?.pH, JSON.stringify(st.ls)).toBe('7.0');
        expect(st.ls.s_0_c1?.ec, JSON.stringify(st.ls)).toBe('0.5');
        expect(st.idb.s_0_c1?.pH, JSON.stringify(st.idb)).toBe('2.2');
        expect(st.idb.s_0_c0?.pH, JSON.stringify(st.idb)).toBe('7.0');
        expect(st.idb.s_0_c1?.ec, JSON.stringify(st.idb)).toBe('0.5');
    });

    test('이관 완료 표시를 쓰지 못한 PC 에서도 창을 열 때 백업이 IndexedDB 의 결과를 덮지 않는다', async ({ page, context }) => {
        // 고추를 지운 뒤: IndexedDB 는 배추를 c0 에 옮겼고, 백업은 고치지 못해(용량 부족) 옛 자리 그대로다
        await seed(page, [rec('s', '7', ['배추', '무'])], { s_0_c0: { pH: '5.0' }, s_0_c1: { pH: '6.0' }, s_0_c2: { pH: '7.0' } });
        await page.evaluate(async (y) => {
            const W = /** @type {any} */ (window);
            await W.AnalysisDB.init();
            await W.AnalysisDB.updateKeys('soil', String(y), ['s_0_c0', 's_0_c1', 's_0_c2'],
                () => ({ s_0_c0: { pH: '6.0' }, s_0_c1: { pH: '7.0' } }));
            localStorage.removeItem('analysis_db_migrated_v1');
        }, YEAR);
        const h = await context.newPage();
        await h.addInitScript(() => {
            const real = Storage.prototype.setItem;
            Storage.prototype.setItem = function (k, v) {
                if (k === 'analysis_db_migrated_v1') throw new Error('synthetic quota');
                return real.call(this, k, v);
            };
        });
        await h.goto('/heuktoram/');
        await h.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.allRows?.length), null, { timeout: 15000 });
        const view = await h.evaluate(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            return { 배추: m.testResults.s_0_c0?.pH, 무: m.testResults.s_0_c1?.pH };
        });
        expect(view, '🚨 백업의 옛 자리 값이 IndexedDB 를 덮었다').toEqual({ 배추: '6.0', 무: '7.0' });
        const st = await stores(h);
        expect(st.idb.s_0_c0?.pH, JSON.stringify(st.idb)).toBe('6.0');
        expect(st.idb.s_0_c1?.pH, JSON.stringify(st.idb)).toBe('7.0');
    });

    test('마지막 결과를 지운 연도도 다시 이관하지 않는다 — 옛 백업이 다른 작물에 붙지 않는다', async ({ page, context }) => {
        await context.addInitScript(() => {
            const real = Storage.prototype.setItem;
            Storage.prototype.setItem = function (k, v) {
                if (k === 'analysis_db_migrated_v1') throw new Error('synthetic quota');
                return real.call(this, k, v);
            };
        });
        await seed(page, [rec('s', '7', ['고추', '배추'])], { s_0_c0: { pH: '5.0' } });   // 고추만 결과가 있다
        await openEdit(page);                       // 확인창(결과 삭제)은 받아들인다
        await page.evaluate(async () => {
            const W = /** @type {any} */ (window);
            await W.AnalysisDB.init();
            const set = Storage.prototype.setItem, rm = Storage.prototype.removeItem;
            Storage.prototype.setItem = function (k, v) {
                if (String(k).startsWith('soilTestResults_')) throw new Error('synthetic quota');
                return set.call(this, k, v);
            };
            Storage.prototype.removeItem = function (k) {
                if (String(k).startsWith('soilTestResults_')) throw new Error('synthetic denied');
                return rm.call(this, k);
            };
        });
        await removeCrop(page, 0);                  // 고추 삭제 → 배추 c1→c0, 그 해 결과 0건
        await save(page);
        await page.waitForTimeout(500);
        const before = await stores(page);
        expect(before.idb, JSON.stringify(before.idb)).toEqual({});
        expect(before.ls.s_0_c0?.pH, '전제: 백업에는 고추의 옛 결과가 남는다').toBe('5.0');
        const h = await openHeuktoram(context);
        const view = await h.evaluate(() => /** @type {any} */ (window).heuktoramManager.testResults.s_0_c0?.pH);
        expect(view, '🚨 고추의 옛 결과가 배추 행에 보인다').toBeUndefined();
        const st = await stores(h);
        expect(st.idb, JSON.stringify(st.idb)).toEqual({});
    });
});
