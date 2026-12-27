// SAMPL-1-214: 다크 모드에서 글자가 안 보이거나 흰 덩어리가 박히는 문제 — 화면에 실제로 그려진 값으로 단정한다.
//
// 발단: 목록 행에 마우스를 올리면 오른쪽 고정 「관리」 칸만 흰 배경이 되어 「수정」「삭제」가 안 보였다.
// 라이트의 `tr:hover td.col-action`(명시도 0,3,3)이 다크의 `[data-theme=dark] .col-action`(0,3,0)을 이긴 것이다.
// CSS 소스를 읽어서는 안 보이는 종류라, 브라우저가 최종으로 고른 색을 `helpers/dark-audit.js`로 잰다.
//
// 이 스펙의 각 테스트는 **고친 CSS를 되돌리면 실패해야 한다** — 베이스라인 빌드로 돌려 실제로 확인했다.
//
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
// ⚠️ 한계: 이미지 위 글자, ::before/::after 가 그리는 면은 재지 못한다(helpers/dark-audit.js 상단 참조).
const { test, expect } = require('@playwright/test');
const { auditDark, formatFinding } = require('./helpers/dark-audit');

// 중금속 목록은 완료 행에 `row-completed` 클래스를 달지 않는다(완료 버튼만 바뀐다)
const NO_COMPLETED_ROW = '중금속 목록에는 완료 행 클래스가 없다';

const YEAR = String(new Date().getFullYear());

const TYPES = [
    { id: 'soil', path: '/soil/', mgr: 'soilManager', key: 'soilSampleLogs', stats: '#btnStatistics', modal: '#statisticsModal', hoverLight: 'rgb(250, 248, 245)' },
    { id: 'water', path: '/water/', mgr: 'waterManager', key: 'waterSampleLogs', stats: '#btnStatistics', modal: '#statisticsModal', hoverLight: 'rgb(240, 249, 255)' },
    { id: 'compost', path: '/compost/', mgr: 'compostManager', key: 'compostSampleLogs', stats: '#statsBtn', modal: '#statsModal', hoverLight: 'rgb(240, 253, 244)' },
    { id: 'heavy-metal', path: '/heavy-metal/', mgr: 'heavyMetalManager', key: 'heavyMetalSampleLogs', stats: '#btnStatistics', modal: '#statisticsModal', hoverLight: 'rgb(255, 251, 235)' },
    { id: 'pesticide', path: '/pesticide/', mgr: 'pesticideManager', key: 'pesticideSampleLogs', stats: '#btnStatistics', modal: '#statisticsModal', hoverLight: 'rgb(254, 242, 242)' },
];

/** 합성 접수 — 실제 데이터가 아니다. 1번(두 번째 행)만 완료. */
function fakeLogs(n) {
    const addr = '경상북도 봉화군 봉화읍 내성리 224-15번지';
    return Array.from({ length: n }, (_, i) => ({
        id: `r${i}`, receptionNumber: String(300 + i), name: `김농부${i}`,
        phoneNumber: '010-1234-5678', date: `${YEAR}-08-21`,
        subCategory: '밭', landClass1: '농가의뢰', purpose: '토양검정',
        receptionMethod: '방문', lotAddress: addr, samplingLocation: addr,
        address: addr, farmName: `봉화농원${i}`, sampleName: `시료${i}`,
        area: '1000', cropsDisplay: '고추, 배추', note: '합성',
        isComplete: i === 1, parcelIndex: 1, cropIndex: 0, parcels: [],
    }));
}

/** 외부로 나가는 요청은 막는다 — 합성 데이터가 밖으로 나가지도, 밖의 응답이 섞이지도 않게 */
async function blockNetwork(page) {
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    await page.route(/firebaseio\.com|firestore\.googleapis|identitytoolkit|securetoken|juso\.go\.kr|foodsafetykorea|rda\.go\.kr|nongsaro|api\.ipify/, (r) => r.abort());
}

/** @param {import('@playwright/test').Page} page @param {string} path @param {{theme?: string, seed?: Record<string,string>}} [o] */
async function open(page, path, o = {}) {
    const theme = o.theme || 'dark';
    await blockNetwork(page);
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    await page.addInitScript(([th, seed]) => {
        try {
            localStorage.setItem('theme-preference', th);
            Object.entries(seed || {}).forEach(([k, v]) => {
                if (!localStorage.getItem('__seeded_' + k)) {
                    localStorage.setItem(k, v);
                    localStorage.setItem('__seeded_' + k, '1');
                }
            });
        } catch (e) { /* noop */ }
    }, [theme, o.seed || {}]);
    await page.goto(path);
    await page.waitForLoadState('networkidle');
}

async function showList(page, t, n = 6) {
    await page.waitForFunction((m) => typeof window[m] !== 'undefined', t.mgr);
    await page.evaluate(([m, logs]) => {
        const mgr = window[m];
        localStorage.setItem(mgr.getStorageKey(mgr.selectedYear), JSON.stringify(logs));
        mgr.sampleLogs = logs;
        if (typeof mgr.switchView === 'function') mgr.switchView('list');
        // 기본 필터가 「미완료」라 완료 행은 그려지지 않는다 — 완료 행 상태를 재려면 전체로 바꿔야 한다
        const sel = document.getElementById('completedFilter');
        if (sel) { sel.value = ''; sel.dispatchEvent(new Event('change', { bubbles: true })); }
        mgr.filterAndRenderLogs();
    }, [t.mgr, fakeLogs(n)]);
    await page.waitForSelector('.data-table tbody tr');
}

/** 범위 안에서 찾은 것이 없어야 한다. 실패하면 어느 요소가 어떤 색인지 그대로 나온다. */
async function expectClean(page, scopeSelector, what, extra = {}) {
    expect(await page.locator(scopeSelector).count(), `${what}: 대상 ${scopeSelector} 이(가) 없다`).toBeGreaterThan(0);
    const found = await auditDark(page, { scopeSelector, includeLightSurface: true, ...extra });
    expect(found.map(formatFinding), what).toEqual([]);
}

test.describe('다크 모드 — 목록 행 상태의 고정·관리 칸 (SAMPL-1-214)', () => {
    for (const t of TYPES) {
        test.describe(t.id, () => {
            test.beforeEach(async ({ page }) => {
                await open(page, t.path);
                await showList(page, t);
            });

            // 🚨 담당자가 보고한 증상: 마우스를 올리면 관리 칸만 흰 배경이 되어 수정·삭제가 안 보인다
            test('마우스를 올린 행의 관리 칸·고정 칸이 어둡다', async ({ page }) => {
                await page.locator('.data-table tbody tr:not(.farm-separator)').first().locator('td:visible').nth(3).hover();
                await expectClean(page, 'tbody tr:hover td.col-action', '관리 칸');
                await expectClean(page, 'tbody tr:hover td.sticky-col', '고정 칸');
            });

            test('완료 행의 관리 칸·고정 칸이 어둡다', async ({ page }) => {
                test.skip(t.id === 'heavy-metal', NO_COMPLETED_ROW);
                await page.mouse.move(2, 2);
                await expectClean(page, 'tbody tr.row-completed td.col-action', '완료 행 관리 칸');
                await expectClean(page, 'tbody tr.row-completed td.sticky-col', '완료 행 고정 칸');
            });

            test('완료 행에 마우스를 올려도 관리 칸이 어둡다', async ({ page }) => {
                test.skip(t.id === 'heavy-metal', NO_COMPLETED_ROW);
                await page.locator('.data-table tbody tr.row-completed').first().locator('td:visible').nth(3).hover();
                await expectClean(page, 'tbody tr.row-completed:hover td.col-action', '완료+올림 관리 칸');
                await expectClean(page, 'tbody tr.row-completed:hover td.sticky-col', '완료+올림 고정 칸');
            });

            // 고정 칸이 반투명이면 가로 스크롤 때 밑으로 지나가는 열의 글자가 비쳐 겹쳐 보인다
            test('마우스를 올려도 고정·관리 칸은 불투명하다', async ({ page }) => {
                await page.locator('.data-table tbody tr:not(.farm-separator)').first().locator('td:visible').nth(3).hover();
                const alphas = await page.evaluate(() => Array.from(
                    document.querySelectorAll('tbody tr:hover td.sticky-col, tbody tr:hover td.col-action'),
                ).map((td) => {
                    const m = getComputedStyle(td).backgroundColor.match(/rgba?\(([^)]+)\)/);
                    const parts = m ? m[1].split(/[ ,/]+/) : [];
                    return parts.length > 3 ? parseFloat(parts[3]) : 1;
                }));
                expect(alphas.length).toBeGreaterThan(0);
                alphas.forEach((a) => expect(a, '고정·관리 칸 배경 알파').toBe(1));
            });

            // 라이트 모드는 바뀌지 않아야 한다
            test('라이트 모드의 마우스 올림·완료 색은 그대로다', async ({ page }) => {
                test.skip(t.id === 'heavy-metal', NO_COMPLETED_ROW);
                const light = await page.context().newPage();
                await open(light, t.path, { theme: 'light' });
                await showList(light, t);
                await light.locator('.data-table tbody tr:not(.farm-separator)').first().locator('td:visible').nth(3).hover();
                const hovered = await light.locator('tbody tr:hover td.col-action').evaluate((e) => getComputedStyle(e).backgroundColor);
                expect(hovered).toBe(t.hoverLight);
                await light.mouse.move(2, 2);
                const done = await light.locator('tbody tr.row-completed td.col-action').first().evaluate((e) => getComputedStyle(e).backgroundColor);
                expect(done).toBe('rgb(240, 253, 244)');
            });

            // 인쇄 출력은 건드리지 않는다 — 이번 보정은 화면 전용이다
            test('인쇄 미디어에서는 다크 보정이 적용되지 않는다', async ({ page }) => {
                test.skip(t.id === 'heavy-metal', NO_COMPLETED_ROW);
                await page.emulateMedia({ media: 'print' });
                await page.mouse.move(2, 2);
                const done = await page.locator('tbody tr.row-completed td.sticky-col').first().evaluate((e) => getComputedStyle(e).backgroundColor);
                expect(done, '인쇄 때 완료 행 고정 칸 배경(보정 전 값)').toBe('rgb(240, 253, 244)');
            });
        });
    }
});

test.describe('다크 모드 — 상단 바 (SAMPL-1-214)', () => {
    for (const t of TYPES) {
        test(`${t.id}: 드롭다운 화살표(▼)와 버튼 아이콘이 보인다`, async ({ page }) => {
            await open(page, t.path);
            await page.waitForFunction((m) => typeof window[m] !== 'undefined', t.mgr);
            await expectClean(page, '.brand-dropdown-trigger', '브랜드 드롭다운');
            // 상단 바 버튼 아이콘은 잔류농약만 따로 어두운 색을 박아 놓았다
            if (t.id === 'pesticide') await expectClean(page, '.pesticide-navbar', '잔류농약 상단 바', { includeLightSurface: false });
        });

        test(`${t.id}: 드롭다운에서 지금 화면 표시(active)가 읽힌다`, async ({ page }) => {
            await open(page, t.path);
            await page.locator('.brand-dropdown-trigger').first().click();
            await expectClean(page, '.dropdown-item.active', '활성 항목');
        });
    }
});

test.describe('다크 모드 — 통계 모달 (SAMPL-1-214)', () => {
    for (const t of TYPES) {
        // `#statisticsModal .modal-content`가 ID 선택자라 일반 다크 규칙을 이겨 흰 판이었다
        test(`${t.id}: 통계 모달이 어둡다`, async ({ page }) => {
            await open(page, t.path);
            await showList(page, t);
            await page.locator(t.stats).click();
            await page.waitForSelector(`${t.modal} .stat-card`);
            await expectClean(page, `${t.modal} .modal-content`, '통계 모달');
        });
    }
});

test.describe('다크 모드 — 통계·완료 버튼·뒤로가기 (SAMPL-1-214)', () => {
    // 월별 막대 값 글자색이 #333 으로 박혀 있었다
    test('compost: 통계 월별 막대 값이 읽힌다', async ({ page }) => {
        const t = TYPES[2];
        await open(page, t.path);
        await showList(page, t);
        await page.locator(t.stats).click();
        await page.waitForSelector('#statsModal .monthly-bar-value');
        // 모달 본문이 스크롤이라 막대 그래프는 접힌 곳에 있다 — 화면에 들어와야 잴 수 있다
        await page.locator('#statsModal .monthly-bar-value').first().scrollIntoViewIfNeeded();
        await expectClean(page, '#statsModal .monthly-bar-value', '월별 막대 값');
    });

    for (const t of TYPES) {
        test(`${t.id}: 완료 원형 버튼이 흰 원으로 떠 있지 않다`, async ({ page }) => {
            await open(page, t.path);
            await showList(page, t);
            await page.mouse.move(2, 2);
            await expectClean(page, '.btn-complete:not(.completed)', '완료 원형 버튼');
        });
    }

    for (const path of ['/compost-analysis/', '/heavy-metal-analysis/']) {
        test(`${path}: 뒤로가기 버튼에 마우스를 올려도 읽힌다`, async ({ page }) => {
            await open(page, path);
            await page.locator('#backBtn').hover();
            await expectClean(page, '#backBtn', '뒤로가기');
        });
    }
});

test.describe('다크 모드 — 일괄 버튼·배지 (SAMPL-1-214)', () => {
    for (const t of TYPES) {
        test(`${t.id}: 일괄 완료·선택 삭제·발송일자 버튼이 흰 덩어리가 아니다`, async ({ page }) => {
            await open(page, t.path);
            await showList(page, t);
            for (const sel of ['.btn-bulk-complete', '.btn-bulk-delete', '.btn-bulk-mail']) {
                if (await page.locator(sel).count()) await expectClean(page, sel, sel);
            }
        });
    }

    // 배지는 표 안에서만 쓰여 화면에 안 보일 때가 있다 — 실제 마크업을 보이는 상자에 꽂아 잰다
    test('compost: 축종 배지가 어둡다', async ({ page }) => {
        await open(page, '/compost/');
        await page.waitForFunction(() => typeof window['compostManager'] !== 'undefined');
        await page.evaluate(() => {
            const box = document.createElement('div');
            box.id = '__badges';
            box.style.cssText = 'position:fixed;left:10px;top:10px;z-index:99999;padding:8px;display:flex;gap:8px';
            box.innerHTML = ['소', '돼지', '닭·오리 등', '기타'].map((k) => window['compostManager'].getAnimalTypeBadge(k)).join('');
            document.body.appendChild(box);
        });
        await expectClean(page, '#__badges .animal-type-badge', '축종 배지');
    });
});

test.describe('다크 모드 — 잔류농약 (SAMPL-1-214)', () => {
    const t = TYPES[4];
    test.beforeEach(async ({ page }) => {
        await open(page, t.path);
        await showList(page, t);
    });

    test('표 머리글 글자가 읽힌다', async ({ page }) => {
        await expectClean(page, '.data-table thead', '표 머리글');
    });

    test('행에 마우스를 올려도 행 전체가 흰 판이 되지 않는다', async ({ page }) => {
        await page.locator('.data-table tbody tr:not(.farm-separator)').first().locator('td:visible').nth(3).hover();
        await expectClean(page, '.data-table tbody tr:hover', '올린 행');
    });

    test('수정·삭제 버튼 글자가 읽힌다', async ({ page }) => {
        await expectClean(page, '.table-actions', '수정·삭제 버튼');
    });
});

test.describe('다크 모드 — 분석결과 버튼 툴팁 (SAMPL-1-214)', () => {
    const CASES = [
        { t: TYPES[1], btn: '#waterAnalysisBtn' },
        { t: TYPES[2], btn: '#compostAnalysisViewBtn' },
        { t: TYPES[3], btn: '#heavyMetalAnalysisViewBtn' },
        { t: TYPES[4], btn: '#pesticideAnalysisBtn' },
    ];
    for (const { t, btn } of CASES) {
        // 툴팁 바탕은 다크에서 밝은색으로 뒤집히는데 `!important` 흰 글자가 그대로였다
        test(`${t.id}: 마우스를 올리면 뜨는 라벨이 읽힌다`, async ({ page }) => {
            await open(page, t.path);
            await page.waitForFunction((m) => typeof window[m] !== 'undefined', t.mgr);
            await page.locator(btn).hover();
            // 툴팁 바탕은 다크에서 일부러 밝다(뒤집힌 색) — 글자가 그 위에서 읽히는지만 본다
            await expectClean(page, `${btn} .util-btn-label`, '툴팁 라벨', { includeLightSurface: false });
        });
    }
});

test.describe('다크 모드 — 토양 폼 (SAMPL-1-214)', () => {
    const t = TYPES[0];

    // `var(--gray-800)`을 바탕으로 써서(다크에서는 이미 밝은 색) 흰 판 위에 흰 글자였다
    test('필지를 둘 이상 만들 때 나오는 「한 시료 묶음」 상자가 읽힌다', async ({ page }) => {
        await open(page, t.path);
        await page.waitForFunction(() => typeof window['soilManager'] !== 'undefined');
        await page.locator('#addParcelBtn').click();
        await page.waitForSelector('#sampleBundleBox:not([hidden])');
        await expectClean(page, '#sampleBundleBox', '묶음 상자');
    });

    test('필지 입력칸의 안내 글(placeholder)이 읽힌다', async ({ page }) => {
        await open(page, t.path);
        await page.waitForFunction(() => typeof window['soilManager'] !== 'undefined');
        await expectClean(page, '.parcel-card', '필지 카드');
    });

    test('흙토람 결과 가져오기 창의 「자동 매핑 추정」 버튼이 흰 판이 아니다', async ({ page }) => {
        await open(page, t.path);
        await showList(page, t);
        await page.locator('#soilImportBtn').click();
        await page.waitForSelector('.sri-automap', { state: 'attached' });
        await expectClean(page, '.sri-maphead .sri-automap', '자동 매핑 추정 버튼');
    });
});

test.describe('다크 모드 — 설정 화면 (SAMPL-1-214)', () => {
    test('식품안전나라 API 칸과 안내·상태 패널이 읽힌다', async ({ page }) => {
        await open(page, '/settings/');
        await expectClean(page, '#mrlApiKey', 'API 키 입력칸');
        await expectClean(page, 'label[for="mrlApiKey"]', 'API 키 라벨');
        await expectClean(page, '#mrlCacheStatus', 'MRL 캐시 상태');
        // 비활성(opacity)일 때도 바탕색 자체가 흰 글자를 받치는지 — 밝은 호박색이면 대비가 2 안팎이다
        const warnRatio = await page.locator('.btn-warning').first().evaluate((el) => {
            const [r, g, b] = getComputedStyle(el).backgroundColor.match(/\d+/g).map(Number);
            const lin = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
            return 1.05 / (0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b) + 0.05);
        });
        expect(warnRatio, '.btn-warning 흰 글자 대비').toBeGreaterThanOrEqual(4.5);
        // 안내 상자 안의 작은 글씨·경고 줄
        for (const s of await page.locator('.alert.alert-info').all()) {
            const found = await s.evaluate((el) => !!el.querySelector('small'));
            if (found) {
                const id = await s.evaluate((el) => { el.id = el.id || `__alert-${Math.random().toString(36).slice(2)}`; return el.id; });
                await expectClean(page, `#${id}`, '안내 상자');
            }
        }
    });

    // 동작 뒤에 생기는 요소도 잰다 — 점검 결과의 연노랑·분홍 상자
    test('접수번호 점검 결과 상자(문제 있음·읽지 못함)가 읽힌다', async ({ page }) => {
        const dup = fakeLogs(3).map((l, i) => ({ ...l, receptionNumber: i === 2 ? '300' : l.receptionNumber }));
        await open(page, '/settings/', {
            seed: {
                [`soilSampleLogs_${YEAR}`]: JSON.stringify([...dup, { ...fakeLogs(1)[0], id: 'x9', receptionNumber: 'f301' }]),
                'soilSampleLogs_2024': '{손상된 JSON',
            },
        });
        await page.locator('#receptionAuditBtn').click();
        await page.waitForSelector('#receptionAuditResult > div');
        await expectClean(page, '#receptionAuditResult', '점검 결과');
    });
});

test.describe('다크 모드 — 릴리스·라벨·첫 화면 (SAMPL-1-214)', () => {
    test('릴리스: 「개선」 배지와 하단 문구가 읽힌다', async ({ page }) => {
        await open(page, '/release/');
        await expectClean(page, '.badge-improve', '개선 배지');
        await expectClean(page, '.footer-note', '하단 문구');
        await expectClean(page, '.version-card .version-date', '버전 날짜');
        await expectClean(page, '.version-card .toggle-btn', '펼치기 버튼');
    });

    test('라벨 인쇄: 필드 매핑 라벨과 미리보기 표가 읽힌다', async ({ page }) => {
        await open(page, '/label-print/', { seed: { labelPrintData: JSON.stringify(fakeLogs(3)) } });
        await page.waitForSelector('#labelDataTable table');
        await expectClean(page, '#labelFieldMapping', '필드 매핑');
        await expectClean(page, '#labelDataTable', '미리보기 표');
    });

    // 인쇄·라벨 출력물의 색은 바꾸지 않는다 — 시트는 다크에서도 흰 종이다
    test('라벨 시트 미리보기는 다크에서도 흰 종이 그대로다', async ({ page }) => {
        await open(page, '/label-print/', { seed: { labelPrintData: JSON.stringify(fakeLogs(3)) } });
        await page.waitForSelector('#labelDataTable table');
        await page.locator('#btnGenerateLabels').click();
        await page.waitForSelector('#labelModalSheet .label-preview', { state: 'attached' });
        const bg = await page.locator('#labelModalSheet .label-preview').first().evaluate((e) => getComputedStyle(e).backgroundColor);
        expect(bg).toBe('rgb(255, 255, 255)');
    });

    test('첫 화면: 기관명·버전 문구가 읽힌다', async ({ page }) => {
        await open(page, '/');
        await expectClean(page, '.footer', '푸터');
    });
});
