// @ts-check
// 새 PC 에서 기존 백업 폴더를 고르면 빈 목록이 백업을 덮지 않고 백업을 불러와야 한다 (SAMPL-1-227).
// electronAPI 를 가짜로 꽂아 Electron 흐름(폴더 확인창 → 폴더 선택 → 토글 change → 자동 저장)을 웹 빌드에서 돌린다
const { test, expect } = require('@playwright/test');

const TYPES = [
    { page: 'soil', type: 'soil' },
    { page: 'water', type: 'water' },
    { page: 'compost', type: 'compost' },
    { page: 'heavy-metal', type: 'heavyMetal' },
    { page: 'pesticide', type: 'pesticide' },
];

/** @param {{ type: string, backup: any, folder?: string }} arg */
function fakeElectron({ type, backup, folder = '/fake/app' }) {
    const year = String(new Date().getFullYear());
    const files = /** @type {Record<string, string>} */ ({});
    if (backup !== null) files[`/fake/backup/auto-save-${type}-${year}.json`] = backup;
    /** @type {any} */ (window).__writes = [];
    /** @type {any} */ (window).electronAPI = {
        isElectron: true,
        getAppPath: async () => '/fake/app',
        getAutoSaveFolder: async () => folder,
        selectAutoSaveFolder: async () => { folder = '/fake/backup'; return { success: true, folder }; },
        getAutoSavePath: async (/** @type {string} */ t, /** @type {string} */ y) => `${folder}/auto-save-${t}-${y}.json`,
        readFile: async (/** @type {string} */ p) => (p in files ? { success: true, content: files[p] } : { success: false, notFound: true }),
        writeFile: async (/** @type {string} */ p, /** @type {string} */ c) => {
            /** @type {any} */ (window).__writes.push({ p, n: JSON.parse(c).totalRecords });
            files[p] = c;
            return { success: true };
        },
    };
}

const backupOf = (/** @type {number} */ n) => {
    const year = new Date().getFullYear();
    const data = Array.from({ length: n }, (_, i) => ({
        id: `backup-${i + 1}`, receptionNumber: String(i + 1), name: `가짜농가${i + 1}`, date: `${year}-01-0${i + 1}`,
    }));
    return JSON.stringify({ version: '2.0', totalRecords: n, data });
};

/** 이 연도 대장에 쓰인 접수 수(없으면 null) */
const storedCount = () => {
    const year = String(new Date().getFullYear());
    for (let i = 0; i < localStorage.length; i++) {
        const k = /** @type {string} */ (localStorage.key(i));
        if (k.endsWith(`_${year}`) && /SampleLogs|Logs/.test(k)) return JSON.parse(localStorage.getItem(k) || '[]').length;
    }
    return null;
};

for (const t of TYPES) {
    test(`${t.page}: 고른 폴더의 백업을 빈 목록으로 덮지 않고 불러온다`, async ({ page }) => {
        await page.addInitScript(fakeElectron, { type: t.type, backup: backupOf(2) });
        page.on('dialog', (d) => d.accept());
        await page.goto(`/${t.page}/`);
        await expect.poll(() => page.evaluate(storedCount), { timeout: 10000 }).toBe(2);
        await page.waitForTimeout(3500); // 지연 저장(3초)까지 본다
        const writes = await page.evaluate(() => /** @type {any} */ (window).__writes);
        expect(writes.filter((/** @type {any} */ w) => w.n === 0)).toEqual([]);
    });
}

test('soil: 고른 폴더의 파일이 깨졌으면 덮어쓰지 않는다', async ({ page }) => {
    await page.addInitScript(fakeElectron, { type: 'soil', backup: '{깨진' });
    page.on('dialog', (d) => d.accept());
    await page.goto('/soil/');
    await expect(page.locator('#autoSaveToggle')).toBeChecked({ timeout: 10000 });
    await page.waitForTimeout(3500);
    expect(await page.evaluate(() => /** @type {any} */ (window).__writes)).toEqual([]);
});

test('soil: 고른 폴더에 파일이 없으면 빈 목록을 새로 쓰지 않는다', async ({ page }) => {
    await page.addInitScript(fakeElectron, { type: 'soil', backup: null });
    page.on('dialog', (d) => d.accept());
    await page.goto('/soil/');
    await expect(page.locator('#autoSaveToggle')).toBeChecked({ timeout: 10000 });
    await page.waitForTimeout(3500);
    expect(await page.evaluate(() => /** @type {any} */ (window).__writes)).toEqual([]);
});

test('compost: 저장 직후 자동 저장도 지금 목록에 없는 백업 접수를 묻기 전에 덮지 않는다', async ({ page }) => {
    // 이미 백업 폴더를 쓰는 PC — 로컬에 접수 1건, 파일에는 다른 PC 의 접수 1건
    await page.addInitScript(fakeElectron, { type: 'compost', backup: backupOf(1), folder: '/fake/backup' });
    await page.addInitScript(() => {
        if (sessionStorage.getItem('seeded')) return;
        sessionStorage.setItem('seeded', '1');
        const year = new Date().getFullYear();
        localStorage.setItem('compostAutoSaveFolderSelected', 'true');
        localStorage.setItem('compostAutoSaveEnabled', 'true');
        localStorage.setItem(`compostSampleLogs_${year}`, JSON.stringify([{ id: 'local-1', receptionNumber: '1', name: '가짜농가', date: `${year}-01-01` }]));
    });
    const dialogs = /** @type {string[]} */ ([]);
    page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
    await page.goto('/compost/');
    await page.waitForFunction(() => !!(/** @type {any} */ (window).compostManager?.selectedYear));
    await page.evaluate(() => /** @type {any} */ (window).compostManager.saveLogs());
    await page.waitForTimeout(3500);
    expect(await page.evaluate(() => /** @type {any} */ (window).__writes)).toEqual([]);
    expect(dialogs.filter((m) => m.includes('더 나중에 고친 접수'))).toHaveLength(1);
});
