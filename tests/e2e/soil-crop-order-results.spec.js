// @ts-check
// SAMPL-1-202 재현: 흙토람 검정결과는 행 자리 키(`${id}_${필지}_c${작물}`·`_s${하위}_c${작물}`)에 저장된다.
// 한 레코드 안의 작물 순서가 바뀌면 결과가 작물을 따라가지 않는가 — 화면 경로로만 확인한다.
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
const { test, expect } = require('@playwright/test');

const YEAR = new Date().getFullYear();
const RESULTS_KEY = `soilTestResults_${YEAR}`;

/** 작물 둘(고추·배추) + 하위 지번 하나(마늘·무)를 한 레코드에 담은 필지 — 하위필지가 있어 분할하지 않는 모양 */
function rec(id, rn, over = {}) {
    return Object.assign({
        id, receptionNumber: rn, date: `${YEAR}-03-01`, name: '순서테스트', phoneNumber: '010-0000-2020',
        address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접',
        subCategory: '밭', purpose: '일반재배', note: '', groupId: `G-${id}`, sampleBundleId: '',
        parcelIndex: 1, totalParcels: 1, isComplete: false, mailDate: '',
        createdAt: `${YEAR}-03-01T00:00:00.000Z`, updatedAt: `${YEAR}-03-01T00:00:00.000Z`,
        parcels: [{ id: `z-${id}`, lotAddress: '내성리 100', isMountain: false,
            subLots: [{ lotAddress: '내성리 100-1', crops: [
                { name: '마늘', area: '30', unit: 'm2' }, { name: '무', area: '20', unit: 'm2' }] }],
            crops: [{ name: '고추', area: '100', unit: 'm2' }, { name: '배추', area: '50', unit: 'm2' }],
            category: '밭', purpose: '일반재배', note: '' }],
        lotAddress: '내성리 100', area: '150', cropsDisplay: '고추, 배추'
    }, over);
}
const results = (id) => ({
    [`${id}_0_c0`]: { pH: '1.1' }, [`${id}_0_c1`]: { pH: '2.2' },
    [`${id}_0_s0_c0`]: { pH: '3.3' }, [`${id}_0_s0_c1`]: { pH: '4.4' },
});

/** @param {import('@playwright/test').Page} page @param {Array<Object>} logs @param {Record<string, any>} res */
async function open(page, logs, res) {
    page.on('dialog', (d) => d.accept());
    await page.goto('/soil/');
    await page.evaluate(({ y, logs, res, rk }) => {
        localStorage.clear();
        localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(logs));
        localStorage.setItem(rk, JSON.stringify(res));
    }, { y: YEAR, logs, res, rk: RESULTS_KEY });
    await page.reload();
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

/** 작물 창에서 i번째 작물을 지운다 */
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

/** 흙토람 화면: 작물 이름 → 그 행에 보이는 pH */
async function heuktoramPH(page) {
    await page.goto('/heuktoram/');
    await page.waitForFunction(() => {
        const m = /** @type {any} */ (window).heuktoramManager;
        return !!(m && m.allRows && m.allRows.length);
    }, null, { timeout: 15000 });
    return page.evaluate(() => {
        const m = /** @type {any} */ (window).heuktoramManager;
        return Object.fromEntries(m.allRows.map((/** @type {any} */ r) =>
            [r.crop?.name || '?', (m.testResults[r.key] || {}).pH || '']));
    });
}

const BEFORE = { 고추: '1.1', 배추: '2.2', 마늘: '3.3', 무: '4.4' };

test.describe('작물 순서가 바뀌어도 검정결과가 작물을 따라간다 (SAMPL-1-202)', () => {
    test('시드 그대로면 작물마다 자기 결과', async ({ page }) => {
        await open(page, [rec('s', '7')], results('s'));
        expect(await heuktoramPH(page)).toEqual(BEFORE);
    });

    test('단건 수정 — 첫 작물(고추)을 지우면 배추는 자기 결과를 지킨다', async ({ page }) => {
        await open(page, [rec('s', '7')], results('s'));
        await removeCrop(page, 0);
        await save(page);
        const ph = await heuktoramPH(page);
        expect(ph, JSON.stringify(ph)).toEqual({ 배추: '2.2', 마늘: '3.3', 무: '4.4' });
    });

    test('단건 수정 — 하위 지번의 첫 작물(마늘)을 지우면 무는 자기 결과를 지킨다', async ({ page }) => {
        await open(page, [rec('s', '7')], results('s'));
        await page.locator('.remove-sublot-crop').first().click();
        await save(page);
        const ph = await heuktoramPH(page);
        expect(ph, JSON.stringify(ph)).toEqual({ 고추: '1.1', 배추: '2.2', 무: '4.4' });
    });

    test('그룹 수정 — 하위필지 있는 필지의 첫 작물을 지우면 배추는 자기 결과를 지킨다', async ({ page }) => {
        const other = rec('o', '8', { groupId: 'G-g', parcelIndex: 2, totalParcels: 2 });
        other.parcels[0].subLots = [];
        other.parcels[0].crops = [{ name: '상추', area: '10', unit: 'm2' }];
        other.parcels[0].lotAddress = '내성리 200'; other.lotAddress = '내성리 200'; other.cropsDisplay = '상추';
        await open(page, [rec('s', '7', { groupId: 'G-g', totalParcels: 2 }), other],
            { ...results('s'), o_0_c0: { pH: '5.5' } });
        await removeCrop(page, 0);
        await save(page);
        const ph = await heuktoramPH(page);
        expect(ph, JSON.stringify(ph)).toEqual({ 배추: '2.2', 마늘: '3.3', 무: '4.4', 상추: '5.5' });
    });

    test('단건 수정 — 하위 지번 둘 중 앞을 지우면 뒤 하위 지번(상추)은 자기 결과를 지킨다', async ({ page }) => {
        const r = rec('s', '7');
        r.parcels[0].subLots.push({ lotAddress: '내성리 100-2', crops: [{ name: '상추', area: '10', unit: 'm2' }] });
        await open(page, [r], { ...results('s'), s_0_s1_c0: { pH: '6.6' } });
        // 지운 하위 지번의 마늘·무는 상위 지번 작물로 되돌아오고, 결과도 따라간다
        await page.locator('.remove-sub-lot').first().click();
        await save(page);
        const ph = await heuktoramPH(page);
        expect(ph, JSON.stringify(ph)).toEqual({ ...BEFORE, 상추: '6.6' });
    });

    test('그룹 수정 — 하위 지번을 지워 분할로 바뀌어도 배추는 자기 결과를 지킨다', async ({ page }) => {
        const other = rec('o', '8', { groupId: 'G-g', parcelIndex: 2, totalParcels: 2 });
        other.parcels[0].subLots = [];
        other.parcels[0].crops = [{ name: '상추', area: '10', unit: 'm2' }];
        other.parcels[0].lotAddress = '내성리 200'; other.lotAddress = '내성리 200'; other.cropsDisplay = '상추';
        await open(page, [rec('s', '7', { groupId: 'G-g', totalParcels: 2 }), other],
            { ...results('s'), o_0_c0: { pH: '5.5' } });
        await page.locator('.remove-sub-lot').first().click();
        await save(page);
        const ph = await heuktoramPH(page);
        // 하위 지번을 지웠으니 마늘·무는 상위 지번 작물로 돌아와 분할되고, 결과도 따라간다
        expect(ph, JSON.stringify(ph)).toEqual({ ...BEFORE, 상추: '5.5' });
    });
});


/** 저장소 두 곳(IndexedDB·localStorage)의 결과 */
async function stores(page) {
    return page.evaluate(async (rk) => {
        const W = /** @type {any} */ (window);
        await W.AnalysisDB.init();
        const y = rk.split('_')[1];
        return { idb: await W.AnalysisDB.getMap('soil', y), ls: JSON.parse(localStorage.getItem(rk) || '{}') };
    }, RESULTS_KEY);
}

test.describe('결과를 옮길 수 없을 때 · 저장 실패 · 다른 창 (SAMPL-1-202)', () => {
    test('지워질 결과 확인창에서 취소하면 접수와 결과가 모두 그대로다', async ({ page }) => {
        const dialogs = [];
        page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
        await page.goto('/soil/');
        await page.evaluate(({ y, logs, res, rk }) => {
            localStorage.clear();
            localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(logs));
            localStorage.setItem(rk, JSON.stringify(res));
        }, { y: YEAR, logs: [rec('s', '7')], res: results('s'), rk: RESULTS_KEY });
        await page.reload();
        await page.waitForFunction(() => !!(/** @type {any} */ (window).soilManager));
        const before = await page.evaluate((y) => localStorage.getItem(`soilSampleLogs_${y}`), YEAR);
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody .btn-edit').first().click();
        await page.waitForSelector('.parcel-card', { state: 'visible' });
        await removeCrop(page, 0);
        await page.click('#navSubmitBtn');
        await expect.poll(() => dialogs.length).toBeGreaterThan(0);
        expect(dialogs[0]).toContain('7 고추');
        await expect(page.locator('#formView')).toHaveClass(/active/);
        expect(await page.evaluate((y) => localStorage.getItem(`soilSampleLogs_${y}`), YEAR)).toBe(before);
        const st = await stores(page);
        expect(st.ls).toEqual(results('s'));
        expect(st.idb).toEqual(results('s'));
    });

    test('남는 행에 같은 값이 있으면 확인창 없이 저장한다 (흙토람은 한 접수 행에 같은 값을 복사한다)', async ({ page }) => {
        const same = Object.fromEntries(Object.keys(results('s')).map((k) => [k, { pH: '6.0' }]));
        const dialogs = [];
        await open(page, [rec('s', '7')], same);
        page.on('dialog', (d) => dialogs.push(d.message()));
        await removeCrop(page, 0);
        await save(page);
        expect(dialogs).toEqual([]);
        const st = await stores(page);
        expect(Object.keys(st.idb).sort()).toEqual(['s_0_c0', 's_0_s0_c0', 's_0_s0_c1']);
    });

    test('지운 작물의 결과는 나중에 더한 작물에 되살아나지 않는다 (옛 잔재 키 포함)', async ({ page }) => {
        // s_0_c2는 이 수정 전부터 남아 있던 잔재(예전 버전의 밀림)다
        await open(page, [rec('s', '7')], { ...results('s'), s_0_c2: { pH: '9.9' } });
        await removeCrop(page, 1); // 배추 삭제
        await save(page);
        await page.goto('/soil/');
        await page.waitForFunction(() => !!(/** @type {any} */ (window).soilManager));
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody .btn-edit').first().click();
        await page.waitForSelector('.parcel-card', { state: 'visible' });
        await page.locator('.btn-add-crop-compact').first().click();
        await page.waitForSelector('#cropAreaModal:not(.hidden)');
        for (const name of ['상추', '시금치']) {
            await page.click('#addCropAreaBtn');
            const last = page.locator('#cropAreaModal .crop-area-input-row').last();
            await last.locator('.crop-search-input').fill(name);
            await last.locator('.area-input').fill('10');
        }
        await page.click('#confirmCropAreaBtn');
        await save(page);
        const ph = await heuktoramPH(page);
        expect(ph, JSON.stringify(ph)).toEqual({ 고추: '1.1', 상추: '', 시금치: '', 마늘: '3.3', 무: '4.4' });
    });

    test('저장 레코드에 행 키 표시가 남지 않는다', async ({ page }) => {
        await open(page, [rec('s', '7')], results('s'));
        await removeCrop(page, 0);
        await save(page);
        const raw = await page.evaluate((y) => localStorage.getItem(`soilSampleLogs_${y}`) || '', YEAR);
        expect(raw.includes('_origRowKey'), raw.slice(0, 300)).toBe(false);
    });

    test('결과 저장소 쓰기가 실패하면 결과는 예전 자리에 남고 알린다', async ({ page }) => {
        await open(page, [rec('s', '7')], results('s'));
        await page.evaluate(async () => {
            const W = /** @type {any} */ (window);
            await W.AnalysisDB.init();
            W.AnalysisDB.updateKeys = async () => { throw new Error('synthetic IDB failure'); };
        });
        await removeCrop(page, 0);
        await page.click('#navSubmitBtn');
        await expect(page.locator('body')).toContainText('새 자리로 옮기지 못했습니다', { timeout: 15000 });
        const st = await stores(page);
        expect(st.idb).toEqual(results('s'));
        expect(st.ls).toEqual(results('s'));
    });

    test('흙토람 창이 열려 있어도 옮긴 결과를 다시 읽고, 다음 입력이 옛 자리로 되돌리지 않는다', async ({ page, context }) => {
        await open(page, [rec('s', '7')], results('s'));
        const h = await context.newPage();
        await h.goto('/heuktoram/');
        await h.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.allRows?.length));
        await removeCrop(page, 0);
        await save(page);
        await h.waitForFunction(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            return m.allRows.length === 3 && (m.testResults[m.allRows[0].key] || {}).pH === '2.2';
        }, null, { timeout: 10000 });
        // 흙토람 창에서 다른 칸을 고치면 연도 전체를 다시 쓴다 — 옮긴 자리가 유지돼야 한다
        await h.evaluate(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            m.handleCellEdit(m.allRows[0].key, 'ec', '0.5');
        });
        await h.waitForTimeout(500);
        const st = await stores(h);
        expect(st.idb.s_0_c0?.pH, JSON.stringify(st.idb)).toBe('2.2');
        expect(st.idb.s_0_c1, JSON.stringify(st.idb)).toBeUndefined();
    });

    test('흙토람 창이 다시 읽기 전에 다른 칸을 고쳐도 옮긴 결과를 되돌리지 않는다 (리뷰 MAJOR 4)', async ({ page, context }) => {
        const other = rec('o', '8', { groupId: 'G-o' });
        other.parcels[0].subLots = [];
        other.parcels[0].crops = [{ name: '상추', area: '10', unit: 'm2' }];
        other.cropsDisplay = '상추';
        await open(page, [rec('s', '7'), other], { ...results('s'), o_0_c0: { pH: '5.5' } });
        const h = await context.newPage();
        await h.goto('/heuktoram/');
        await h.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.allRows?.length));
        await h.evaluate(() => { /** @type {any} */ (window).heuktoramManager.reloadFromOtherWindow = async () => {}; });
        await removeCrop(page, 0);
        await save(page);
        await h.evaluate(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            m.handleCellEdit('o_0_c0', 'ec', '0.7');
        });
        await h.waitForTimeout(500);
        const st = await stores(h);
        expect(st.idb.s_0_c0?.pH, JSON.stringify(st.idb)).toBe('2.2');
        expect(st.idb.s_0_c1, JSON.stringify(st.idb)).toBeUndefined();
        expect(st.idb.o_0_c0, JSON.stringify(st.idb)).toEqual({ pH: '5.5', ec: '0.7' });
        expect(st.ls.s_0_c0?.pH, JSON.stringify(st.ls)).toBe('2.2');
    });

    test('흙토람 창이 다시 읽기 전에 검정일을 모두 지워도 옮긴 결과는 그대로다 (2라운드 MAJOR 2)', async ({ page, context }) => {
        const dated = Object.fromEntries(Object.entries(results('s')).map(([k, v]) => [k, { ...v, testDate: `${YEAR}-12-01` }]));
        await open(page, [rec('s', '7')], dated);
        const h = await context.newPage();
        await h.goto('/heuktoram/');
        await h.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.allRows?.length));
        await h.evaluate(() => { /** @type {any} */ (window).heuktoramManager.reloadFromOtherWindow = async () => {}; });
        await removeCrop(page, 0);
        await save(page);
        await h.evaluate(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            for (const r of m.allRows) m.setResultWithSiblings(r, 'testDate', '');
            m.saveTestResults();
        });
        await h.waitForTimeout(500);
        const st = await stores(h);
        expect(st.idb.s_0_c0, JSON.stringify(st.idb)).toEqual({ pH: '2.2', testDate: '' });
        expect(st.idb.s_0_c1, JSON.stringify(st.idb)).toBeUndefined();
        expect(st.ls.s_0_c0, JSON.stringify(st.ls)).toEqual({ pH: '2.2', testDate: '' });
    });

    test('흙토람의 결과 저장이 실패해도 그 변경은 다음 저장 때 다시 쓰이고, 다시 읽어도 보인다 (2라운드 MAJOR 3·4)', async ({ page }) => {
        await page.goto('/heuktoram/');
        await page.evaluate(({ y, logs, res, rk }) => {
            localStorage.clear();
            localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(logs));
            localStorage.setItem(rk, JSON.stringify(res));
        }, { y: YEAR, logs: [rec('s', '7'), Object.assign(rec('o', '8'), { landClass1: '기타' })], res: { ...results('s'), o_0_c0: { pH: '5.0' } }, rk: RESULTS_KEY });
        await page.reload();
        await page.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.allRows?.length));
        const out = await page.evaluate(async () => {
            const W = /** @type {any} */ (window);
            const m = W.heuktoramManager;
            const real = W.AnalysisDB.updateKeys;
            let fails = 2;
            W.AnalysisDB.updateKeys = (...a) => (fails-- > 0 ? Promise.reject(new Error('synthetic')) : real(...a));
            m.handleCellEdit('o_0_c0', 'ec', '0.9');   // 실패
            m.handleCellEdit('s_0_c0', 'ec', '1.5');   // 실패 전에 대기열에 들어간 저장 — 앞 변경을 합쳐 쓰다 또 실패
            await m._pendingIdbSave;
            const afterFail = await W.AnalysisDB.getMap('soil', m.selectedYear);
            await m.loadData();                         // 다시 읽어도 못 쓴 변경이 보인다
            const shown = m.testResults.o_0_c0?.ec;
            const shownS = m.testResults.s_0_c0?.ec;
            m.handleCellEdit('s_0_c0', 'ec', '1.6');   // 다음 저장이 못 쓴 변경까지 쓴다
            await m._pendingIdbSave;
            return { afterFail: afterFail.o_0_c0?.ec ?? null, shown, shownS, final: await W.AnalysisDB.getMap('soil', m.selectedYear) };
        });
        expect(out.afterFail).toBeNull();
        expect(out.shown).toBe('0.9');
        expect(out.shownS).toBe('1.5');
        expect(out.final.o_0_c0?.ec, JSON.stringify(out.final)).toBe('0.9');
        expect(out.final.s_0_c0?.ec, JSON.stringify(out.final)).toBe('1.6');
    });

    for (const noMoveLog of [false, true]) test(`흙토람에서 백업 쓰기에 실패한 변경은 결과를 옮긴 뒤 다른 작물을 덮지 않는다 (3라운드 MAJOR 1${noMoveLog ? ' · 이동 기록 저장 실패 4라운드 MAJOR 1' : ''})`, async ({ page, context }) => {
        const three = rec('s', '7');
        three.parcels[0].subLots = [];
        three.parcels[0].crops = [{ name: '고추', area: '10', unit: 'm2' }, { name: '배추', area: '10', unit: 'm2' }, { name: '무', area: '10', unit: 'm2' }];
        const other = Object.assign(rec('o', '8', { groupId: 'G-o' }), { cropsDisplay: '상추' });
        other.parcels[0].subLots = [];
        other.parcels[0].crops = [{ name: '상추', area: '10', unit: 'm2' }];
        await open(page, [three, other], { s_0_c0: { pH: '1.1' }, s_0_c1: { pH: '2.2' }, s_0_c2: { pH: '3.3' }, o_0_c0: { pH: '5.5' } });
        const h = await context.newPage();
        await h.goto('/heuktoram/');
        await h.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.allRows?.length));
        await h.evaluate(async () => {
            const m = /** @type {any} */ (window).heuktoramManager;
            const real = Storage.prototype.setItem;
            let fails = 1;
            Storage.prototype.setItem = function (k, v) {
                if (String(k).startsWith('soilTestResults_') && fails-- > 0) throw new Error('synthetic quota');
                return real.call(this, k, v);
            };
            m.testResults.s_0_c1.pH = '7.0';   // 배추 — IndexedDB에는 쓰이고 백업만 실패
            m.saveTestResults();
            await m._pendingIdbSave;
            Storage.prototype.setItem = real;
        });
        if (noMoveLog) await page.evaluate(() => {
            const real = Storage.prototype.setItem;
            Storage.prototype.setItem = function (k, v) {
                if (String(k).startsWith('soilResultMoves_')) throw new Error('synthetic quota');
                return real.call(this, k, v);
            };
        });
        await removeCrop(page, 0);           // 고추 삭제 → c1→c0, c2→c1
        await save(page);
        await h.waitForFunction(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            return m.allRows.length === 3 && m.testResults.s_0_c0?.pH === '7.0';
        }, null, { timeout: 10000 });
        const view = await h.evaluate(async () => {
            const m = /** @type {any} */ (window).heuktoramManager;
            const v = { c0: m.testResults.s_0_c0?.pH, c1: m.testResults.s_0_c1?.pH };
            m.testResults.o_0_c0.ec = '0.7';
            m.saveTestResults();
            await m._pendingIdbSave;
            return v;
        });
        expect(view).toEqual({ c0: '7.0', c1: '3.3' });
        const st = await stores(h);
        expect([st.idb.s_0_c0?.pH, st.idb.s_0_c1?.pH, st.idb.s_0_c2], JSON.stringify(st.idb)).toEqual(['7.0', '3.3', undefined]);
        // 결과를 옮길 때 저장소마다 자기 값을 옮긴다(어느 쪽이 새 값인지 토양 화면은 모른다). 백업의 옛 값은 흙토람이
        // 옮긴 기록으로 자기 실패분을 새 키로 옮겨 다시 쓸 때 맞춰진다 — 기록이 없으면 백업만 옛 값으로 남는다(값은 IndexedDB에 있다)
        expect([st.ls.s_0_c0?.pH, st.ls.s_0_c1?.pH, st.ls.s_0_c2], JSON.stringify(st.ls)).toEqual([noMoveLog ? '2.2' : '7.0', '3.3', undefined]);
        expect(st.idb.o_0_c0?.ec).toBe('0.7');
    });

    test('결과를 옮기는 동안 다른 창이 백업에 쓴 값을 지우지 않는다 (3라운드 MAJOR 2)', async ({ page }) => {
        await open(page, [rec('s', '7')], { ...results('s'), o_0_c0: { pH: '5.5' } });
        await page.evaluate(() => {
            const W = /** @type {any} */ (window);
            let n = 0;
            W.AnalysisDB.isReady = () => false;
            W.AnalysisDB.init = async () => {
                n++;
                if (n === 2) { // 결과를 옮기기 시작한 뒤 — 다른 창(흙토람)이 백업에 쓴다
                    const k = String(Object.keys(localStorage).find((x) => x.startsWith('soilTestResults_')));
                    const m = JSON.parse(localStorage.getItem(k) || '{}');
                    m.o_0_c0 = { ...m.o_0_c0, ec: '0.7' };
                    localStorage.setItem(k, JSON.stringify(m));
                }
                throw new Error('no IndexedDB');
            };
        });
        await removeCrop(page, 0);
        await save(page);
        const ls = await page.evaluate((rk) => JSON.parse(localStorage.getItem(rk) || '{}'), RESULTS_KEY);
        expect(ls.o_0_c0, JSON.stringify(ls)).toEqual({ pH: '5.5', ec: '0.7' });
        expect(ls.s_0_c0?.pH, JSON.stringify(ls)).toBe('2.2');
    });

    test('백업만 실패한 뒤 둘 다 실패한 변경도 다시 읽은 화면과 저장소에 같은 값으로 남는다 (5라운드 MAJOR 2)', async ({ page }) => {
        await page.goto('/heuktoram/');
        await page.evaluate(({ y, logs, res, rk }) => {
            localStorage.clear();
            localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(logs));
            localStorage.setItem(rk, JSON.stringify(res));
        }, { y: YEAR, logs: [rec('s', '7'), Object.assign(rec('o', '8'), { landClass1: '기타' })], res: { s_0_c0: { pH: '5.0' }, o_0_c0: { pH: '1.0' } }, rk: RESULTS_KEY });
        await page.reload();
        await page.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.allRows?.length));
        const out = await page.evaluate(async () => {
            const W = /** @type {any} */ (window);
            const m = W.heuktoramManager;
            const realSet = Storage.prototype.setItem;
            const realUpd = W.AnalysisDB.updateKeys;
            let lsFails = 2, idbFails = 1;
            Storage.prototype.setItem = function (k, v) {
                if (String(k).startsWith('soilTestResults_') && lsFails-- > 0) throw new Error('synthetic quota');
                return realSet.call(this, k, v);
            };
            m.testResults.s_0_c0.pH = '6.0'; m.saveTestResults(); await m._pendingIdbSave;   // LS만 실패
            W.AnalysisDB.updateKeys = (...a) => (idbFails-- > 0 ? Promise.reject(new Error('synthetic')) : realUpd(...a));
            m.testResults.s_0_c0.pH = '7.0'; m.saveTestResults(); await m._pendingIdbSave;   // 둘 다 실패
            Storage.prototype.setItem = realSet;
            await m.loadData();
            const shown = m.testResults.s_0_c0?.pH;
            m.testResults.o_0_c0.ec = '0.3'; m.saveTestResults(); await m._pendingIdbSave;  // 다음 저장이 못 쓴 것을 다시 쓴다
            await m.loadData();
            return { shown, shownAfter: m.testResults.s_0_c0?.pH, idb: (await W.AnalysisDB.getMap('soil', m.selectedYear)).s_0_c0?.pH,
                ls: JSON.parse(localStorage.getItem(`soilTestResults_${m.selectedYear}`) || '{}').s_0_c0?.pH };
        });
        expect(out).toEqual({ shown: '7.0', shownAfter: '7.0', idb: '7.0', ls: '7.0' });
    });

    test('결과를 읽지 못하면 확인창으로 알리고, 저장해도 지운 작물 결과가 새 작물에 붙지 않는다 (리뷰 MAJOR 3)', async ({ page }) => {
        const dialogs = [];
        await open(page, [rec('s', '7')], results('s'));
        page.on('dialog', (d) => dialogs.push(d.message()));
        await page.evaluate(async () => {
            const W = /** @type {any} */ (window);
            await W.AnalysisDB.init();
            W.AnalysisDB.getMap = async () => { throw new Error('synthetic read failure'); };
        });
        await page.locator('.btn-add-crop-compact').first().click();
        await page.waitForSelector('#cropAreaModal:not(.hidden)');
        await page.locator('#cropAreaModal .btn-remove-row').nth(1).click();
        await page.click('#addCropAreaBtn');
        const last = page.locator('#cropAreaModal .crop-area-input-row').last();
        await last.locator('.crop-search-input').fill('상추');
        await last.locator('.area-input').fill('10');
        await page.click('#confirmCropAreaBtn');
        await save(page);
        expect(dialogs.some((m) => m.includes('읽지 못했습니다')), JSON.stringify(dialogs)).toBe(true);
        const ph = await heuktoramPH(page);
        expect(ph, JSON.stringify(ph)).toEqual({ 고추: '1.1', 상추: '', 마늘: '3.3', 무: '4.4' });
    });

    test('결과 행 펼침이 흙토람 화면의 행 키와 같다 (빈 작물·문자열 하위 지번·필지 없음·다필지)', async ({ page }) => {
        const shapes = [
            rec('a', '1'),
            rec('b', '2-1'),
            Object.assign(rec('c', '3'), { parcels: [] }),
            (() => { const r = /** @type {any} */ (rec('d', '4')); r.parcels[0].crops = []; r.parcels[0].subLots = ['내성리 100-5', { lotAddress: '내성리 100-6', crops: [] }]; return r; })(),
            (() => { const r = rec('e', '5'); r.parcels.push({ ...r.parcels[0], id: 'z2', lotAddress: '내성리 300' }); return r; })(),
        ];
        await page.goto('/heuktoram/');
        await page.evaluate(({ y, logs }) => { localStorage.clear(); localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(logs)); }, { y: YEAR, logs: shapes });
        await page.reload();
        await page.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.allRows?.length));
        const { heuk, rekey } = await page.evaluate(() => {
            const W = /** @type {any} */ (window);
            const m = W.heuktoramManager;
            return {
                heuk: m.allRows.map((/** @type {any} */ r) => `${r.key}|${r.displayNumber}`),
                rekey: m.sampleLogs.flatMap((/** @type {any} */ l) => W.SoilResultRekey.rowsOf(l)).map((/** @type {any} */ r) => `${r.key}|${r.display}`),
            };
        });
        expect(rekey).toEqual(heuk);
    });
});

test.describe('테스트 봇 지적 (PR #66 7bc5e4b)', () => {
    test('하위 지번을 지워 상위 필지로 돌아온 작물은 결과도 따라가고, 지워진다는 확인창이 뜨지 않는다', async ({ page }) => {
        const dialogs = [];
        page.on('dialog', (d) => { dialogs.push(d.message()); });
        await open(page, [rec('s', '7')], results('s'));
        await page.locator('.remove-sub-lot').first().click();
        await save(page);
        expect(dialogs.filter((m) => m.includes('지워집니다') || m.includes('읽지 못했습니다')), JSON.stringify(dialogs)).toEqual([]);
        expect(await heuktoramPH(page)).toEqual(BEFORE);
        const st = await stores(page);
        expect(st.idb, JSON.stringify(st.idb)).toEqual(st.ls);
        expect(Object.values(st.ls).map((v) => v.pH).sort()).toEqual(['1.1', '2.2', '3.3', '4.4']);
    });

    test('흙토람에서 입력 중인 값은 이름·면적이 같은 작물이 둘이어도 옮긴 기록대로 그 작물 행에 남는다', async ({ page, context }) => {
        const r = rec('s', '7');
        r.parcels[0].crops = [{ name: '고추', area: '100', unit: 'm2' }, { name: '배추', area: '50', unit: 'm2' }, { name: '배추', area: '50', unit: 'm2' }];
        await open(page, [r], { ...results('s'), s_0_c2: { pH: '2.5' } });
        const h = await context.newPage();
        await h.goto('/heuktoram/');
        await h.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.allRows?.length));
        await h.locator('#tableBody tr').nth(2).locator('[data-field="pH"]').click();   // 두 번째 배추
        await h.keyboard.press('ControlOrMeta+a');
        await h.keyboard.type('9.9');
        await removeCrop(page, 0);
        await save(page);
        await h.waitForFunction(() => /** @type {any} */ (window).heuktoramManager.allRows.length === 4, null, { timeout: 10000 });
        await h.waitForTimeout(300);
        const cells = await h.evaluate(() => [...document.querySelectorAll('#tableBody tr')].map((tr) => tr.querySelector('[data-field="pH"]')?.textContent));
        expect(cells).toEqual(['2.2', '9.9', '3.3', '4.4']);
        expect(await h.evaluate(() => [...document.querySelectorAll('#tableBody tr')].indexOf(/** @type {any} */ (document.activeElement?.closest('tr'))))).toBe(1);
    });

    for (const { edit, deleted } of [
        { edit: 1, deleted: false },   // 배추 칸을 입력하는 중 고추가 지워짐 → 배추가 한 칸 올라와도 입력이 배추에 남는다
        { edit: 0, deleted: true },    // 입력하던 고추가 지워짐 → 다른 작물(배추) 행에 붙지 않는다
    ]) {
        // 이동 기록을 못 남기면 어느 작물인지 확정할 수 없다 — 붙이지 않고 알린다
        for (const noMoveLog of [false, true]) test(`흙토람에서 입력 중(커서를 떼기 전)인 값은 다른 창 저장으로 다시 읽어도 ${deleted || noMoveLog ? '다른 작물 행에 붙지 않는다' : '그 작물 행에 남는다'}${deleted ? ' (입력하던 작물이 지워짐)' : ''}${noMoveLog ? ' (이동 기록 저장 실패)' : ''}`, async ({ page, context }) => {
            await open(page, [rec('s', '7')], results('s'));
            if (noMoveLog) {
                await page.evaluate(() => {
                    const real = Storage.prototype.setItem;
                    Storage.prototype.setItem = function (k, v) {
                        if (String(k).startsWith('soilResultMoves_')) throw new Error('synthetic quota');
                        return real.call(this, k, v);
                    };
                });
            }
            const h = await context.newPage();
            await h.goto('/heuktoram/');
            await h.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.allRows?.length));
            const cell = h.locator(`#tableBody tr`).nth(edit).locator('[data-field="pH"]');
            await cell.click();
            await h.keyboard.press('ControlOrMeta+a');
            await h.keyboard.type('9.9');
            await removeCrop(page, 0);
            await save(page);
            await h.waitForFunction(() => /** @type {any} */ (window).heuktoramManager.allRows.length === 3, null, { timeout: 10000 });
            await h.waitForTimeout(noMoveLog ? 3500 : 300);   // 기록을 기다리다 포기하는 시간 (150ms × 20)
            const view = await h.evaluate(() => {
                const m = /** @type {any} */ (window).heuktoramManager;
                const rows = [...document.querySelectorAll('#tableBody tr')];
                return {
                    cells: Object.fromEntries(m.flatRows.map((/** @type {any} */ r, /** @type {number} */ i) =>
                        [r.crop?.name, rows[i]?.querySelector('[data-field="pH"]')?.textContent || ''])),
                    focusedCrop: (() => {
                        const a = document.activeElement;
                        const i = a && a.closest('tr') ? rows.indexOf(/** @type {any} */ (a.closest('tr'))) : -1;
                        return i >= 0 && a?.getAttribute('data-field') === 'pH' ? m.flatRows[i]?.crop?.name : null;
                    })(),
                };
            });
            const mid = await stores(h);
            if (deleted || noMoveLog) {
                expect(view.cells, JSON.stringify(view)).toEqual({ 배추: '2.2', 마늘: '3.3', 무: '4.4' });
                await expect(h.getByText(/입력 중이던 .*「9\.9」/)).toBeVisible();   // 버린 입력은 알린다
                // 지워진 칸의 입력이 다른 작물 자리(옛 키)에 저장되지도 않는다
                expect(JSON.stringify(mid.ls).includes('9.9') || JSON.stringify(mid.idb).includes('9.9'), JSON.stringify(mid)).toBe(false);
                await h.locator('body').click({ position: { x: 1, y: 1 } });
                await h.waitForTimeout(300);
                const end = await stores(h);
                expect(JSON.stringify(end).includes('9.9'), JSON.stringify(end)).toBe(false);
                expect(Object.values(end.ls).map((v) => v.pH).sort()).toEqual(['2.2', '3.3', '4.4']);
            } else {
                expect(JSON.stringify(mid).includes('9.9'), '커서를 떼기 전에는 저장하지 않는다 ' + JSON.stringify(mid)).toBe(false);
                expect(view.cells, JSON.stringify(view)).toEqual({ 배추: '9.9', 마늘: '3.3', 무: '4.4' });
                expect(view.focusedCrop).toBe('배추');
                await h.keyboard.press('Enter');   // 커서를 떼면 그 작물 자리에 저장된다
                await h.waitForTimeout(500);
                const st = await stores(h);
                // 같은 접수의 다른 행에 같은 값을 복사하는 것은 흙토람의 원래 동작이다 — 배추 자리에 들어갔는지만 본다
                const key = await h.evaluate(() => /** @type {any} */ (window).heuktoramManager.flatRows.find((/** @type {any} */ r) => r.crop?.name === '배추').key);
                expect(st.ls[key]?.pH, JSON.stringify(st.ls)).toBe('9.9');
                expect(st.idb[key]?.pH).toBe('9.9');
            }
        });
    }
    /** 흙토람 창을 열고 i번째 행 pH 칸에 글자를 친다 (커서는 칸에 둔 채) */
    async function typeInHeuktoram(context, row, text) {
        const h = await context.newPage();
        await h.goto('/heuktoram/');
        await h.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.allRows?.length));
        await h.locator('#tableBody tr').nth(row).locator('[data-field="pH"]').click();
        await h.keyboard.press('ControlOrMeta+a');
        await h.keyboard.type(text);
        return h;
    }
    /** @param {import('@playwright/test').Page} h */
    const pHcells = (h) => h.evaluate(() => [...document.querySelectorAll('#tableBody tr')].map((tr) => tr.querySelector('[data-field="pH"]')?.textContent));

    test('이 접수의 이동 기록을 못 남긴 뒤 다른 접수의 기록이 와도 입력을 다른 작물에 붙이지 않는다 (6라운드 MAJOR 2)', async ({ page, context }) => {
        const other = rec('o', '8');
        await open(page, [rec('s', '7'), other], { ...results('s'), o_0_c0: { pH: '7.7' } });
        await page.evaluate(() => {
            const real = Storage.prototype.setItem;
            /** @type {any} */ (window).__realSet = real;
            Storage.prototype.setItem = function (k, v) {
                if (String(k).startsWith('soilResultMoves_')) throw new Error('synthetic quota');
                return real.call(this, k, v);
            };
        });
        const h = await typeInHeuktoram(context, 0, '9.9');   // 고추
        await removeCrop(page, 0);                             // 고추를 지움 — 이 기록은 못 남긴다
        await save(page);
        await page.evaluate(({ y }) => {                       // 곧이어 다른 접수(o)의 기록이 남는다
            const W = /** @type {any} */ (window);
            Storage.prototype.setItem = W.__realSet;
            const fp = W.SoilResultRekey.fingerprint(JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]').find((/** @type {any} */ l) => l.id === 'o'));
            localStorage.setItem(`soilResultMoves_${y}`, JSON.stringify([{ id: 'other', moves: [], remove: [], before: { o: fp }, after: { o: fp } }]));
            localStorage.setItem(`soilTestResults_${y}`, localStorage.getItem(`soilTestResults_${y}`) || '{}');
        }, { y: YEAR });
        await h.waitForFunction(() => /** @type {any} */ (window).heuktoramManager.allRows.length === 7, null, { timeout: 10000 });
        await h.waitForTimeout(3500);
        expect((await pHcells(h)).slice(0, 3)).toEqual(['2.2', '3.3', '4.4']);
        await expect(h.getByText(/입력 중이던 .*「9\.9」/)).toBeVisible();
        await h.locator('body').click({ position: { x: 1, y: 1 } });
        await h.waitForTimeout(300);
        expect(JSON.stringify(await stores(h)).includes('9.9')).toBe(false);
    });

    test('이름·면적이 같은 작물 중 입력하던 쪽이 지워지고 기록을 못 남기면 남은 쪽에 붙이지 않는다 (6라운드 MAJOR 1)', async ({ page, context }) => {
        const r = rec('s', '7');
        r.parcels[0].crops = [{ name: '배추', area: '50', unit: 'm2' }, { name: '배추', area: '50', unit: 'm2' }];
        await open(page, [r], results('s'));
        await page.evaluate(() => {
            const real = Storage.prototype.setItem;
            Storage.prototype.setItem = function (k, v) {
                if (String(k).startsWith('soilResultMoves_')) throw new Error('synthetic quota');
                return real.call(this, k, v);
            };
        });
        const h = await typeInHeuktoram(context, 0, '9.9');   // 첫 배추
        await removeCrop(page, 0);
        await save(page);
        await h.waitForFunction(() => /** @type {any} */ (window).heuktoramManager.allRows.length === 3, null, { timeout: 10000 });
        await h.waitForTimeout(3500);
        expect(await pHcells(h)).toEqual(['2.2', '3.3', '4.4']);
        await h.locator('body').click({ position: { x: 1, y: 1 } });
        await h.waitForTimeout(300);
        expect(JSON.stringify(await stores(h)).includes('9.9')).toBe(false);
    });

    test('저장했던 칸을 다시 고쳐 처음 값으로 되돌리는 중이어도 입력을 지킨다 (6라운드 MAJOR 3)', async ({ page, context }) => {
        await open(page, [rec('s', '7')], { ...results('s'), s_0_c0: { pH: '6.1' } });
        const h = await typeInHeuktoram(context, 0, '5.5');   // 고추 6.1 → 5.5 저장
        await h.keyboard.press('Enter');
        await h.waitForTimeout(300);
        await h.locator('#tableBody tr').nth(0).locator('[data-field="pH"]').click();
        await h.keyboard.press('ControlOrMeta+a');
        await h.keyboard.type('6.1');                         // 처음 값으로 되돌리는 중
        await removeCrop(page, 1);                             // 다른 창이 배추를 지움 — 고추 자리는 그대로
        await save(page);
        await h.waitForFunction(() => /** @type {any} */ (window).heuktoramManager.allRows.length === 3, null, { timeout: 10000 });
        await h.waitForTimeout(300);
        expect((await pHcells(h))[0]).toBe('6.1');
        await h.keyboard.press('Enter');
        await h.waitForTimeout(500);
        expect((await stores(h)).ls.s_0_c0?.pH).toBe('6.1');
    });

    test('다시 그려도 커서 위치가 그대로라 이어 친 글자가 제자리에 들어간다 (6라운드 MINOR)', async ({ page, context }) => {
        await open(page, [rec('s', '7')], results('s'));
        const h = await typeInHeuktoram(context, 1, '12');    // 배추
        await h.evaluate(() => {   // 커서를 1과 2 사이에 (이 화면의 ←는 옆 칸으로 옮긴다)
            const td = /** @type {any} */ (document.activeElement);
            const r = document.createRange();
            r.setStart(td.firstChild, 1); r.collapse(true);
            getSelection()?.removeAllRanges(); getSelection()?.addRange(r);
        });
        await removeCrop(page, 0);
        await save(page);
        await h.waitForFunction(() => /** @type {any} */ (window).heuktoramManager.allRows.length === 3, null, { timeout: 10000 });
        await h.waitForTimeout(300);
        await h.keyboard.type('3');
        expect((await pHcells(h))[0]).toBe('132');
    });

    for (const deleted of [false, true]) test(`다시 읽기 전에 칸을 떠난 입력은 다시 읽은 뒤 ${deleted ? '지워진 작물이면 어디에도 쓰지 않는다' : '그 작물 자리에 쓴다'}`, async ({ page, context }) => {
        await open(page, [rec('s', '7')], results('s'));
        const h = await typeInHeuktoram(context, deleted ? 0 : 1, '9.9');
        await h.evaluate(() => {   // 다시 읽기를 늦춰 그 사이에 칸을 떠나게 한다
            const m = /** @type {any} */ (window).heuktoramManager;
            const orig = m.scheduleExternalReload.bind(m);
            m.scheduleExternalReload = () => orig(1500);
        });
        await removeCrop(page, 0);
        await save(page);
        await h.waitForFunction(() => /** @type {any} */ (window).heuktoramManager._reloadPending === true, null, { timeout: 10000 });
        await h.keyboard.press('Tab');                         // 다시 읽기 전에 칸을 떠난다
        await h.waitForFunction(() => /** @type {any} */ (window).heuktoramManager.allRows.length === 3, null, { timeout: 10000 });
        await h.waitForTimeout(500);
        const st = await stores(h);
        if (deleted) {
            expect(JSON.stringify(st).includes('9.9'), JSON.stringify(st)).toBe(false);
            expect(st.ls.s_0_c0?.pH).toBe('2.2');
            await expect(h.getByText(/입력 중이던 .*「9\.9」/)).toBeVisible();
        } else {
            expect(st.ls.s_0_c0?.pH, JSON.stringify(st)).toBe('9.9');
            expect(st.idb.s_0_c0?.pH).toBe('9.9');
            expect((await pHcells(h))[0]).toBe('9.9');
        }
    });
    test('다른 창이 면적만 고쳐(결과 자리는 그대로) 저장해도 입력 중인 값은 그 작물 행에 남는다', async ({ page, context }) => {
        const dialogs = [];
        page.on('dialog', (d) => { dialogs.push(d.message()); });
        await open(page, [rec('s', '7')], results('s'));
        const h = await typeInHeuktoram(context, 1, '9.9');   // 배추
        await page.locator('.btn-add-crop-compact').first().click();
        await page.waitForSelector('#cropAreaModal:not(.hidden)');
        await page.fill('#area-input-0', '120');               // 고추 면적만
        await page.click('#confirmCropAreaBtn');
        await page.waitForSelector('#cropAreaModal.hidden', { state: 'attached' });
        await save(page);
        expect(dialogs.filter((m) => m.includes('지워집니다')), JSON.stringify(dialogs)).toEqual([]);
        await h.waitForFunction(() => /** @type {any} */ (window).heuktoramManager.allRows[0]?.crop?.area === '120', null, { timeout: 10000 });
        await h.waitForTimeout(300);
        expect(await pHcells(h)).toEqual(['1.1', '9.9', '3.3', '4.4']);
        expect(await h.evaluate(() => [...document.querySelectorAll('#tableBody tr')].indexOf(/** @type {any} */ (document.activeElement?.closest('tr'))))).toBe(1);
    });
    test('다시 읽기 전에는 붙여넣기·검정일 일괄 입력을 받지 않는다 — 옛 키로 쓰지 않는다 (7라운드 MAJOR)', async ({ page, context }) => {
        await open(page, [rec('s', '7')], results('s'));
        const h = await context.newPage();
        await h.goto('/heuktoram/');
        await h.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.allRows?.length));
        await h.evaluate(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            const orig = m.scheduleExternalReload.bind(m);
            m.scheduleExternalReload = () => orig(1500);
        });
        await h.locator('#tableBody tr').nth(0).locator('[data-field="pH"]').click();   // 고추 — 곧 지워진다
        await removeCrop(page, 0);
        await save(page);
        await h.waitForFunction(() => /** @type {any} */ (window).heuktoramManager._reloadPending === true, null, { timeout: 10000 });
        await h.evaluate(() => {
            const dt = new DataTransfer();
            dt.setData('text/plain', '9.9');
            document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
            const d = /** @type {HTMLInputElement|null} */ (document.getElementById('bulkTestDate'));
            if (d) { d.value = '2026-01-02'; d.dispatchEvent(new Event('change', { bubbles: true })); }
        });
        await expect(h.getByText('다시 읽는 중입니다').first()).toBeVisible();
        await h.waitForFunction(() => /** @type {any} */ (window).heuktoramManager.allRows.length === 3, null, { timeout: 10000 });
        await h.waitForTimeout(500);
        const st = JSON.stringify(await stores(h));
        expect(st.includes('9.9') || st.includes('2026-01-02'), st).toBe(false);
    });
    /** IndexedDB 쪽만 몇 키를 다른 값으로 바꿔 두 저장소를 어긋나게 한다 @param {import('@playwright/test').Page} page @param {Record<string, any>} rows */
    async function divergeIdb(page, rows) {
        await page.evaluate(async ({ y, rows }) => {
            const W = /** @type {any} */ (window);
            await W.AnalysisDB.init();
            await W.AnalysisDB.updateKeys('soil', y, Object.keys(rows), (/** @type {any} */ p) => ({ ...p, ...rows }));
        }, { y: String(YEAR), rows });
    }

    test('두 저장소 값이 어긋난 결과를 옮길 때 각 저장소는 자기 값을 옮긴다 — 백업의 새 값을 옛 IndexedDB 값으로 덮지 않는다 (독립 리뷰 MAJOR)', async ({ page }) => {
        // 흙토람에서 배추 2.2 → 7.0, IndexedDB 저장만 실패하고 백업(localStorage)은 성공한 상태
        await open(page, [rec('s', '7')], { ...results('s'), s_0_c1: { pH: '7.0' } });
        await divergeIdb(page, { s_0_c1: { pH: '2.2' } });
        await removeCrop(page, 0);
        await save(page);
        const st = await stores(page);
        expect(st.ls.s_0_c0?.pH, JSON.stringify(st)).toBe('7.0');
        expect(st.idb.s_0_c0?.pH, JSON.stringify(st)).toBe('2.2');
        expect(st.ls.s_0_c1).toBeUndefined();
        expect(st.idb.s_0_c1).toBeUndefined();
    });

    test('IndexedDB 쪽 행이 비어 있어도 백업에 값이 있으면 지워질 결과로 묻고, 취소하면 그대로다 (독립 리뷰 MAJOR)', async ({ page }) => {
        const dialogs = [];
        await open(page, [rec('s', '7')], { ...results('s'), s_0_c1: { pH: '7.0' } });
        page.removeAllListeners('dialog');
        page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
        await divergeIdb(page, { s_0_c1: {} });
        await removeCrop(page, 1);                 // 배추를 지운다 — 백업의 7.0 이 버려진다
        await page.click('#navSubmitBtn');
        await page.waitForTimeout(800);
        expect(dialogs.some((m) => m.includes('지워집니다') && m.includes('배추')), JSON.stringify(dialogs)).toBe(true);
        const st = await stores(page);
        expect(st.ls.s_0_c1?.pH, JSON.stringify(st)).toBe('7.0');
        const logs = await page.evaluate((y) => JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]'), YEAR);
        expect(logs[0].parcels[0].crops.map((/** @type {any} */ c) => c.name)).toEqual(['고추', '배추']);
    });
    test('저장이 결과를 읽는 동안 같은 접수를 다시 열면 이전 저장은 멈춘다 — 다시 연 수정 화면도 그대로다 (soil 리뷰 2)', async ({ page }) => {
        await open(page, [rec('s', '7')], results('s'));
        await page.evaluate(() => {
            const W = /** @type {any} */ (window);
            const real = W.SoilResultRekey.readResults;
            W.SoilResultRekey.readResults = async (/** @type {any} */ y) => {
                await new Promise((r) => { W.__releaseRead = r; });
                return real(y);
            };
        });
        await removeCrop(page, 0);                                     // 고추를 지운 수정
        await page.click('#navSubmitBtn');
        await page.waitForFunction(() => typeof /** @type {any} */ (window).__releaseRead === 'function');
        await page.click('.nav-btn[data-view="list"]');                // 저장을 기다리는 동안 목록으로 가서
        await page.locator('#logTableBody .btn-edit').first().click(); // 같은 접수를 다시 연다
        await page.waitForSelector('.parcel-card', { state: 'visible' });
        await page.evaluate(() => /** @type {any} */ (window).__releaseRead());
        await page.waitForTimeout(800);
        const logs = await page.evaluate((y) => JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]'), YEAR);
        expect(logs[0].parcels[0].crops.map((/** @type {any} */ c) => c.name)).toEqual(['고추', '배추']);
        expect((await stores(page)).ls.s_0_c0?.pH).toBe('1.1');
        expect(await page.evaluate(() => /** @type {any} */ (window).soilManager.editingId)).toBe('s');   // 다시 연 수정 화면이 닫히지 않았다
    });

    for (const wait of ['readResults', 'cloud']) {
        test(`저장이 기다리는 동안(${wait}) 상단 초기화로 화면을 버리면 이전 저장은 멈춘다 (재리뷰 MAJOR)`, async ({ page }) => {
            await open(page, [rec('s', '7')], results('s'));
            await page.evaluate((w) => {
                const W = /** @type {any} */ (window);
                const hold = (/** @type {any} */ obj, /** @type {string} */ name) => {
                    const real = obj[name].bind(obj);
                    obj[name] = async (/** @type {any[]} */ ...a) => { await new Promise((r) => { W.__release = r; }); return real(...a); };
                };
                if (w === 'cloud') hold(W.soilManager, 'fetchCloudReceptionRecords');
                else hold(W.SoilResultRekey, 'readResults');
            }, wait);
            await removeCrop(page, 0);
            await page.click('#navSubmitBtn');
            await page.waitForFunction(() => typeof /** @type {any} */ (window).__release === 'function');
            await page.click('#navResetBtn');
            await page.evaluate(() => /** @type {any} */ (window).__release());
            await page.waitForTimeout(800);
            const logs = await page.evaluate((y) => JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]'), YEAR);
            expect(logs[0].parcels[0].crops.map((/** @type {any} */ c) => c.name)).toEqual(['고추', '배추']);
            expect((await stores(page)).ls.s_0_c0?.pH).toBe('1.1');
        });
    }

    test('이전 저장이 끝나기 전에 다시 연 화면에서 저장하면 알리고, 이전 저장이 멈춘 뒤에는 저장된다 (soil 재리뷰 1)', async ({ page }) => {
        await open(page, [rec('s', '7')], results('s'));
        await page.evaluate(() => {
            const W = /** @type {any} */ (window);
            const real = W.SoilResultRekey.readResults;
            let first = true;
            W.SoilResultRekey.readResults = async (/** @type {any} */ y) => {
                if (first) { first = false; await new Promise((r) => { W.__releaseRead = r; }); }
                return real(y);
            };
        });
        await removeCrop(page, 0);
        await page.click('#navSubmitBtn');
        await page.waitForFunction(() => typeof /** @type {any} */ (window).__releaseRead === 'function');
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody .btn-edit').first().click();
        await page.waitForSelector('.parcel-card', { state: 'visible' });
        await removeCrop(page, 1);                                     // 다시 연 화면에서는 배추를 지운다
        await page.click('#navSubmitBtn');
        await expect(page.getByText('이전 저장이 아직 끝나지 않았습니다').first()).toBeVisible();
        await page.evaluate(() => /** @type {any} */ (window).__releaseRead());
        await expect(page.locator('#navSubmitBtn')).toBeEnabled();
        await page.click('#navSubmitBtn');
        await page.waitForSelector('#listView.active', { timeout: 15000 });
        const logs = await page.evaluate((y) => JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]'), YEAR);
        expect(logs[0].parcels[0].crops.map((/** @type {any} */ c) => c.name)).toEqual(['고추']);
    });

    test('결과를 옮기는 동안 다시 연 수정 화면은 이전 저장이 끝나도 닫히지 않는다 (9라운드 MAJOR 1)', async ({ page }) => {
        await open(page, [rec('s', '7')], results('s'));
        await page.evaluate(() => {
            const W = /** @type {any} */ (window);
            const real = W.SoilResultRekey.applyPlan;
            W.SoilResultRekey.applyPlan = async (/** @type {any} */ plan, /** @type {any} */ y) => {
                await new Promise((r) => { W.__releaseApply = r; });
                return real(plan, y);
            };
        });
        await removeCrop(page, 0);
        await page.click('#navSubmitBtn');
        await page.waitForFunction(() => typeof /** @type {any} */ (window).__releaseApply === 'function');
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody .btn-edit').first().click();
        await page.waitForSelector('.parcel-card', { state: 'visible' });
        await page.evaluate(() => /** @type {any} */ (window).__releaseApply());
        await page.waitForTimeout(800);
        const logs = await page.evaluate((y) => JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]'), YEAR);
        expect(logs[0].parcels[0].crops.map((/** @type {any} */ c) => c.name)).toEqual(['배추']);   // 이전 저장은 끝났다
        expect((await stores(page)).ls.s_0_c0?.pH).toBe('2.2');
        expect(await page.evaluate(() => /** @type {any} */ (window).soilManager.editingId)).toBe('s');
        await expect(page.locator('.parcel-card').first()).toBeVisible();
    });

    test('입력 중이 아니어도 결과를 옮기기 전에는 바뀐 작물 배치를 보여 주지 않는다 (9라운드 MAJOR 3)', async ({ page, context }) => {
        await open(page, [rec('s', '7')], results('s'));
        const h = await context.newPage();
        await h.goto('/heuktoram/');
        await h.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.allRows?.length));
        await page.evaluate(() => {
            const W = /** @type {any} */ (window);
            const real = W.SoilResultRekey.applyPlan;
            W.SoilResultRekey.applyPlan = async (/** @type {any} */ plan, /** @type {any} */ y) => {
                await new Promise((r) => { W.__releaseApply = r; });
                return real(plan, y);
            };
        });
        await removeCrop(page, 0);
        await page.click('#navSubmitBtn');
        await page.waitForFunction(() => typeof /** @type {any} */ (window).__releaseApply === 'function');
        await h.waitForTimeout(600);                                   // 접수는 바뀌었고 결과는 아직 옛 자리
        const mid = await h.evaluate(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            return { rows: m.allRows.length, pending: m._reloadPending };
        });
        expect(mid).toEqual({ rows: 4, pending: true });
        await page.evaluate(() => /** @type {any} */ (window).__releaseApply());
        await h.waitForFunction(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            return m.allRows.length === 3 && (m.testResults[m.allRows[0].key] || {}).pH === '2.2' && !m._reloadPending;
        }, null, { timeout: 10000 });
    });

    test('IndexedDB 를 못 쓸 때 흙토람 창 둘이 거의 같이 저장해도 서로의 입력을 지우지 않는다 (soil 리뷰 1)', async ({ page, context }) => {
        await context.addInitScript(() => { Object.defineProperty(window, 'indexedDB', { get: () => undefined }); });
        await page.goto('/soil/');
        await page.evaluate(({ y, logs, res, rk }) => {
            localStorage.clear();
            localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(logs));
            localStorage.setItem(rk, JSON.stringify(res));
        }, { y: YEAR, logs: [rec('s', '7'), rec('t', '8')], res: { ...results('s'), ...results('t') }, rk: RESULTS_KEY });
        const [h1, h2] = [await context.newPage(), await context.newPage()];
        for (const h of [h1, h2]) {
            await h.goto('/heuktoram/');
            await h.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.allRows?.length));
            expect(await h.evaluate(() => /** @type {any} */ (window).heuktoramManager._resultsSource)).toBe('ls');
        }
        // h2 가 바쁜 동안 h1 이 쓴다 — h2 의 localStorage 사본은 h1 의 쓰기를 아직 못 받았다
        const busy = h2.evaluate(() => {
            const t = Date.now(); while (Date.now() - t < 600) { /* 바쁜 창 */ }
            /** @type {any} */ (window).heuktoramManager.handleCellEdit('t_0_c0', 'pH', '6.1');
        });
        await h1.waitForTimeout(150);
        await h1.evaluate(() => /** @type {any} */ (window).heuktoramManager.handleCellEdit('s_0_c0', 'pH', '6.5'));
        await busy;
        await h1.waitForTimeout(500);
        const ls = await h1.evaluate((rk) => JSON.parse(localStorage.getItem(rk) || '{}'), RESULTS_KEY);
        expect(ls.s_0_c0?.pH, JSON.stringify(ls)).toBe('6.5');
        expect(ls.t_0_c0?.pH, JSON.stringify(ls)).toBe('6.1');
    });
});

test.describe('설정 「하위필지 접수」 와 결과 이동 (SAMPL-1-203 병합)', () => {
    /** 하위 지번이 없는 작물 둘 */
    const flat = () => rec('s', '7', { parcels: [{ ...rec('s', '7').parcels[0], subLots: [] }] });

    test('켠 PC 에서 새 하위 지번을 만들고 작물을 옮기면 결과도 그 작물을 따라간다', async ({ page }) => {
        const dialogs = [];
        await page.addInitScript(() => localStorage.setItem('app_soil_sublots', 'on'));
        await open(page, [flat()], { s_0_c0: { pH: '1.1' }, s_0_c1: { pH: '2.2' } });
        page.removeAllListeners('dialog');
        page.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });
        const pid = await page.evaluate(() => /** @type {any} */ (window).soilManager.parcels[0].id);
        await page.locator(`.sub-lot-input[data-id="${pid}"]`).fill('내성리 100-1');
        await page.locator(`.btn-add-sub-lot-icon[data-id="${pid}"]`).click();
        await page.locator('.btn-add-crop-compact').first().click();
        await page.waitForSelector('#cropAreaModal:not(.hidden)');
        const sel = page.locator('#sublot-select-1');
        const target = await sel.locator('option').evaluateAll((os) => os.map((o) => /** @type {any} */ (o).value).find((v) => v && v !== 'all' && v !== 'parent'));
        await sel.selectOption(String(target));
        await page.click('#confirmCropAreaBtn');
        await page.waitForSelector('#cropAreaModal.hidden', { state: 'attached' });
        await save(page);
        const logs = await page.evaluate((y) => JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]'), YEAR);
        const p0 = logs[0].parcels[0];
        expect({ top: p0.crops.map((/** @type {any} */ c) => c.name), sub: p0.subLots.map((/** @type {any} */ l) => l.crops.map((/** @type {any} */ c) => c.name)) })
            .toEqual({ top: ['고추'], sub: [['배추']] });
        const st = await stores(page);
        expect(st.ls, JSON.stringify(st)).toEqual({ s_0_c0: { pH: '1.1' }, s_0_s0_c0: { pH: '2.2' } });
        expect(st.idb).toEqual({ s_0_c0: { pH: '1.1' }, s_0_s0_c0: { pH: '2.2' } });
        expect(dialogs.filter((m) => m.includes('지워집니다')), JSON.stringify(dialogs)).toEqual([]);
    });

    test('지워질 결과 확인창의 번호는 목록·흙토람과 같은 하위 지번 번호다', async ({ page }) => {
        const dialogs = [];
        await open(page, [rec('s', '7')], results('s'));
        page.removeAllListeners('dialog');
        page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
        await page.evaluate(() => {   // 하위 지번 1의 무(4.4)를 지운다 — 하위 지번 작물 창 대신 폼 상태를 직접 고친다
            const m = /** @type {any} */ (window).soilManager;
            m.parcels[0].subLots[0].crops = m.parcels[0].subLots[0].crops.slice(0, 1);
        });
        await page.click('#navSubmitBtn');
        await expect.poll(() => dialogs.length).toBeGreaterThan(0);
        const msg = dialogs.find((m) => m.includes('지워집니다')) || '';
        expect(msg, JSON.stringify(dialogs)).toContain('7-1 무');
        expect(msg).not.toContain('7-3');
    });
});
