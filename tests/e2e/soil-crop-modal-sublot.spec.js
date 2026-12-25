// @ts-check
// SAMPL-1-207 D2·D3 (soil PR #15 리뷰 2·3): 상위 작물 창을 열고 확인만 눌러도 하위필지 작물이 바뀌는가.
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저. 합성 자료만 쓴다.
const { test, expect } = require('@playwright/test');

const YEAR = new Date().getFullYear();

/** 상위 작물 없이 하위필지에만 작물이 있는 접수 */
function rec(subCrops) {
    return {
        id: 's', receptionNumber: '7', date: `${YEAR}-03-01`, name: '작물창시험', phoneNumber: '010-0000-2071',
        address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접',
        subCategory: '밭', purpose: '일반재배', note: '', groupId: 'G-s', sampleBundleId: '',
        parcelIndex: 1, totalParcels: 1, isComplete: false, mailDate: '',
        createdAt: `${YEAR}-03-01T00:00:00.000Z`, updatedAt: `${YEAR}-03-01T00:00:00.000Z`,
        parcels: [{ id: 'z-s', lotAddress: '내성리 100', isMountain: false, crops: [],
            subLots: [{ lotAddress: '내성리 100-1', crops: subCrops }], category: '밭', purpose: '일반재배', note: '' }],
        lotAddress: '내성리 100', area: '0', cropsDisplay: '-'
    };
}

async function openEditAndConfirmParentCrops(page, log) {
    page.on('dialog', (d) => d.accept());
    await page.goto('/soil/');
    await page.evaluate(({ y, log }) => {
        localStorage.clear();
        localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify([log]));
    }, { y: YEAR, log });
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
    await page.locator('.btn-add-crop-compact').first().click();       // 상위 작물 창
    await page.waitForSelector('#cropAreaModal:not(.hidden)');
    await page.click('#confirmCropAreaBtn');                            // 아무것도 바꾸지 않고 확인
    await page.waitForSelector('#cropAreaModal.hidden', { state: 'attached' });
    await page.click('#navSubmitBtn');
    await page.waitForSelector('#listView.active', { timeout: 15000 });
    return page.evaluate((y) => JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]')[0].parcels[0], YEAR);
}

test.describe('상위 작물 창 확인만으로 하위필지 작물이 바뀌지 않는다 (SAMPL-1-207 D)', () => {
    test('하위필지의 「10평」은 평 그대로다 (soil PR #15 리뷰 2)', async ({ page }) => {
        const p = await openEditAndConfirmParentCrops(page, rec([{ name: '마늘', area: '10', unit: 'pyeong' }]));
        expect(p.subLots[0].crops.map((/** @type {any} */ c) => `${c.name}|${c.area}|${c.unit}`)).toEqual(['마늘|10|pyeong']);
        expect(p.crops.filter((/** @type {any} */ c) => c.name)).toEqual([]);
    });

    test('상위에 빈 작물 행이 있어도 하위필지의 「10평」은 평 그대로다 — 단위는 걸러지기 전 행 번호로 읽는다', async ({ page }) => {
        const log = rec([{ name: '마늘', area: '10', unit: 'pyeong' }]);
        log.parcels[0].crops = /** @type {any} */ ([{ name: '', area: '', unit: 'm2' }]);
        const p = await openEditAndConfirmParentCrops(page, log);
        expect(p.subLots[0].crops.map((/** @type {any} */ c) => `${c.name}|${c.area}|${c.unit}`)).toEqual(['마늘|10|pyeong']);
    });

    test('면적이 빈 하위필지 작물도 지워지지 않는다 (soil PR #15 리뷰 3)', async ({ page }) => {
        const p = await openEditAndConfirmParentCrops(page, rec([{ name: '마늘', area: '30', unit: 'm2' }, { name: '무', area: '', unit: 'm2' }]));
        expect(p.subLots[0].crops.map((/** @type {any} */ c) => c.name)).toEqual(['마늘', '무']);
    });
});
