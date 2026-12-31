// @ts-check
// SAMPL-1-201: 그룹 수정에서 필지 카드가 원래 레코드를 잇는가.
//
// 결함: 옛 레코드를 카드 순서(index+1)로 짝지어, 앞 지번을 지우면 뒤 지번이 앞 지번의
// id·검정결과·우편발송일자·완료를 물려받았다(결과는 id 키라 id가 옮겨지면 결과도 옮겨진다).
// 진짜 화면 경로: 목록 [수정] → 카드 [삭제]/작물 지우기/[필지 추가] → 저장 → 삭제 확인창.
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
const { test, expect, thisYear } = require('./helpers/fixtures');

const YEAR = thisYear();
const RESULTS_KEY = `soilTestResults_${YEAR}`;

/** 접수 레코드 시드 (같은 접수 G-201) */
function rec(id, rn, lot, over = {}) {
    const crop = over.crop || '고추';
    delete over.crop;
    return Object.assign({
        id, receptionNumber: rn, date: `${YEAR}-03-01`, name: '신원테스트', phoneNumber: '010-0000-2010',
        address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접',
        subCategory: '밭', purpose: '일반재배', note: '', groupId: 'G-201', sampleBundleId: '',
        parcelIndex: 1, totalParcels: 1, isComplete: false, mailDate: '',
        createdAt: `${YEAR}-03-01T00:00:00.000Z`, updatedAt: `${YEAR}-03-01T00:00:00.000Z`,
        parcels: [{ id: `z-${id}`, lotAddress: lot, isMountain: false, subLots: [],
            crops: [{ name: crop, area: '100', unit: 'm2' }], category: '밭', purpose: '일반재배', note: '' }],
        lotAddress: lot, area: '100', cropsDisplay: crop
    }, over);
}

/**
 * 시드 후 열고, 클라우드 쓰기·삭제 호출을 가로챈다(Firestore 없이 무엇을 지우려 했는지 본다).
 * @param {import('@playwright/test').Page} page @param {Array<Object>} logs @param {Record<string, any>} results
 */
async function open(page, logs, results) {
    await page.goto('/soil/');
    await page.evaluate(({ y, logs, results, rk }) => {
        localStorage.clear();
        localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(logs));
        localStorage.setItem(rk, JSON.stringify(results));
    }, { y: YEAR, logs, results, rk: RESULTS_KEY });
    await page.reload();
    await page.waitForFunction(() => !!(/** @type {any} */ (window).soilManager), null, { timeout: 15000 });
    await page.evaluate(() => {
        const W = /** @type {any} */ (window);
        W.__deleted = [];
        W.__saved = [];
        W.soilManager.firebaseDeleteRecords = (ids) => { W.__deleted.push(...ids.map(String)); };
        W.soilManager.firebaseSaveRecords = (l) => { W.__saved.push(...(Array.isArray(l) ? l : [l]).map((x) => String(x.id))); };
    });
}

/** 보이는 아무 행의 [수정] — 완료 행은 목록 기본 필터에서 숨지만 그룹 수정은 그룹 전체를 연다 */
async function openGroupEdit(page) {
    await page.click('.nav-btn[data-view="list"]');
    await page.locator('#logTableBody .btn-edit').first().click();
    await page.waitForSelector('.parcel-card', { state: 'visible' });
}

/** 저장하고 목록으로 돌아올 때까지 기다린다 */
async function save(page) {
    await page.click('#navSubmitBtn');
    await page.waitForSelector('#listView.active', { timeout: 15000 });
}

/** 저장본 — 지번(·작물) → 신원 */
async function saved(page) {
    return page.evaluate(({ y, rk }) => {
        const logs = JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]');
        const res = JSON.parse(localStorage.getItem(rk) || '{}');
        const W = /** @type {any} */ (window);
        return {
            rows: logs.map((/** @type {any} */ l) => ({
                key: `${l.lotAddress}/${l.cropsDisplay}`, id: String(l.id), rn: l.receptionNumber,
                mail: l.mailDate || '', done: !!l.isComplete, b: l.sampleBundleId || '', pH: (res[`${l.id}_0_c0`] || {}).pH || ''
            })).sort((/** @type {any} */ a, /** @type {any} */ b) => a.key.localeCompare(b.key)),
            deleted: [...W.__deleted].sort(),
            savedIds: [...W.__saved].sort()
        };
    }, { y: YEAR, rk: RESULTS_KEY });
}

/** 흙토람 화면에서 접수번호 → 보이는 pH (번호가 다시 매겨진 뒤 결과가 따라갔는가) */
async function heuktoramPH(page) {
    await page.goto('/heuktoram/');
    await page.waitForFunction(() => {
        const m = /** @type {any} */ (window).heuktoramManager;
        return !!(m && m.allRows && m.allRows.length);
    }, null, { timeout: 15000 });
    return page.evaluate(() => {
        const m = /** @type {any} */ (window).heuktoramManager;
        return Object.fromEntries(m.allRows.map((/** @type {any} */ r) =>
            [`${r.log.receptionNumber}:${r.log.lotAddress}`, (m.testResults[r.key] || {}).pH || '']));
    });
}

const three = () => [
    rec('a', '1', '내성리 900', { parcelIndex: 1, totalParcels: 3, mailDate: `${YEAR}-04-01`, isComplete: true }),
    rec('b', '2', '내성리 901', { parcelIndex: 2, totalParcels: 3, mailDate: `${YEAR}-04-02` }),
    rec('c', '3', '내성리 902', { parcelIndex: 3, totalParcels: 3, mailDate: `${YEAR}-04-03`, isComplete: true }),
];
const threeResults = { a_0_c0: { pH: '1.1' }, b_0_c0: { pH: '2.2' }, c_0_c0: { pH: '3.3' } };

test.describe('그룹 수정 — 카드가 원래 레코드를 잇는다 (SAMPL-1-201)', () => {
    test('첫 지번을 지우면 남은 지번은 자기 id·결과·우편발송일자·완료를 지키고, 지운 지번만 삭제된다', async ({ page }) => {
        page.on('dialog', (d) => d.accept());
        await open(page, three(), threeResults);
        await openGroupEdit(page);
        await page.locator('.btn-remove-parcel').nth(0).click();
        await save(page);
        const s = await saved(page);
        const dump = JSON.stringify(s);
        expect(s.rows, dump).toEqual([
            { key: '내성리 901/고추', id: 'b', rn: '2', mail: `${YEAR}-04-02`, done: false, b: '', pH: '2.2' },
            { key: '내성리 902/고추', id: 'c', rn: '3', mail: `${YEAR}-04-03`, done: true, b: '', pH: '3.3' },
        ]);
        expect(s.deleted, '삭제 대상은 지운 지번의 id뿐').toEqual(['a']);
        expect(s.savedIds).toEqual(['b', 'c']);
        // 남은 지번은 원래 번호를 지킨다 (SAMPL-1-230 감사 4) — 결과도 지번을 따라간다
        expect(await heuktoramPH(page)).toEqual({ '2:내성리 901': '2.2', '3:내성리 902': '3.3' });
    });

    test('가운데 지번을 지워도 뒤 지번이 앞 지번의 신원을 받지 않는다', async ({ page }) => {
        page.on('dialog', (d) => d.accept());
        await open(page, three(), threeResults);
        await openGroupEdit(page);
        await page.locator('.btn-remove-parcel').nth(1).click();
        await save(page);
        const s = await saved(page);
        expect(s.rows.map((r) => `${r.key}=${r.id}:${r.rn}:${r.pH}:${r.mail}:${r.done}`), JSON.stringify(s)).toEqual([
            `내성리 900/고추=a:1:1.1:${YEAR}-04-01:true`,
            `내성리 902/고추=c:3:3.3:${YEAR}-04-03:true`,
        ]);
        expect(s.deleted).toEqual(['b']);
    });

    test('지번을 지우고 새 지번을 더하면 새 지번은 새 id다 (지운 지번의 신원을 받지 않는다)', async ({ page }) => {
        page.on('dialog', (d) => d.accept());
        await open(page, three().slice(0, 2).map((l) => ({ ...l, totalParcels: 2 })), threeResults);
        await openGroupEdit(page);
        await page.locator('.btn-remove-parcel').nth(0).click();
        await page.click('#addParcelBtn');
        await page.locator('.lot-address-input').nth(1).fill('내성리 905');
        await page.locator('.crop-direct-input').nth(1).fill('배추');
        await page.locator('.area-direct-input').nth(1).fill('100');
        await save(page);
        const s = await saved(page);
        const dump = JSON.stringify(s);
        const byKey = Object.fromEntries(s.rows.map((r) => [r.key, r]));
        expect(byKey['내성리 901/고추']?.id, dump).toBe('b');
        expect(byKey['내성리 901/고추']?.pH, dump).toBe('2.2');
        const added = byKey['내성리 905/배추'];
        expect(added, dump).toBeTruthy();
        expect(['a', 'b'], `🚨 새 지번이 옛 id를 받았다: ${dump}`).not.toContain(added.id);
        expect(added.mail, dump).toBe('');
        expect(added.done, dump).toBe(false);
        expect(added.pH, dump).toBe('');
        expect(s.deleted).toEqual(['a']);
    });

    test('작물 분할(5·5-1) 필지 앞의 지번을 지워도 작물마다 자기 레코드를 잇는다', async ({ page }) => {
        page.on('dialog', (d) => d.accept());
        await open(page, [
            rec('a', '1', '내성리 900', { parcelIndex: 1, totalParcels: 3 }),
            rec('b1', '2', '내성리 901', { parcelIndex: 2, totalParcels: 3, cropIndex: 1, crop: '고추', mailDate: `${YEAR}-05-01` }),
            rec('b2', '2-1', '내성리 901', { parcelIndex: 2, totalParcels: 3, cropIndex: 2, crop: '배추', isComplete: true }),
            rec('c', '3', '내성리 902', { parcelIndex: 3, totalParcels: 3 }),
        ], { a_0_c0: { pH: '1.1' }, b1_0_c0: { pH: '2.1' }, b2_0_c0: { pH: '2.2' }, c_0_c0: { pH: '3.3' } });
        await openGroupEdit(page);
        await expect(page.locator('.parcel-card')).toHaveCount(3);
        await page.locator('.btn-remove-parcel').nth(0).click();
        await save(page);
        const s = await saved(page);
        expect(s.rows.map((r) => `${r.key}=${r.id}:${r.rn}:${r.pH}:${r.mail}:${r.done}`), JSON.stringify(s)).toEqual([
            `내성리 901/고추=b1:2:2.1:${YEAR}-05-01:false`,
            '내성리 901/배추=b2:2-1:2.2::true',
            '내성리 902/고추=c:3:3.3::false',
        ]);
        expect(s.deleted).toEqual(['a']);
    });

    test('분할 필지의 첫 작물을 지우면 남은 작물이 지운 작물의 신원을 받지 않는다', async ({ page }) => {
        page.on('dialog', (d) => d.accept());
        await open(page, [
            rec('b1', '2', '내성리 901', { parcelIndex: 1, totalParcels: 1, cropIndex: 1, crop: '고추', mailDate: `${YEAR}-05-01` }),
            rec('b2', '2-1', '내성리 901', { parcelIndex: 1, totalParcels: 1, cropIndex: 2, crop: '배추', isComplete: true }),
        ], { b1_0_c0: { pH: '2.1' }, b2_0_c0: { pH: '2.2' } });
        await openGroupEdit(page);
        // 첫 작물은 작물 창에서 지운다(카드의 인라인 칸을 비우는 것으로는 작물이 둘일 때 지워지지 않는다)
        await page.locator('.btn-add-crop-compact').first().click();
        await page.waitForSelector('#cropAreaModal:not(.hidden)');
        await expect(page.locator('#cropAreaModal .crop-area-input-row')).toHaveCount(2);
        await page.locator('#cropAreaModal .btn-remove-row').nth(0).click();
        await page.click('#confirmCropAreaBtn');
        await page.waitForSelector('#cropAreaModal.hidden', { state: 'attached' });
        await save(page);
        const s = await saved(page);
        expect(s.rows.map((r) => `${r.key}=${r.id}:${r.rn}:${r.pH}:${r.mail}:${r.done}`), JSON.stringify(s)).toEqual([
            '내성리 901/배추=b2:2:2.2::true',
        ]);
        expect(s.deleted).toEqual(['b1']);
    });

    test('묶음 앞의 지번을 지워도 결과 없는 묶음이 지운 쪽 결과를 받지 않는다 (흙토람에서 묶음 전체로 퍼지지 않음)', async ({ page }) => {
        page.on('dialog', (d) => d.accept());
        await open(page, [
            rec('a', '1', '내성리 900', { parcelIndex: 1, totalParcels: 4 }),
            rec('b', '2', '내성리 901', { parcelIndex: 2, totalParcels: 4 }),
            rec('c', '3', '내성리 902', { parcelIndex: 3, totalParcels: 4, sampleBundleId: 'BB' }),
            rec('d', '4', '내성리 903', { parcelIndex: 4, totalParcels: 4, sampleBundleId: 'BB' }),
        ], { a_0_c0: { pH: '1.1' }, b_0_c0: { pH: '2.2' } });
        await openGroupEdit(page);
        await page.locator('.btn-remove-parcel').nth(0).click();
        await save(page);
        const s = await saved(page);
        expect(s.rows.map((r) => `${r.key}=${r.id}:${r.rn}:${r.b}:${r.pH}`), JSON.stringify(s)).toEqual([
            '내성리 901/고추=b:2::2.2',
            '내성리 902/고추=c:3:BB:',
            '내성리 903/고추=d:4:BB:',
        ]);
        expect(s.deleted).toEqual(['a']);
        const ph = await heuktoramPH(page);
        expect(ph, JSON.stringify(ph)).toEqual({ '2:내성리 901': '2.2', '3:내성리 902': '', '4:내성리 903': '' });
        await page.waitForTimeout(1000); // 흙토람이 여는 순간 묶음 채우기를 저장하는 경로가 있다
        const res = await page.evaluate((rk) => JSON.parse(localStorage.getItem(rk) || '{}'), RESULTS_KEY);
        expect(Object.keys(res).filter((k) => k.startsWith('c_') || k.startsWith('d_')), JSON.stringify(res)).toEqual([]);
    });
});

// 리뷰 MAJOR(9d8aab3): 작물 이름으로 신원을 짐작하면, 남은 작물을 지운 작물 이름으로 고칠 때
// 지운 작물의 id·발송일을 가져오고 남긴 작물의 id를 지운다. 작물 항목이 원래 레코드 id를 들고 다닌다.
test.describe('그룹 수정 — 작물 창에서 지우기·고치기·더하기 (SAMPL-1-201)', () => {
    const crops = (names) => names.map((crop, i) => rec(`b${i + 1}`, i ? `2-${i}` : '2', '내성리 901',
        { parcelIndex: 1, totalParcels: 1, cropIndex: i + 1, crop, mailDate: `${YEAR}-05-0${i + 1}` }));
    const results = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`b${i + 1}_0_c0`, { pH: '6.0' }]));

    /** 작물 창을 열고 edit(행 locator 도우미)를 한 뒤 확인 */
    async function editCrops(page, edit) {
        await page.locator('.btn-add-crop-compact').first().click();
        await page.waitForSelector('#cropAreaModal:not(.hidden)');
        const rows = page.locator('#cropAreaModal .crop-area-input-row');
        await edit({
            rows,
            remove: (i) => rows.nth(i).locator('.btn-remove-row').click(),
            rename: (i, name) => rows.nth(i).locator('.crop-search-input').fill(name),
            add: async (name) => {
                await page.click('#addCropAreaBtn');
                const last = rows.last();
                await last.locator('.crop-search-input').fill(name);
                await last.locator('.area-input').fill('50');
            },
        });
        await page.click('#confirmCropAreaBtn');
        await page.waitForSelector('#cropAreaModal.hidden', { state: 'attached' });
    }

    /** @param {import('@playwright/test').Page} page @param {string[]} names @param {(h: any) => Promise<void>} edit */
    async function run(page, names, edit) {
        page.on('dialog', (d) => d.accept());
        await open(page, crops(names), results(names.length));
        await openGroupEdit(page);
        await editCrops(page, edit);
        await save(page);
        const s = await saved(page);
        return { s, rows: s.rows.map((r) => `${r.key.split('/')[1]}=${r.id}:${r.rn}:${r.mail}:${r.pH}`), dump: JSON.stringify(s) };
    }
    const isNew = (/** @type {string} */ id) => !/^b\d$/.test(id);

    test('둘째(배추)를 지우고 첫째(고추)를 배추로 고치면 남긴 레코드 b1을 잇고 지운 b2만 삭제한다', async ({ page }) => {
        const { s, rows, dump } = await run(page, ['고추', '배추'], async (h) => { await h.remove(1); await h.rename(0, '배추'); });
        expect(rows, dump).toEqual([`배추=b1:2:${YEAR}-05-01:6.0`]);
        expect(s.deleted).toEqual(['b2']);
    });

    test('첫째를 지우고 남은 둘째를 새 이름으로 고치면 둘째 레코드 b2를 잇는다', async ({ page }) => {
        const { s, rows, dump } = await run(page, ['고추', '배추'], async (h) => { await h.remove(0); await h.rename(0, '무'); });
        expect(rows, dump).toEqual([`무=b2:2:${YEAR}-05-02:6.0`]);
        expect(s.deleted).toEqual(['b1']);
    });

    test('둘째를 지우고 상추를 더하면 상추는 새 레코드이고 지운 b2만 삭제한다', async ({ page }) => {
        const { s, rows, dump } = await run(page, ['고추', '배추'], async (h) => { await h.remove(1); await h.add('상추'); });
        expect(rows[0], dump).toBe(`고추=b1:2:${YEAR}-05-01:6.0`);
        const [name, rest] = rows[1].split('=');
        expect(name, dump).toBe('상추');
        expect(isNew(rest.split(':')[0]), `🚨 더한 작물이 옛 신원을 받았다: ${dump}`).toBe(true);
        expect(rest.split(':').slice(1).join(':'), dump).toBe('2-1::');
        expect(s.deleted).toEqual(['b2']);
    });

    test('셋 중 가운데를 지우면 마지막 작물이 자기 레코드 b3을 잇는다 (번호만 2-1로)', async ({ page }) => {
        const { s, rows, dump } = await run(page, ['고추', '배추', '무'], async (h) => { await h.remove(1); });
        expect(rows, dump).toEqual([`고추=b1:2:${YEAR}-05-01:6.0`, `무=b3:2-1:${YEAR}-05-03:6.0`]);
        expect(s.deleted).toEqual(['b2']);
    });

    test('셋 중 마지막을 지우면 앞의 둘은 그대로이고 b3만 삭제한다', async ({ page }) => {
        const { s, rows, dump } = await run(page, ['고추', '배추', '무'], async (h) => { await h.remove(2); });
        expect(rows, dump).toEqual([`고추=b1:2:${YEAR}-05-01:6.0`, `배추=b2:2-1:${YEAR}-05-02:6.0`]);
        expect(s.deleted).toEqual(['b3']);
    });

    test('이름만 고치면 삭제 없이 두 레코드를 그대로 잇는다', async ({ page }) => {
        const { s, rows, dump } = await run(page, ['고추', '배추'], async (h) => { await h.rename(0, '배추'); await h.rename(1, '고추'); });
        expect(rows, dump).toEqual([`고추=b2:2-1:${YEAR}-05-02:6.0`, `배추=b1:2:${YEAR}-05-01:6.0`]);
        expect(s.deleted).toEqual([]);
    });

    test('첫째를 지우고 같은 이름을 다시 더하면(순서가 바뀜) 다시 더한 작물은 새 레코드다', async ({ page }) => {
        const { s, rows, dump } = await run(page, ['고추', '배추'], async (h) => { await h.remove(0); await h.add('고추'); });
        const byName = Object.fromEntries(rows.map((r) => r.split('=')));
        expect(byName['배추'], dump).toBe(`b2:2:${YEAR}-05-02:6.0`);
        expect(isNew(byName['고추'].split(':')[0]), `🚨 다시 더한 작물이 지운 b1을 받았다: ${dump}`).toBe(true);
        expect(byName['고추'].split(':').slice(1).join(':'), dump).toBe('2-1::');
        expect(s.deleted).toEqual(['b1']);
    });

    test('편집 표시(원래 레코드 id)는 저장 레코드에 남지 않는다', async ({ page }) => {
        await run(page, ['고추', '배추'], async (h) => { await h.add('상추'); });
        const leaked = await page.evaluate((y) => localStorage.getItem(`soilSampleLogs_${y}`) || '', YEAR);
        expect(leaked.includes('origLogId'), leaked.slice(0, 300)).toBe(false);
    });
});
