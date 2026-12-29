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
});

// ── 수정 화면에서 첫 작물 칸을 비우는 경로 (리뷰 후속: 이름만 지움 / 작물 여럿) ──

/** 한 필지 한 작물 레코드 — 작물 여럿은 작물마다 레코드(321, 321-1)로 나뉜 모양 */
function soilRec(y, id, rn, crop, area) {
    return {
        id, receptionNumber: rn, date: `${y}-03-01`, name: '첫칸테스트', phoneNumber: '010-0000-0226',
        address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접',
        subCategory: '밭', purpose: '일반재배', note: '', groupId: 'G-226', sampleBundleId: '',
        parcelIndex: 1, totalParcels: 1, isComplete: false, mailDate: '',
        createdAt: `${y}-03-01T00:00:00.000Z`, updatedAt: `${y}-03-01T00:00:00.000Z`,
        parcels: [{ id: `z-${id}`, lotAddress: '내성리 226', isMountain: false, subLots: [],
            crops: [{ name: crop, area, unit: 'm2' }], category: '밭', purpose: '일반재배', note: '' }],
        lotAddress: '내성리 226', area, cropsDisplay: crop,
    };
}

/**
 * rows: [[id, 접수번호, 작물, 면적]...]를 시드하고 첫 접수의 수정 화면을 연다.
 * 확인창 문구는 dialogs에 모으고 answer가 false면 취소한다.
 */
async function seedAndEdit(page, rows, results, dialogs, answer = (/** @type {string} */ _m) => true) {
    page.on('dialog', (d) => { dialogs.push(d.message()); return answer(d.message()) ? d.accept() : d.dismiss(); });
    await page.goto('/soil/');
    await page.waitForFunction(() => !!(/** @type {any} */ (window).soilManager?.tableBody));
    const y = await page.evaluate(() => /** @type {any} */ (window).soilManager.selectedYear);
    await page.evaluate(({ y, logs, results }) => {
        const mgr = /** @type {any} */ (window).soilManager;
        localStorage.clear();
        localStorage.setItem(mgr.getStorageKey(y), JSON.stringify(logs));
        localStorage.setItem(`soilTestResults_${y}`, JSON.stringify(results));
    }, { y, logs: rows.map(([id, rn, crop, area]) => soilRec(y, id, rn, crop, area)), results });
    await page.reload();
    await page.waitForFunction(() => !!(/** @type {any} */ (window).soilManager?.tableBody));
    await page.evaluate(() => {
        const W = /** @type {any} */ (window);
        W.firebaseConfig = { isEnabled: () => false };
        W.soilManager.firebaseDeleteRecords = () => {};
        W.soilManager.firebaseSaveRecords = () => {};
    });
    await page.click('.nav-btn[data-view="list"]');
    await page.locator('#logTableBody .btn-edit').first().click();
    await page.waitForSelector('.parcel-card', { state: 'visible' });
}

/** 흙토람 화면: 작물 이름 → 그 행의 pH */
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

const TWO = [['a', '321', '고추', '500'], ['b', '321-1', '배추', '300']];

test.describe('첫 작물 칸 비우기 (SAMPL-1-226 리뷰 후속)', () => {
    test('(가) 작물 하나에서 이름만 지우고 면적을 남기면 안내하고 저장하지 않는다', async ({ page }) => {
        const dialogs = [];
        await seedAndEdit(page, [['a', '321', '고추', '500']], {}, dialogs);
        const before = JSON.stringify(await stored(page, 'soilSampleLogs'));
        await page.locator('.crop-direct-input').first().fill('');
        await page.click('#navSubmitBtn');
        await expect(page.locator('.toast').last()).toContainText('작물명');
        expect(JSON.stringify(await stored(page, 'soilSampleLogs')), '조용히 저장됐다').toBe(before);
        expect(await page.evaluate(() => !!(/** @type {any} */ (window).soilManager.editingGroupIds?.length
            || /** @type {any} */ (window).soilManager.editingId)), '수정 모드가 풀렸다').toBe(true);
    });

    test('(나) 작물 여럿에서 첫 칸을 다 지우면 고추만 지워지고 배추·배추의 검정결과는 남는다', async ({ page }) => {
        const dialogs = [];
        await seedAndEdit(page, TWO, { a_0_c0: { pH: '1.1' }, b_0_c0: { pH: '2.2' } }, dialogs);
        await expect(page.locator('.crop-direct-input').first()).toHaveValue('고추');
        await page.locator('.crop-direct-input').first().fill('');
        await page.locator('.area-direct-input').first().fill('');
        await page.click('#navSubmitBtn');
        await page.waitForSelector('#listView.active', { timeout: 15000 });

        const recs = await stored(page, 'soilSampleLogs');
        expect(JSON.stringify(recs), '고추가 남았다').not.toContain('고추');
        expect(recs.map((r) => [r.id, String(r.receptionNumber), r.parcels[0].crops.map((c) => `${c.name} ${c.area}`)]))
            .toEqual([['b', '321', ['배추 300']]]);
        // 결과가 있는 고추를 지우는 것은 조용히 넘어가지 않는다
        expect(dialogs.join('\n')).toContain('검정결과');
        const ph = await heuktoramPH(page);
        expect(Object.entries(ph), JSON.stringify(ph)).toEqual([['배추', '2.2']]);
    });

    test('(나) 결과 손실 확인을 취소하면 아무것도 지우지 않는다', async ({ page }) => {
        const dialogs = [];
        await seedAndEdit(page, TWO, { a_0_c0: { pH: '1.1' }, b_0_c0: { pH: '2.2' } }, dialogs,
            (m) => !m.includes('검정결과'));
        const before = JSON.stringify(await stored(page, 'soilSampleLogs'));
        await page.locator('.crop-direct-input').first().fill('');
        await page.locator('.area-direct-input').first().fill('');
        await page.click('#navSubmitBtn');
        await expect.poll(() => dialogs.some((m) => m.includes('검정결과'))).toBe(true);
        expect(JSON.stringify(await stored(page, 'soilSampleLogs'))).toBe(before);
    });

    test('(나) 첫 칸을 비운 뒤 새 이름을 쓰면 배추를 덮지 않고 첫 작물이 바뀐다', async ({ page }) => {
        const dialogs = [];
        await seedAndEdit(page, TWO, {}, dialogs);
        await page.locator('.crop-direct-input').first().fill('');
        await page.locator('.area-direct-input').first().fill('');
        await page.locator('.crop-direct-input').first().fill('마늘');
        await page.locator('.area-direct-input').first().fill('200');
        await page.click('#navSubmitBtn');
        await page.waitForSelector('#listView.active', { timeout: 15000 });
        const recs = (await stored(page, 'soilSampleLogs'))
            .map((r) => [String(r.receptionNumber), r.parcels[0].crops.map((c) => `${c.name} ${c.area}`)])
            .sort();
        expect(recs).toEqual([['321', ['마늘 200']], ['321-1', ['배추 300']]]);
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
