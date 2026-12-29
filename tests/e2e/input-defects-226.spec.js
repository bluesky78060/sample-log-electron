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

// 실제 파일 입력 경로로 넣는다 (excel-import-dup-check.spec.js와 같은 방식)
async function importSheet(page, aoa) {
    await page.evaluate((rows) => {
        const X = /** @type {any} */ (window).XLSX;
        const wb = X.utils.book_new();
        X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(rows), 'Sheet1');
        const out = X.write(wb, { bookType: 'xlsx', type: 'array' });
        const file = new File([out], 'import.xlsx',
            { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        const dt = new DataTransfer();
        dt.items.add(file);
        const input = /** @type {any} */ (document.getElementById('excelImportInput'));
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }, aoa);
    const modal = page.locator('#excelImportModal');
    await expect(modal).not.toHaveClass(/hidden/);
    await page.click('#excelImportNextBtn');
    await page.click('#excelImportNextBtn');
    await page.click('#excelImportNextBtn');
    await expect(modal).toHaveClass(/hidden/);
}

// 시간대가 UTC보다 늦은 곳에서도 하루 밀리지 않아야 한다
test.describe('엑셀 가져오기 값 보존 (SAMPL-1-226)', () => {
    test.use({ timezoneId: 'America/Los_Angeles' });

    test('토양: 날짜 셀(시리얼)·텍스트 면적 "1,200"·숫자 접수번호·전화번호', async ({ page }) => {
        await openSoil(page);
        await importSheet(page, [
            ['접수번호', '접수일자', '전화번호', '필지 주소', '작물', '면적'],
            [46086, 46086.750601851854, 46087, '내성리 1', '고추', '1,200'],
            [46088, 46086, 46089, '내성리 2', '배추', 300],
        ]);
        const recs = (await stored(page, 'soilSampleLogs'))
            .sort((a, b) => Number(a.receptionNumber) - Number(b.receptionNumber));
        expect(recs.map((r) => [String(r.receptionNumber), r.date, String(r.phoneNumber), String(r.area)])).toEqual([
            ['46086', '2026-03-05', '46087', '1200'],
            ['46088', '2026-03-05', '46089', '300'],
        ]);
    });

    test('수질: 날짜 셀(시리얼)이 날짜로 저장된다', async ({ page }) => {
        page.on('dialog', (d) => d.accept().catch(() => {}));
        await page.goto('/water/');
        await page.evaluate(() => localStorage.clear());
        await page.reload();
        await page.waitForLoadState('networkidle');
        await page.waitForFunction(() => typeof (/** @type {any} */ (window).waterManager) !== 'undefined');
        await page.evaluate(() => { /** @type {any} */ (window).firebaseConfig = { isEnabled: () => false }; });
        await importSheet(page, [
            ['접수번호', '접수일자', '성명', '연락처', '채취장소'],
            [46086, 46086.750601851854, '홍길동', 46087, '봉화읍 내성리 1'],
        ]);
        const recs = await stored(page, 'waterSampleLogs');
        expect(recs.map((r) => [String(r.receptionNumber), r.date, String(r.phoneNumber)]))
            .toEqual([['46086', '2026-03-05', '46087']]);
    });
});
