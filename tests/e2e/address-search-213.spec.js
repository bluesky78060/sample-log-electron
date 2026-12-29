// @ts-check
//
// SAMPL-1-213 — 주소 검색 모달: 다크 모드 대비, 「예:」 클릭 검색
//
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
// JUSO API 호출은 electronAPI.jusoSearch 스텁으로 대신한다 (실제 네트워크·키 불필요).
const { test, expect } = require('./helpers/fixtures');

const PAGES = ['soil', 'compost', 'pesticide', 'water', 'heavy-metal'];

const ITEM = {
    roadAddr: '경상북도 봉화군 봉화읍 봉성로 1', roadAddrPart1: '경상북도 봉화군 봉화읍 봉성로 1',
    jibunAddr: '경상북도 봉화군 봉화읍 내성리 1', zipNo: '36204', bdNm: '봉화군청', bdKdcd: '0',
};

/** sRGB 문자열 → 상대 휘도 */
const LUM_FN = `(c) => {
    const m = c.match(/[\\d.]+/g).map(Number);
    const [r, g, b] = m.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return { l: 0.2126 * r + 0.7152 * g + 0.0722 * b, a: m.length > 3 ? m[3] : 1 };
}`;

for (const type of PAGES) {
    test.describe(`주소 검색 모달 (${type})`, () => {
        for (const theme of ['dark', 'light']) {
            test(`${theme}: 도로명 주소 글자가 바탕과 대비 4.5 이상`, async ({ page }) => {
                await page.addInitScript(({ t, item }) => {
                    localStorage.setItem('theme', t);
                    /** @type {any} */ (window).__jusoCalls = [];
                    /** @type {any} */ (window).electronAPI = {
                        jusoSearch: async (/** @type {any} */ p) => {
                            /** @type {any} */ (window).__jusoCalls.push(p.keyword);
                            return { ok: true, items: [item], total: 1 };
                        },
                    };
                }, { t: theme, item: ITEM });
                await page.goto(`/${type}/`);
                await page.waitForLoadState('networkidle');
                await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
                await page.locator('#addressModal').evaluate((el) => el.classList.remove('hidden'));
                await page.evaluate(() => {
                    const btn = document.getElementById('searchAddressBtn');
                    if (btn) btn.click();
                });
                await page.fill('#addressModal .juso-search-input', '봉화군청');
                await page.click('#addressModal .juso-search-btn');
                const road = page.locator('#addressModal .juso-item-road strong').first();
                await expect(road).toBeVisible();

                const ratio = await road.evaluate((el, lumSrc) => {
                    const lum = eval(lumSrc);
                    const fg = lum(getComputedStyle(el).color).l;
                    // 투명 조상은 건너뛰며 실제로 깔린 첫 불투명 배경을 찾는다
                    let n = /** @type {Element|null} */ (el), bg = 'rgb(255, 255, 255)';
                    while (n) {
                        const c = getComputedStyle(n).backgroundColor;
                        if (lum(c).a > 0.9) { bg = c; break; }
                        n = n.parentElement;
                    }
                    const b = lum(bg).l;
                    return (Math.max(fg, b) + 0.05) / (Math.min(fg, b) + 0.05);
                }, LUM_FN);
                expect(ratio).toBeGreaterThanOrEqual(4.5);
            });
        }
    });
}

test.describe('「예:」 예시 클릭 검색 (SAMPL-1-213)', () => {
    async function openSoilModal(page) {
        await page.addInitScript(() => {
            /** @type {any} */ (window).__jusoCalls = [];
            /** @type {any} */ (window).electronAPI = {
                jusoSearch: async (/** @type {any} */ p) => {
                    /** @type {any} */ (window).__jusoCalls.push(p.keyword);
                    return { ok: true, items: [], total: 0 };
                },
            };
        });
        await page.goto('/soil/');
        await page.waitForLoadState('networkidle');
        await page.evaluate(() => document.getElementById('searchAddressBtn')?.click());
        await expect(page.locator('#addressModal .juso-search-input')).toBeVisible();
    }

    test('예시를 누르면 입력칸이 채워지고 그 말로 검색한다', async ({ page }) => {
        await openSoilModal(page);
        const ex = page.locator('#addressModal .juso-example').first();
        const text = (await ex.textContent()) || '';
        await ex.click();
        await expect(page.locator('#addressModal .juso-search-input')).toHaveValue(text);
        await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__jusoCalls)).toEqual([text]);
    });

    test('키보드(Tab → Enter)로도 예시 검색이 된다', async ({ page }) => {
        await openSoilModal(page);
        const ex = page.locator('#addressModal .juso-example').nth(1);
        const text = (await ex.textContent()) || '';
        await ex.focus();
        await page.keyboard.press('Enter');
        await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__jusoCalls)).toEqual([text]);
    });

    test('0건이던 「봉성로」 예시·placeholder가 없다', async ({ page }) => {
        await openSoilModal(page);
        const html = await page.locator('#addressModal .juso-search-wrap').innerHTML();
        expect(html).not.toContain('봉성로');
        expect(await page.locator('#addressModal .juso-example').count()).toBeGreaterThanOrEqual(3);
    });

    test('응답이 늦는 동안 다른 예시를 눌러도 최신 검색 결과만 남는다', async ({ page }) => {
        // 첫 요청은 풀어 줄 때까지 붙잡아 두고, 둘째 요청은 즉시 응답한다
        await page.addInitScript(() => {
            const w = /** @type {any} */ (window);
            w.__calls = [];
            w.__releaseFirst = null;
            w.electronAPI = {
                jusoSearch: (/** @type {any} */ p) => {
                    w.__calls.push(p.keyword);
                    const item = (/** @type {string} */ road) => ({ roadAddr: road, roadAddrPart1: road, jibunAddr: '지번', zipNo: '11111', bdNm: '', bdKdcd: '0' });
                    if (w.__calls.length === 1) {
                        return new Promise((resolve) => {
                            w.__releaseFirst = () => resolve({ ok: true, items: [item('늦은응답-첫번째')], total: 1 });
                        });
                    }
                    return Promise.resolve({ ok: true, items: [item('최신응답-두번째')], total: 1 });
                },
            };
        });
        await page.goto('/soil/');
        await page.waitForLoadState('networkidle');
        await page.evaluate(() => document.getElementById('searchAddressBtn')?.click());
        const examples = page.locator('#addressModal .juso-example');
        const second = (await examples.nth(1).textContent()) || '';
        await examples.nth(0).click();
        await examples.nth(1).click();
        await expect(page.locator('#addressModal .juso-item-road strong')).toHaveText('최신응답-두번째');
        // 늦은 첫 응답이 이제 도착해도 화면·입력칸을 덮어쓰지 않는다
        await page.evaluate(() => /** @type {any} */ (window).__releaseFirst());
        await page.waitForTimeout(100);
        await expect(page.locator('#addressModal .juso-item-road strong')).toHaveText('최신응답-두번째');
        await expect(page.locator('#addressModal .juso-search-input')).toHaveValue(second);
        await expect(page.locator('#addressModal .juso-search-btn')).toBeEnabled();
        expect(await page.evaluate(() => /** @type {any} */ (window).__calls)).toHaveLength(2);
    });

    test('닫은 직후(100ms 안) 다시 열어도 새 검색 결과가 지워지지 않는다', async ({ page }) => {
        await page.addInitScript(() => {
            /** @type {any} */ (window).electronAPI = {
                jusoSearch: async () => ({ ok: true, total: 1, items: [{ roadAddr: '재오픈-결과', roadAddrPart1: '', jibunAddr: '지번', zipNo: '11111', bdNm: '', bdKdcd: '0' }] }),
            };
        });
        await page.goto('/soil/');
        await page.waitForLoadState('networkidle');
        await page.evaluate(() => document.getElementById('searchAddressBtn')?.click());
        await expect(page.locator('#addressModal .juso-search-input')).toBeVisible();
        // 같은 틱에서 닫고 다시 연다 — 닫기의 100ms 초기화 타이머가 아직 살아 있다
        await page.evaluate(() => {
            document.getElementById('closeAddressModal')?.click();
            document.getElementById('searchAddressBtn')?.click();
        });
        await page.locator('#addressModal .juso-example').first().click();
        await expect(page.locator('#addressModal .juso-item-road strong')).toHaveText('재오픈-결과');
        await page.waitForTimeout(300); // 옛 타이머가 있었다면 이 사이에 모달 내용을 지운다
        await expect(page.locator('#addressModal .juso-item-road strong')).toHaveText('재오픈-결과');
    });

    test('같은 검색어·페이지 연타는 요청 한 번만 낸다', async ({ page }) => {
        await page.addInitScript(() => {
            const w = /** @type {any} */ (window);
            w.__calls = [];
            w.electronAPI = {
                jusoSearch: (/** @type {any} */ p) => {
                    w.__calls.push(p.keyword);
                    return new Promise((resolve) => setTimeout(() => resolve({ ok: true, total: 1, items: [{ roadAddr: '연타-결과', roadAddrPart1: '', jibunAddr: '지번', zipNo: '11111', bdNm: '', bdKdcd: '0' }] }), 300));
                },
            };
        });
        await page.goto('/soil/');
        await page.waitForLoadState('networkidle');
        await page.evaluate(() => document.getElementById('searchAddressBtn')?.click());
        await expect(page.locator('#addressModal .juso-search-input')).toBeVisible();
        await page.evaluate(() => {
            const ex = /** @type {HTMLElement} */ (document.querySelector('#addressModal .juso-example'));
            for (let i = 0; i < 6; i++) ex.click();
        });
        await expect(page.locator('#addressModal .juso-item-road strong')).toHaveText('연타-결과');
        expect(await page.evaluate(() => /** @type {any} */ (window).__calls)).toHaveLength(1);
    });
});
