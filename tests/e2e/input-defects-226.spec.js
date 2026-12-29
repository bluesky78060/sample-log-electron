// @ts-check
// SAMPL-1-226: 토양 면적 단위·작물 지우기·엑셀 가져오기 값 보존
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
const { test, expect } = require('@playwright/test');

/** 모든 연도 칸에 저장된 레코드 (연도 비의존) */
async function stored(page, prefix) {
    return page.evaluate((p) => Object.keys(localStorage)
        .filter((k) => k.startsWith(p + '_'))
        .flatMap((k) => JSON.parse(localStorage.getItem(k) || '[]')), prefix);
}

async function openSoil(page) {
    page.on('dialog', (d) => d.accept().catch(() => {}));
    await page.goto('/soil/');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForFunction(() => !!(/** @type {any} */ (window).soilManager?.tableBody));
    await page.evaluate(() => { /** @type {any} */ (window).firebaseConfig = { isEnabled: () => false }; });
}

async function fillSoil(page, crop, area) {
    await page.selectOption('#purpose', { index: 1 });
    await page.fill('#name', '단위테스트');
    await page.fill('#phoneNumber', '010-0000-0226');
    await page.locator('.lot-address-input').first().fill('내성리 226');
    await page.locator('.crop-direct-input').first().fill(crop);
    await page.locator('.area-direct-input').first().fill(area);
}

test.describe('토양 인라인 작물 입력 (SAMPL-1-226)', () => {
    test('면적 입력 뒤 평을 누르면 평으로 저장된다', async ({ page }) => {
        await openSoil(page);
        await fillSoil(page, '고추', '500');
        await page.locator('.area-unit-toggle .unit-btn[data-value="pyeong"]').first().click();
        await page.click('#navSubmitBtn');
        await expect.poll(async () => (await stored(page, 'soilSampleLogs')).length).toBe(1);
        const [rec] = await stored(page, 'soilSampleLogs');
        expect(rec.parcels[0].crops[0]).toMatchObject({ name: '고추', area: '500', unit: 'pyeong' });
    });

    test('수정에서 작물·면적을 모두 지우면 옛 작물이 남지 않는다', async ({ page }) => {
        await openSoil(page);
        await fillSoil(page, '고추', '500');
        await page.click('#navSubmitBtn');
        await expect.poll(async () => (await stored(page, 'soilSampleLogs')).length).toBe(1);
        await page.click('#closeResultBtn');

        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody .btn-edit').first().click();
        await expect(page.locator('.crop-direct-input').first()).toHaveValue('고추');
        await page.locator('.crop-direct-input').first().fill('');
        await page.locator('.area-direct-input').first().fill('');
        await page.click('#navSubmitBtn');

        await expect.poll(async () => JSON.stringify(await stored(page, 'soilSampleLogs'))).not.toContain('고추');
        const recs = await stored(page, 'soilSampleLogs');
        expect(recs.length).toBe(1);
        expect(recs[0].parcels[0].crops).toEqual([]);
    });

    test('작물이 여럿인 필지는 첫 칸을 지워도 다른 작물을 잃지 않는다', async ({ page }) => {
        await openSoil(page);
        const crops = await page.evaluate(() => {
            const mgr = /** @type {any} */ (window).soilManager;
            const p = mgr.parcels[0];
            p.crops = [{ name: '고추', area: '500', unit: 'm2', code: '' }, { name: '배추', area: '300', unit: 'm2', code: '' }];
            mgr.syncFirstCropInputs(p.id);
            const crop = /** @type {HTMLInputElement} */ (document.querySelector(`.crop-direct-input[data-id="${p.id}"]`));
            const area = /** @type {HTMLInputElement} */ (document.querySelector(`.area-direct-input[data-id="${p.id}"]`));
            crop.value = ''; area.value = '';
            mgr.updateFirstCrop(p.id);
            return p.crops.map((c) => c.name);
        });
        expect(crops).toContain('배추');
    });
});
