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
        // 지운 하위 지번의 마늘·무는 상위 지번 작물로 되돌아온다(그 둘의 결과는 지번이 바뀌어 비는 것이 맞다)
        await page.locator('.remove-sub-lot').first().click();
        await save(page);
        const ph = await heuktoramPH(page);
        expect(ph['상추'], JSON.stringify(ph)).toBe('6.6');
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
        // 하위 지번을 지웠으니 마늘·무는 상위 지번 작물로 돌아오고, 그 결과는 지번이 바뀌어 비는 것이 맞다
        expect(ph['고추'], JSON.stringify(ph)).toBe('1.1');
        expect(ph['배추'], JSON.stringify(ph)).toBe('2.2');
    });
});

