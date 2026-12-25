// @ts-check
// 접수대장 내보내기 → 가져오기 왕복에서 작물별 면적·평 단위가 어떻게 되는지 고정한다 (SAMPL-1-207).
// 대장 형식은 바꾸지 않기로 했다(소유자 결정) — 이 테스트는 설명서에 적은 한계가 실제 동작과 같은지 본다.
const { test, expect } = require('@playwright/test');
const YEAR = new Date().getFullYear();

const rec = {
    id: 'r', receptionNumber: '5', date: `${YEAR}-03-01`, name: '왕복', phoneNumber: '010-0000-2070',
    address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접',
    subCategory: '밭', purpose: '일반재배', note: '', groupId: 'G-207', sampleBundleId: '',
    parcelIndex: 1, totalParcels: 1, isComplete: false,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    parcels: [{
        id: 'p', lotAddress: '내성리 5', isMountain: false, category: '밭', purpose: '일반재배', note: '',
        crops: [{ name: '고추', area: '100', unit: 'm2' }, { name: '배추', area: '50', unit: 'pyeong' }],
        subLots: [{ lotAddress: '내성리 5-1', crops: [{ name: '무', area: '10', unit: 'pyeong' }, { name: '파', area: '20', unit: 'm2' }] }],
    }],
    lotAddress: '내성리 5', area: '265', cropsDisplay: '고추, 배추',
};

/** 흙토람 행의 ㎡ 면적 — 내보내기(heuktoram-script.js)와 같은 환산 */
const heukArea = (page) => page.evaluate(() => {
    const m = /** @type {any} */ (window).heuktoramManager;
    return m.allRows.map((/** @type {any} */ r) => {
        const a = parseFloat(r.crop?.area) || 0;
        return { key: r.key, name: r.crop?.name, m2: r.crop?.unit === 'pyeong' ? Math.round(a * 3.3058) : a };
    });
});

test('대장 왕복: 작물별 면적은 첫 작물에 ㎡ 합으로 모이고, 필지·흙토람 합은 그대로다', async ({ page }) => {
    await page.goto('/soil/');
    await page.evaluate(({ y, logs }) => {
        localStorage.clear();
        localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(logs));
    }, { y: YEAR, logs: [rec] });
    await page.reload();
    await page.waitForFunction(() => !!(/** @type {any} */ (window).soilManager));

    await page.goto('/heuktoram/');
    await page.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.allRows?.length), null, { timeout: 15000 });
    const before = await heukArea(page);
    const sum = (/** @type {Array<{m2: number}>} */ rows) => rows.reduce((s, r) => s + r.m2, 0);

    await page.goto('/soil/');
    await page.waitForFunction(() => !!(/** @type {any} */ (window).soilManager));
    const exported = await page.evaluate(() => {
        const W = /** @type {any} */ (window);
        /** @type {any} */ let captured = null;
        const realJson = W.XLSX.utils.json_to_sheet;
        W.XLSX.utils.json_to_sheet = function (data) { captured = data; return realJson.apply(this, arguments); };
        W.XLSX.writeFile = function () {};
        W.soilManager.exportToExcel();
        return /** @type {Array<Record<string, any>>} */ (captured || []);
    });
    expect(exported.map((r) => `${r['접수번호']}|${r['작물']}|${r['면적(m²)']}`)).toEqual(['5|고추, 배추|265', '5-1|무, 파|53']);

    const restored = await page.evaluate((rows) => {
        const W = /** @type {any} */ (window);
        W.soilManager.sampleLogs = [];
        W.soilManager.saveLogs();
        const headers = Object.keys(rows[0]);
        const aoa = rows.map((r) => headers.map((h) => String(r[h] ?? '')));
        const imp = W.SoilResultImporter;
        imp._ensureBuilt();
        const mapping = imp._fns.computeAutoMapping(headers);
        imp._state.preview = imp._fns.computePreview({ rows: aoa, mapping, logs: [] });
        imp._state.cloudChecked = true;
        imp._commit();
        return W.soilManager.sampleLogs.map((/** @type {any} */ l) => ({ rn: l.receptionNumber, area: l.area, parcel: l.parcels[0] }));
    }, exported);
    const dump = JSON.stringify(restored);
    expect(restored.length, dump).toBe(1);
    const [r] = restored;
    // 필지 작물: 합 265㎡ 가 첫 작물(고추)에, 둘째(배추)는 빈 면적, 단위는 모두 ㎡
    expect(r.parcel.crops.map((/** @type {any} */ c) => `${c.name}:${c.area}:${c.unit || 'm2'}`), dump).toEqual(['고추:265:m2', '배추::m2']);
    expect(r.parcel.subLots[0].crops.map((/** @type {any} */ c) => `${c.name}:${c.area}:${c.unit || 'm2'}`), dump).toEqual(['무:53:m2', '파::m2']);
    expect(r.area, '레코드 면적(필지 합)').toBe('265');

    await page.goto('/heuktoram/');
    await page.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.allRows?.length), null, { timeout: 15000 });
    const after = await heukArea(page);
    expect(after.map((x) => `${x.name}:${x.m2}`), JSON.stringify(after)).toEqual(['고추:265', '배추:0', '무:53', '파:0']);
    expect(sum(after), `before=${JSON.stringify(before)}`).toBe(sum(before));
});
