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

// 파일 확인 응답이 늦은 사이 연도를 바꿀 때 (2라운드 PR 리뷰 MAJOR) — 2027-01 첫 실행, 2026 에만 접수가 있다
for (const t of [{ page: 'soil', type: 'soil', mgr: 'soilManager', storage: 'soilSampleLogs' },
    { page: 'water', type: 'water', mgr: 'waterManager', storage: 'waterSampleLogs' }]) {
    test(`${t.page}: 새해 첫 실행에서 2026↔2027 을 오가며 늦은 확인 응답이 와도 각 해의 파일에 그 해 목록만 쓴다`, async ({ page }) => {
        test.setTimeout(60000);
        await page.clock.setFixedTime(new Date('2027-01-05T09:00:00'));
        await page.addInitScript(({ type, storage }) => {
            const files = /** @type {Record<string, string>} */ ({});
            const a = [{ id: 'a2026', receptionNumber: '1', name: '가짜농가', date: '2026-12-20' }];
            files[`/fake/backup/auto-save-${type}-2026.json`] = JSON.stringify({ version: '2.0', totalRecords: 1, data: a });
            if (!sessionStorage.getItem('seeded')) {
                sessionStorage.setItem('seeded', '1');
                localStorage.setItem(`${type}AutoSaveFolderSelected`, 'true');
                localStorage.setItem(`${type}AutoSaveEnabled`, 'true');
                localStorage.setItem(`${storage}_2026`, JSON.stringify(a));
            }
            /** @type {any} */ (window).__writes = [];
            /** @type {any} */ (window).electronAPI = {
                isElectron: true,
                getAppPath: async () => '/fake/app',
                getAutoSaveFolder: async () => '/fake/backup',
                getAutoSavePath: async (/** @type {string} */ ty, /** @type {string} */ y) => `/fake/backup/auto-save-${ty}-${y}.json`,
                // 느린 백업 폴더 — 연도를 바꿀 틈이 생긴다
                readFile: (/** @type {string} */ p) => new Promise((r) => setTimeout(() =>
                    r(p in files ? { success: true, content: files[p] } : { success: false, notFound: true }), 1500)),
                writeFile: async (/** @type {string} */ p, /** @type {string} */ c) => {
                    const parsed = JSON.parse(c);
                    /** @type {any} */ (window).__writes.push({ p, ids: (Array.isArray(parsed) ? parsed : parsed.data).map((/** @type {any} */ r) => r.id) });
                    files[p] = c;
                    return { success: true };
                },
            };
        }, { type: t.type, storage: t.storage });
        const dialogs = /** @type {string[]} */ ([]);
        page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
        await page.goto(`/${t.page}/`);
        await page.waitForFunction((mgr) => !!(/** @type {any} */ (window))[mgr]?.selectedYear, t.mgr);

        await page.selectOption('#yearSelect', '2026');
        await page.waitForTimeout(3300); // 지연 저장이 2026 파일 확인을 시작한다
        await page.selectOption('#yearSelect', '2027'); // 확인 응답(1.5초)이 오기 전에 바꾼다
        await page.waitForTimeout(5500); // 2027 의 지연 저장까지
        await page.selectOption('#yearSelect', '2026');
        await page.waitForTimeout(5500);

        const writes = await page.evaluate(() => /** @type {any} */ (window).__writes);
        expect(dialogs).toEqual([]); // 다른 해 목록과 견줘 「파일에만 있는 접수」를 묻지 않는다
        expect(writes.filter((/** @type {any} */ w) => w.p.endsWith('-2027.json'))).toEqual([]); // 빈 올해 대장은 파일을 만들지 않는다
        for (const w of writes) expect(w.ids).toEqual(['a2026']);
        expect(writes.length).toBeGreaterThan(0);
        expect(await page.evaluate((s) => localStorage.getItem(`${s}_2027`) ?? '', t.storage)).not.toContain('a2026');
    });
}
