// SAMPL-1-214: 다크 모드 대비 전수 감사 — 화면·상태별로 글자/배경 대비를 재서 JSON 으로 낸다.
//
//   npm run build
//   node scripts/audit-dark-mode.js [--only soil,water] [--min 4.5] [--light] [--out /tmp/a.json] [--shots /tmp/shots] [--no-crawl] [--port 8913]
//
// 각 화면을 열어 기본 상태를 재고, 마우스 올림·선택·완료·묶음·포커스 같은 행 상태를 만든 뒤,
// 화면의 모든 버튼을 하나씩 눌러(매번 새로 로드) 열리는 모달·드롭다운·달력·토스트를 잰다.
//
// ⚠️ 임시 브라우저 컨텍스트 + 합성 데이터만 쓴다. 실제 사용자 데이터 폴더·클라우드는 건드리지 않는다
//    (웹 빌드를 로컬 http 서버로 띄우고 Firebase·외부 API 요청은 막는다).
// ⚠️ 한계: 눌러서 열리지 않는 상태(서버 응답이 있어야 뜨는 목록 등)는 이 도구가 만들지 못한다.
const { chromium } = require('@playwright/test');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { auditDark: auditDarkRaw } = require('../tests/e2e/helpers/dark-audit');
/** 다크에서는 글자 대비 + 밝은 면(흰 칸)을 함께 낸다 */
const auditDark = (page, o = {}) => auditDarkRaw(page, { includeLightSurface: THEME === 'dark', minRatio: MIN, ...o });

const args = process.argv.slice(2);
const argOf = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const PORT = Number(argOf('--port', '8913'));
const BASE = `http://localhost:${PORT}`;
const OUT = argOf('--out', '/tmp/dark-audit.json');
const SHOTS = argOf('--shots', '');
const THEME = args.includes('--light') ? 'light' : 'dark';
const ONLY = argOf('--only', '');
const MIN = Number(argOf('--min', '3')); // 일반 글자 기준 대비. 채운 버튼은 4.5 로 본다
const CRAWL = !args.includes('--no-crawl');
const OWN_SERVER = !args.includes('--no-server');

const YEAR = String(new Date().getFullYear());
const TYPES = [
    { id: 'soil', path: '/soil/', mgr: 'soilManager', key: 'soilSampleLogs' },
    { id: 'water', path: '/water/', mgr: 'waterManager', key: 'waterSampleLogs' },
    { id: 'compost', path: '/compost/', mgr: 'compostManager', key: 'compostSampleLogs' },
    { id: 'heavy-metal', path: '/heavy-metal/', mgr: 'heavyMetalManager', key: 'heavyMetalSampleLogs' },
    { id: 'pesticide', path: '/pesticide/', mgr: 'pesticideManager', key: 'pesticideSampleLogs' },
];
const ANALYSIS = [
    { id: 'water-analysis', path: '/water-analysis/', src: 'water', ls: 'waterAnalysis' },
    { id: 'compost-analysis', path: '/compost-analysis/', src: 'compost', ls: 'compostAnalysis' },
    { id: 'heavy-metal-analysis', path: '/heavy-metal-analysis/', src: 'heavy-metal', ls: 'heavyMetalAnalysis' },
    { id: 'pesticide-analysis', path: '/pesticide-analysis/', src: 'pesticide', ls: 'pesticideAnalysis' },
];
const OTHERS = [
    { id: 'home', path: '/' },
    { id: 'settings', path: '/settings/' },
    { id: 'heuktoram', path: '/heuktoram/' },
    { id: 'label-print', path: '/label-print/' },
    { id: 'manual', path: '/manual/' },
    { id: 'manual-firebase', path: '/manual/firebase-setup.html' },
    { id: 'release', path: '/release/' },
];
const OPENERS = 'button, [role="button"], label.util-btn, summary, .nav-btn, .tab-btn, .tab, a[href="#"], .dropdown-trigger, .brand-dropdown-trigger, .date-field-btn';

/** 합성 접수 — 실제 데이터가 아니다 */
function fakeLogs(n, soil) {
    const addr = '경상북도 봉화군 봉화읍 내성리 224-15번지';
    const logs = Array.from({ length: n }, (_, i) => ({
        id: `r${i}`, receptionNumber: String(300 + i), name: i < 3 ? '홍길동' : `김농부${i}`,
        phoneNumber: '010-1234-5678', date: `${YEAR}-08-21`,
        subCategory: '밭', landClass1: '농가의뢰', purpose: '토양검정',
        receptionMethod: '방문', lotAddress: addr, samplingLocation: addr,
        address: addr, farmName: `봉화농원${i}`, sampleName: `시료${i}`,
        area: '1000', cropsDisplay: '고추, 배추, 마늘', note: '합성 비고',
        isComplete: i === 1, parcelIndex: 1, cropIndex: 0, parcels: [],
    }));
    if (soil && n >= 6) {
        logs[3].sampleBundleId = 'bundle-a'; logs[4].sampleBundleId = 'bundle-a';
        logs[5].parcels = [{
            id: 'p1', lotAddress: addr, category: '밭', purpose: '토양검정',
            crops: [{ name: '고추', area: '100', unit: 'm2' }],
            subLots: [{ lotAddress: '내성리 225', crops: [{ name: '배추', area: '50', unit: 'm2' }] },
                { lotAddress: '내성리 226', crops: [{ name: '마늘', area: '60', unit: 'm2' }] }],
        }];
    }
    return logs;
}

const results = [];
function record(page, state, found) {
    found.forEach((f) => results.push({ page, state, ...f }));
    console.log(`  ${page} / ${state}: ${found.length}건`);
}
async function shot(page, name) {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, `${name.replace(/[^\w가-힣.-]+/g, '_')}.png`) }).catch(() => {});
}

/** 새 컨텍스트에 합성 데이터를 미리 깔고 연다 */
async function openPage(browser, url, seed, { width = 1440, height = 900 } = {}) {
    const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: THEME });
    await ctx.addInitScript(([theme, seedMap]) => {
        try {
            localStorage.setItem('theme-preference', theme);
            Object.entries(seedMap).forEach(([k, v]) => {
                if (!localStorage.getItem('__seeded_' + k)) {
                    localStorage.setItem(k, v);
                    localStorage.setItem('__seeded_' + k, '1');
                }
            });
        } catch (e) { /* noop */ }
    }, [THEME, seed || {}]);
    const page = await ctx.newPage();
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    await page.route(/firebaseio\.com|firestore\.googleapis|identitytoolkit|securetoken|juso\.go\.kr|foodsafetykorea|rda\.go\.kr|nongsaro|api\.ipify/, (r) => r.abort());
    await page.goto(BASE + url, { waitUntil: 'load' });
    await page.waitForLoadState('networkidle').catch(() => {});
    // 첫 화면 푸터는 fadeIn 애니메이션(0.8s 지연 + 1s)이라 끝나기 전에 재면 반투명으로 잡힌다
    await page.waitForTimeout(url === '/' ? 2400 : 500);
    return page;
}

function seedFor(typeId) {
    const seed = {};
    TYPES.forEach((t) => {
        seed[`${t.key}_${YEAR}`] = JSON.stringify(fakeLogs(8, t.id === 'soil'));
    });
    seed.labelPrintData = JSON.stringify(fakeLogs(3, false).map((l) => ({ ...l, type: typeId })));
    return seed;
}

/** 눌러 볼 것에 번호표를 붙이고 목록을 돌려준다 */
function tagOpeners(selector) {
    const out = [];
    let n = 0;
    document.querySelectorAll(selector).forEach((el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        if (r.width < 2 || r.height < 2 || cs.visibility === 'hidden' || cs.display === 'none') return;
        if (el.closest('tbody') || /** @type {any} */ (el).disabled) return;
        const idx = String(n++);
        el.setAttribute('data-audit-idx', idx);
        out.push({ idx, label: (el.id || (el.textContent || '').trim().slice(0, 14) || el.className || el.tagName).toString() });
    });
    return out;
}

/** 버튼을 하나씩 눌러 열리는 것을 잰다. prepare 는 매번 새 페이지를 만든다. */
async function crawl(tag, prepare) {
    if (!CRAWL) return;
    const probe = await prepare();
    const items = await probe.evaluate(tagOpeners, OPENERS);
    await probe.context().close();
    console.log(`  [${tag}] 눌러 볼 것 ${items.length}개`);
    for (const it of items.slice(0, 80)) {
        // 테마 토글은 누르면 라이트로 바뀐다 — 다크 감사에서 뺀다
        if (/themeToggle|light_mode|dark_mode/.test(it.label)) continue;
        let page;
        try {
            page = await prepare();
            await page.evaluate(tagOpeners, OPENERS);
            await page.locator(`[data-audit-idx="${it.idx}"]`).click({ timeout: 3000, force: true }).catch(() => {});
            await page.waitForTimeout(450);
            const found = await auditDark(page);
            if (found.length) { await shot(page, `${tag}-click-${it.label}`); record(tag, `클릭: ${it.label}`, found); }
        } catch (e) {
            console.log(`  [${tag}] 클릭 실패 ${it.label}: ${String(e.message).split('\n')[0]}`);
        } finally {
            if (page) await page.context().close().catch(() => {});
        }
    }
}

/** 입력칸을 하나씩 포커스해 포커스 링·선택 상태를 잰다 */
async function focusSweep(tag, prepare) {
    const probe = await prepare();
    const n = await probe.evaluate(() => {
        let k = 0;
        document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea').forEach((el) => {
            const r = el.getBoundingClientRect();
            if (r.width < 2 || r.height < 2 || getComputedStyle(el).visibility === 'hidden') return;
            el.setAttribute('data-audit-focus', String(k++));
        });
        return k;
    });
    await probe.context().close();
    for (let i = 0; i < Math.min(n, 14); i++) {
        const page = await prepare();
        try {
            await page.evaluate(() => {
                let k = 0;
                document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea').forEach((el) => {
                    const r = el.getBoundingClientRect();
                    if (r.width < 2 || r.height < 2 || getComputedStyle(el).visibility === 'hidden') return;
                    el.setAttribute('data-audit-focus', String(k++));
                });
            });
            await page.locator(`[data-audit-focus="${i}"]`).focus({ timeout: 2000 });
            await page.keyboard.type('가', { delay: 20 }).catch(() => {});
            await page.waitForTimeout(250);
            const found = await auditDark(page);
            if (found.length) record(tag, `포커스 입력칸 #${i}`, found);
        } catch (e) { /* 포커스 못 하는 칸은 건너뛴다 */ }
        await page.context().close().catch(() => {});
    }
}

async function auditType(browser, t) {
    const seed = seedFor(t.id);
    const prepList = async () => {
        const page = await openPage(browser, t.path, seed);
        await page.waitForFunction((n) => typeof window[n] !== 'undefined', t.mgr);
        await page.evaluate((name) => {
            const mgr = window[name];
            mgr.sampleLogs = JSON.parse(localStorage.getItem(mgr.getStorageKey(mgr.selectedYear)) || '[]');
            if (typeof mgr.switchView === 'function') mgr.switchView('list');
            // 기본 필터가 「미완료」라 완료 접수는 그려지지 않는다 — 전체로 바꿔야 완료 행 상태를 잴 수 있다
            const sel = document.getElementById('completedFilter');
            if (sel) { sel.value = ''; sel.dispatchEvent(new Event('change', { bubbles: true })); }
            mgr.filterAndRenderLogs();
        }, t.mgr);
        await page.waitForSelector('.data-table tbody tr', { timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(400);
        return page;
    };
    const tag = t.id;
    const form = await openPage(browser, t.path, seed);
    await shot(form, `${tag}-form`);
    record(tag, 'form(초기)', await auditDark(form));
    await form.context().close();

    const page = await prepList();
    await shot(page, `${tag}-list`);
    record(tag, 'list(기본)', await auditDark(page));
    const rows = page.locator('.data-table tbody tr:not(.farm-separator):not(.attached-row)');
    const nRows = await rows.count();
    const hover = async (i) => { await rows.nth(i).locator('td:visible').nth(3).hover(); await page.waitForTimeout(250); };
    if (nRows > 1) {
        await hover(0); await shot(page, `${tag}-list-hover`);
        record(tag, 'list: 행 마우스 올림', await auditDark(page));
        // 완료 행은 클래스로 직접 찾는다(순서로 짐작하지 않는다). 중금속 목록은 완료 행에 클래스를 달지 않는다.
        const doneRow = page.locator('.data-table tbody tr.row-completed').first();
        if (await doneRow.count()) {
            await page.mouse.move(5, 5); await page.waitForTimeout(150);
            record(tag, 'list: 완료 행', await auditDark(page));
            await doneRow.locator('td:visible').nth(3).hover(); await page.waitForTimeout(250);
            await shot(page, `${tag}-list-hover-done`);
            record(tag, 'list: 완료 행 마우스 올림', await auditDark(page));
        } else {
            console.log(`  [${tag}] 완료 행(.row-completed) 없음 — 완료 행 상태는 재지 않았다`);
        }
        if (nRows > 4) {
            await hover(3); await shot(page, `${tag}-list-hover-bundle`);
            record(tag, 'list: 묶음 행 마우스 올림', await auditDark(page));
        }
        const att = page.locator('.data-table tbody tr.attached-row').first();
        if (await att.count()) {
            await att.locator('td:visible').nth(3).hover().catch(() => {});
            await page.waitForTimeout(250);
            await shot(page, `${tag}-list-hover-attached`);
            record(tag, 'list: 딸린 행 마우스 올림', await auditDark(page));
        }
        await page.mouse.move(5, 5);
        await page.evaluate(() => {
            const trs = document.querySelectorAll('.data-table tbody tr:not(.farm-separator)');
            const cb = /** @type {HTMLInputElement|null} */ (trs[0] && trs[0].querySelector('.row-checkbox'));
            if (cb) { cb.checked = true; cb.dispatchEvent(new Event('change', { bubbles: true })); }
            trs[0] && trs[0].classList.add('selected');
        });
        await page.waitForTimeout(250);
        await shot(page, `${tag}-list-selected`);
        record(tag, 'list: 선택 행', await auditDark(page));
        await hover(0);
        record(tag, 'list: 선택 행 마우스 올림', await auditDark(page));
        await page.mouse.move(5, 5);
        const act = page.locator('.data-table tbody td.col-action button').first();
        if (await act.count()) {
            await act.focus(); await page.waitForTimeout(150);
            await shot(page, `${tag}-list-focus`);
            record(tag, 'list: 관리 버튼 포커스', await auditDark(page));
        }
    }
    await page.context().close();
    await crawl(`${tag}/list`, prepList);
    await crawl(`${tag}/form`, () => openPage(browser, t.path, seed));
    await focusSweep(`${tag}/form`, () => openPage(browser, t.path, seed));
}

async function auditAnalysis(browser, a) {
    const t = TYPES.find((x) => x.id === a.src);
    const seed = seedFor(t.id);
    seed[`${a.ls}_year`] = YEAR;
    seed[`${a.ls}_selected_ids`] = JSON.stringify(['r0', 'r1', 'r2']);
    const prep = () => openPage(browser, a.path, seed);
    const page = await prep();
    await shot(page, `${a.id}`);
    record(a.id, '기본', await auditDark(page));
    const row = page.locator('table tbody tr').first();
    if (await row.count()) {
        await row.locator('td:visible').nth(1).hover().catch(() => {});
        await page.waitForTimeout(200);
        record(a.id, '행 마우스 올림', await auditDark(page));
    }
    await page.context().close();
    await crawl(a.id, prep);
}

async function auditOther(browser, o) {
    const seed = seedFor('soil');
    const prep = () => openPage(browser, o.path, seed);
    const page = await prep();
    await shot(page, `${o.id}`);
    record(o.id, '기본', await auditDark(page));
    const total = await page.evaluate(() => document.documentElement.scrollHeight);
    if (total > 1800) {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await page.waitForTimeout(200);
        await shot(page, `${o.id}-bottom`);
    }
    await page.context().close();
    await crawl(o.id, prep);
    if (o.id === 'settings' || o.id === 'heuktoram') await focusSweep(o.id, prep);
}

async function main() {
    let srv = null;
    if (OWN_SERVER) {
        srv = spawn('npx', ['http-server', 'docs', '-p', String(PORT), '-c-1', '-s'], { cwd: path.join(__dirname, '..'), stdio: 'ignore' });
        await new Promise((r) => setTimeout(r, 2500));
    }
    const browser = await chromium.launch();
    try {
        const jobs = [
            ...TYPES.map((t) => [t.id, () => auditType(browser, t)]),
            ...ANALYSIS.map((a) => [a.id, () => auditAnalysis(browser, a)]),
            ...OTHERS.map((o) => [o.id, () => auditOther(browser, o)]),
        ];
        for (const [id, fn] of jobs) {
            if (ONLY && !ONLY.split(',').includes(String(id))) continue;
            console.log(`== ${id}`);
            try { await fn(); } catch (e) { console.log(`!! ${id} 실패: ${String(e.message).split('\n')[0]}`); }
        }
    } finally {
        await browser.close();
        if (srv) srv.kill();
    }
    fs.writeFileSync(OUT, JSON.stringify(results, null, 2));
    console.log(`총 ${results.length}건 → ${OUT}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
