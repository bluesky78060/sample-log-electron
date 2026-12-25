// @ts-check
// SAMPL-1-203: 설정 「하위필지 접수」 + 옛 하위필지 결함 화면 경로
//
// 진짜 화면 경로를 탄다: 설정 체크박스·등록 버튼·목록 완료/삭제 버튼·등록결과 창·엑셀 내보내기.
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
const { test, expect } = require('@playwright/test');

const EXPECTED_VERSION = require('../../package.json').version;
const YEAR = new Date().getFullYear();

/** @param {import('@playwright/test').Page} page @param {{logs?: Array<Object>, sublots?: boolean}} [opt] */
async function openSoil(page, opt = {}) {
    await page.goto('/soil/');
    await page.evaluate(({ y, logs, sublots }) => {
        localStorage.clear();
        if (logs) localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(logs));
        if (sublots) localStorage.setItem('app_soil_sublots', 'on');
    }, { y: YEAR, logs: opt.logs || null, sublots: !!opt.sublots });
    await page.reload();
    await page.waitForFunction(() => !!(/** @type {any} */ (window).soilManager) && !!(/** @type {any} */ (window).SubLotSetting),
        { timeout: 15000 });
    expect(await page.evaluate(() => /** @type {any} */ (window).APP_VERSION),
        'docs/의 APP_VERSION이 package.json과 다르다 — `npm run build`를 잊었다').toBe(EXPECTED_VERSION);
}

/** 상위 작물 2개(㎡·평) + 하위1 작물 2개 + 하위2 평 작물 1개 */
function sublotRec() {
    const now = new Date().toISOString();
    return {
        id: 'SL-1', receptionNumber: '5', date: `${YEAR}-03-01`, name: '하위필지시험', phoneNumber: '010-0000-2030',
        address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접',
        subCategory: '밭', purpose: '일반재배', note: '', groupId: 'G-203', sampleBundleId: '',
        parcelIndex: 1, totalParcels: 1, isComplete: false, createdAt: now, updatedAt: now,
        parcels: [{ id: 'z-sl', lotAddress: '내성리 100', isMountain: true,
            crops: [{ name: '고추', area: '100', unit: 'm2' }, { name: '배추', area: '50', unit: 'pyeong' }],
            subLots: [
                { lotAddress: '내성리 100-1', crops: [{ name: '마늘', area: '30', unit: 'm2' }, { name: '무', area: '20', unit: 'm2' }] },
                { lotAddress: '내성리 100-2', crops: [{ name: '깨', area: '10', unit: 'pyeong' }] },
            ],
            category: '밭', purpose: '일반재배', note: '' }],
        lotAddress: '내성리 100', area: '265', cropsDisplay: '고추, 배추'
    };
}

/** 진짜 내보내기를 부르고 json_to_sheet 인자만 가로챈다 */
async function capture(page, method) {
    return page.evaluate((m) => {
        const W = /** @type {any} */ (window);
        let captured = null;
        const realJson = W.XLSX.utils.json_to_sheet;
        const realWrite = W.XLSX.writeFile;
        W.XLSX.utils.json_to_sheet = function (data) { captured = data; return realJson.apply(this, arguments); };
        W.XLSX.writeFile = function () { /* 파일로 쓰지 않는다 */ };
        try { W.soilManager[m](); } finally { W.XLSX.utils.json_to_sheet = realJson; W.XLSX.writeFile = realWrite; }
        return captured;
    }, method);
}

test.describe('설정 「하위필지 접수」 (SAMPL-1-203)', () => {
    test('설정 화면 체크박스가 PC 저장소에 켜고 끈다(기본 끔)', async ({ page }) => {
        await page.goto('/settings/');
        await page.evaluate(() => localStorage.removeItem('app_soil_sublots'));
        await page.reload();
        const box = page.locator('#subLotSettingToggle');
        await expect(box).not.toBeChecked();
        await box.check();
        expect(await page.evaluate(() => localStorage.getItem('app_soil_sublots'))).toBe('on');
        await page.reload();
        await expect(page.locator('#subLotSettingToggle')).toBeChecked();
        await page.locator('#subLotSettingToggle').uncheck();
        expect(await page.evaluate(() => localStorage.getItem('app_soil_sublots'))).toBeNull();
    });

    test('끄면 새 접수에 입력칸이 없고, 켜면 모든 필지 카드에 생긴다', async ({ page }) => {
        await openSoil(page);
        await expect(page.locator('.sub-lot-input')).toHaveCount(0);
        await openSoil(page, { sublots: true });
        await expect(page.locator('.sub-lot-input')).toHaveCount(1);
        await page.click('#addParcelBtn');
        await expect(page.locator('.sub-lot-input')).toHaveCount(2);
    });

    test('끈 상태에서도 기존 하위필지는 수정 화면에 보인다', async ({ page }) => {
        await openSoil(page, { logs: [sublotRec()] });
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody .btn-edit').first().click();
        await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).soilManager.editingId)).toBe('SL-1');
        await expect(page.locator('.sub-lot-input')).toHaveCount(1);
        await expect(page.locator('.sub-lot-card')).toHaveCount(2);
    });

    test('켠 상태에서 하위필지와 「한 시료 묶음」을 같은 접수에 등록한다 — 등록결과에 하위필지 번호·작물·면적', async ({ page }) => {
        await openSoil(page, { sublots: true });
        await page.evaluate(() => {
            const set = (id, v) => {
                const el = /** @type {any} */ (document.getElementById(id));
                if (el) { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }
            };
            set('receptionMethod', '방문');
            set('name', '하위묶음');
            set('phoneNumber', '010-1234-5678');
            const purpose = /** @type {any} */ (document.getElementById('purpose'));
            if (purpose && purpose.options.length > 1) {
                purpose.selectedIndex = 1;
                purpose.dispatchEvent(new Event('change', { bubbles: true }));
            }
        });
        for (let i = 0; i < 2; i++) {
            if (i > 0) await page.click('#addParcelBtn');
            await page.locator('.lot-address-input').nth(i).fill(`내성리 ${10 + i}`);
            await page.locator('.crop-direct-input').nth(i).fill('고추');
            await page.locator('.area-direct-input').nth(i).fill('100');
        }
        const ids = await page.evaluate(() => /** @type {any} */ (window).soilManager.parcels.map((p) => p.id));
        await page.locator(`.sub-lot-input[data-id="${ids[0]}"]`).fill('내성리 10-1');
        await page.locator(`.btn-add-sub-lot-icon[data-id="${ids[0]}"]`).click();
        await expect(page.locator(`#subLots-${ids[0]} .sub-lot-card`)).toHaveCount(1);
        // 하위필지 작물은 하위필지 카드의 작물 추가로 넣는다(저장 형식 그대로)
        await page.evaluate((pid) => {
            const mgr = /** @type {any} */ (window).soilManager;
            mgr.parcels.find((p) => p.id === pid).subLots[0].crops = [{ name: '깨', area: '10', unit: 'pyeong' }];
        }, ids[0]);
        await page.check('input[name="sampleBundleMode"][value="bundle"]');
        for (const id of ids) await page.locator(`#parcel-bundle-${id}`).selectOption('1');
        await page.click('#navSubmitBtn');

        await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).soilManager.sampleLogs.length),
            { timeout: 15000 }).toBe(2);
        const logs = await page.evaluate(() => /** @type {any} */ (window).soilManager.sampleLogs
            .map((l) => ({ rn: l.receptionNumber, b: l.sampleBundleId, subs: l.parcels[0].subLots.map((s) => s.lotAddress) }))
            .sort((a, b) => a.rn.localeCompare(b.rn, undefined, { numeric: true })));
        expect(logs[0].subs).toEqual(['내성리 10-1']);
        expect(logs[0].b).not.toBe('');
        expect(logs[0].b, '같은 묶음').toBe(logs[1].b);

        const modal = page.locator('#registrationResultModal');
        await expect(modal).toContainText(`필지 1 · 접수번호 ${logs[0].rn}`);
        await expect(modal).toContainText(`하위필지 ${logs[0].rn}-1 · 내성리 10-1`);
        await expect(modal.locator('.sublot-result .crop-tag')).toHaveText(['깨: 10 평']);

        const rows = /** @type {Array<any>} */ (await capture(page, 'exportRegistrationResult'));
        const sub = rows.find((r) => r['항목'] === `  하위필지 ${logs[0].rn}-1`);
        expect(sub, JSON.stringify(rows)).toBeTruthy();
        expect(sub['내용']).toBe('내성리 10-1 — 깨 (10 평)');
    });
});

test.describe('목록 하위 행 (SAMPL-1-203)', () => {
    test('하위 행에는 선택·완료·삭제가 없고, 무엇에 딸렸는지 적혀 있다', async ({ page }) => {
        await openSoil(page, { logs: [sublotRec()] });
        await page.click('.nav-btn[data-view="list"]');
        await expect(page.locator('#logTableBody tr[data-id="SL-1"]')).toHaveCount(3);
        await expect(page.locator('#logTableBody .row-checkbox')).toHaveCount(1);
        await expect(page.locator('#logTableBody .btn-complete')).toHaveCount(1);
        await expect(page.locator('#logTableBody .btn-delete')).toHaveCount(1);
        await expect(page.locator('#logTableBody .btn-edit')).toHaveCount(3);
        const marks = page.locator('#logTableBody .attached-mark');
        await expect(marks).toHaveCount(2);
        await expect(marks.first()).toHaveAttribute('title', /접수 5에 딸린 행/);
        await expect(page.locator('#logTableBody tr.attached-row td.col-num')).toHaveText(['5-1', '5-2']);

        // 전체 선택해도 접수는 1건이다
        await page.locator('#selectAll').check();
        expect(await page.evaluate(() => /** @type {any} */ (window).getSelectedIds())).toEqual(['SL-1']);
    });

    test('첫 행 완료가 하위 행 색도 바꾼다', async ({ page }) => {
        await openSoil(page, { logs: [sublotRec()] });
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody .btn-complete').click();
        await expect(page.locator('#logTableBody tr.row-completed')).toHaveCount(3);
    });

    test('첫 행 삭제 확인창이 함께 지워질 하위필지를 적고, 취소하면 남는다', async ({ page }) => {
        await openSoil(page, { logs: [sublotRec()] });
        await page.click('.nav-btn[data-view="list"]');
        let message = '';
        page.once('dialog', (d) => { message = d.message(); d.dismiss(); });
        await page.locator('#logTableBody .btn-delete').click();
        await expect.poll(() => message).toContain('하위필지 2개(5-1, 5-2)도 함께 삭제');
        expect(await page.evaluate(() => /** @type {any} */ (window).soilManager.sampleLogs.length)).toBe(1);
    });

    test('대장 엑셀 면적은 평을 ㎡로 환산한 합이다', async ({ page }) => {
        await openSoil(page, { logs: [sublotRec()] });
        const rows = /** @type {Array<any>} */ (await capture(page, 'exportToExcel'));
        const byNo = Object.fromEntries(rows.map((r) => [r['접수번호'], r]));
        expect(byNo['5']['면적(m²)']).toBe(100 + Math.round(50 * 3.3058));
        expect(byNo['5']['필지 주소']).toBe('내성리 100 (산)');
        expect(byNo['5-1']['면적(m²)']).toBe(50);
        expect(byNo['5-2']['면적(m²)']).toBe(Math.round(10 * 3.3058));
    });
});
