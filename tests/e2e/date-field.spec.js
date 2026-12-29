// @ts-check
const { test, expect } = require('./helpers/fixtures');

/**
 * 공용 날짜 입력 (SAMPL-1-194): 5폼 접수일자가 년-월-일 텍스트 입력 + 달력 버튼이고, 저장 값은 ISO 그대로다.
 * native 달력 팝업 자체는 자동화로 조작할 수 없어 숨은 picker 칸의 change 로 대신한다(실제 팝업은 소유자 확인 목록).
 */

const TYPES = [
    {
        key: 'soil', path: '/soil/',
        fill: async (page) => {
            for (const [sel, v] of [['.lot-address-input', '내성리 123'], ['.crop-direct-input', '고추'], ['.area-direct-input', '500']]) {
                const el = page.locator(sel).first();
                await el.fill(v);
                await el.dispatchEvent('input');
            }
            await page.selectOption('#purpose', '일반재배');
            await page.click('.reception-method-btn[data-method="우편"]');
        },
    },
    {
        key: 'water', path: '/water/',
        fill: async (page) => {
            await page.click('.reception-method-btn[data-method="방문"]');
            await page.selectOption('#sampleName', '지하수');
            await page.locator('.sampling-location-input').first().fill('내성리 지하수');
        },
    },
    {
        key: 'compost', path: '/compost/',
        fill: async (page) => {
            await page.fill('#farmName', '날짜농장');
            await page.locator('.animal-type-options label.checkbox-card').filter({ hasText: '소' }).click();
        },
    },
    {
        key: 'heavy-metal', path: '/heavy-metal/',
        fill: async (page) => {
            await page.fill('#samplingLocation', '봉화군 내성리');
            await page.fill('#cropName', '벼');
            await page.fill('#samplingDate', '2026-12-01');
            await page.locator('label.analysis-item').first().click();
            await page.locator('input[name="purpose"]').first().evaluate((el) => /** @type {HTMLElement} */ (el).click());
            await page.click('.reception-method-btn[data-method="우편"]');
        },
    },
    {
        key: 'pesticide', path: '/pesticide/',
        fill: async (page) => {
            await page.locator('.request-item .request-crop-name').first().fill('사과');
            await page.selectOption('#purpose', '참고용');
            await page.click('.reception-method-btn[data-method="우편"]');
        },
    },
];

/** localStorage 의 모든 시료 레코드 중 이름이 같은 것 */
async function savedByName(page, name) {
    return page.evaluate((n) => {
        const out = [];
        for (let i = 0; i < localStorage.length; i++) {
            const k = /** @type {string} */ (localStorage.key(i));
            if (!/SampleLogs_\d{4}$/.test(k)) continue;
            try { for (const r of JSON.parse(localStorage.getItem(k) || '[]')) if (r && r.name === n) out.push(r); } catch { /* 무시 */ }
        }
        return out;
    }, name);
}

async function closeResultModal(page) {
    const modal = page.locator('#registrationResultModal');
    if (await modal.isVisible({ timeout: 1500 }).catch(() => false)) await page.click('#closeResultBtn');
}

for (const t of TYPES) {
    test.describe(`${t.key} 접수일자 날짜칸`, () => {
        test.beforeEach(async ({ page }) => {
            // 이 spec 은 2026 날짜를 저장 값으로 시험한다 — 올해가 아니면 뜨는 해 확인창(SAMPL-1-225)은 받아들인다
            page.on('dialog', (d) => d.accept());
            await page.goto(t.path);
            await page.evaluate(() => localStorage.clear());
            await page.reload();
            await page.waitForLoadState('networkidle');
        });

        test('텍스트 입력 + 달력 버튼, 오늘이 ISO 로 채워진다', async ({ page }) => {
            const date = page.locator('#date');
            await expect(date).toHaveAttribute('type', 'text');
            await expect(date).toHaveAttribute('placeholder', 'yyyy-mm-dd');
            await expect(date).toHaveAttribute('inputmode', 'numeric');
            await expect(date).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
            const btn = page.locator('.date-field:has(#date) .date-field-btn');
            await expect(btn).toBeVisible();
            await expect(btn).toHaveAttribute('aria-label', /접수일자/);
            // 라벨 연결 유지
            await expect(page.getByLabel('접수일자', { exact: true })).toHaveId('date');
        });

        test('숫자만 쳐서 저장하면 ISO 로 저장된다', async ({ page }) => {
            const name = `날짜${t.key}`;
            await page.fill('#name', name);
            await page.fill('#phoneNumber', '010-1234-5678');
            await t.fill(page);
            const date = page.locator('#date');
            await date.fill('');
            await date.pressSequentially('20261214');
            await expect(date).toHaveValue('2026-12-14');
            await page.click('#navSubmitBtn');
            await closeResultModal(page);
            await expect.poll(async () => (await savedByName(page, name)).map((r) => r.date)).toEqual(['2026-12-14']);
        });

        test('없는 날짜는 저장되지 않고 칸에 표시된다', async ({ page }) => {
            const name = `잘못${t.key}`;
            await page.fill('#name', name);
            await page.fill('#phoneNumber', '010-1234-5678');
            await t.fill(page);
            const date = page.locator('#date');
            await date.fill('');
            await date.pressSequentially('20260230');
            await date.blur();
            await expect(date).toHaveAttribute('aria-invalid', 'true');
            await page.click('#navSubmitBtn');
            await page.waitForTimeout(500);
            expect(await savedByName(page, name)).toEqual([]);
            // 고치면 저장된다
            await date.fill('2026-02-28');
            await date.blur();
            await expect(date).not.toHaveAttribute('aria-invalid', 'true');
            await page.click('#navSubmitBtn');
            await closeResultModal(page);
            await expect.poll(async () => (await savedByName(page, name)).map((r) => r.date)).toEqual(['2026-02-28']);
        });

        test('붙여넣기 2026.1.5 → 2026-01-05', async ({ page }) => {
            const date = page.locator('#date');
            await date.fill('2026.1.5');
            await date.blur();
            await expect(date).toHaveValue('2026-01-05');
        });

        test('달력에서 고른 값이 칸에 들어간다(숨은 picker change)', async ({ page }) => {
            const picked = await page.evaluate(() => {
                const el = /** @type {HTMLInputElement} */ (document.getElementById('date'));
                const picker = /** @type {HTMLInputElement} */ (el.parentElement?.querySelector('.date-field-picker'));
                picker.value = '2025-03-09';
                picker.dispatchEvent(new Event('change'));
                return el.value;
            });
            expect(picked).toBe('2025-03-09');
        });

        // F1: 실제 키 입력으로 월만 교체해 저장 — 최종 문자열을 한 번에 넣지 않는다
        for (const [typed, want] of [['11', '2026-11-14'], ['10', '2026-10-14'], ['03', '2026-03-14']]) {
            test(`월 선택 후 키보드 ${typed} → 저장 ${want}`, async ({ page }) => {
                const name = `월교체${t.key}${typed}`;
                await page.fill('#name', name);
                await page.fill('#phoneNumber', '010-1234-5678');
                await t.fill(page);
                const date = page.locator('#date');
                await date.fill('2026-12-14');
                await date.evaluate((el) => { const i = /** @type {HTMLInputElement} */ (el); i.focus(); i.setSelectionRange(5, 7); });
                await page.keyboard.type(typed);
                await page.keyboard.press('Tab');
                await expect(date).toHaveValue(want);
                await page.click('#navSubmitBtn');
                await closeResultModal(page);
                await expect.poll(async () => (await savedByName(page, name)).map((r) => r.date)).toEqual([want]);
            });
        }

        test('일·연도 선택 교체, 전체 선택 후 재입력, 끼우기 거부, 백스페이스', async ({ page }) => {
            const date = page.locator('#date');
            const sel = (a, b) => date.evaluate((el, [x, y]) => { const i = /** @type {HTMLInputElement} */ (el); i.focus(); i.setSelectionRange(x, y); }, [a, b]);
            await date.fill('2026-12-14');
            await sel(8, 10); await page.keyboard.type('3'); await page.keyboard.press('Tab');
            await expect(date).toHaveValue('2026-12-03');
            await sel(0, 4); await page.keyboard.type('2025');
            await expect(date).toHaveValue('2025-12-03');
            await sel(0, 10); await page.keyboard.type('20240229');
            await expect(date).toHaveValue('2024-02-29');
            await sel(7, 7); await page.keyboard.type('1');
            await expect(date).toHaveValue('2024-02-29');
            await sel(10, 10);
            for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace');
            expect(await date.evaluate((el) => /** @type {HTMLInputElement} */ (el).selectionStart)).toBe(6);
            await page.keyboard.type('301');
            await expect(date).toHaveValue('2024-03-01');
        });

        // F2: 실제 한 번 삽입 경로
        test('빈 칸에 「2026. 12. 14.」 한 번 삽입 → 2026-12-14', async ({ page }) => {
            const date = page.locator('#date');
            await date.fill('');
            await date.focus();
            await page.keyboard.insertText('2026. 12. 14.');
            await page.keyboard.press('Tab');
            await expect(date).toHaveValue('2026-12-14');
        });

        // F3: 잘못된 날짜로 nav 등록을 한 번 누르면 같은 안내는 한 번만
        test('잘못된 날짜 등록 시 같은 안내 토스트가 겹치지 않는다', async ({ page }) => {
            await page.fill('#name', `토스트${t.key}`);
            await page.fill('#phoneNumber', '010-1234-5678');
            await t.fill(page);
            const date = page.locator('#date');
            await date.fill('');
            await date.focus();
            await page.keyboard.type('20260230');
            await page.click('#navSubmitBtn');
            await page.waitForTimeout(300);
            const msgs = await page.locator('#toastContainer .toast-message').allTextContents();
            expect(msgs.filter((m) => m.includes('yyyy-mm-dd')).length).toBe(1);
            await expect(date).toBeFocused();
            expect(await savedByName(page, `토스트${t.key}`)).toEqual([]);
        });
    });
}

test.describe('같은 화면의 다른 날짜칸', () => {
    test('토양 검색기간: 년-월-일로 입력되고 필터에 쓰인다', async ({ page }) => {
        await page.goto('/soil/');
        await page.waitForLoadState('networkidle');
        await page.click('[data-view="list"]');
        await page.click('#openSearchModalBtn');
        const from = page.locator('#searchDateFromInput');
        await expect(from).toHaveAttribute('type', 'text');
        await from.pressSequentially('20250101');
        await expect(from).toHaveValue('2025-01-01');
        await page.locator('#searchDateToInput').pressSequentially('20251231');
        await expect(page.locator('#searchDateToInput')).toHaveValue('2025-12-31');
    });

    for (const p of ['/soil/', '/water/', '/compost/', '/heavy-metal/', '/pesticide/']) {
        test(`${p} 모든 date 칸이 바뀌었다(native date 는 숨은 picker 뿐)`, async ({ page }) => {
            await page.goto(p);
            await page.waitForLoadState('networkidle');
            const bad = await page.evaluate(() => [...document.querySelectorAll('input[type="date"]')]
                .filter((e) => !(/** @type {HTMLElement} */ (e).dataset.dateFieldPicker)).map((e) => e.id));
            expect(bad).toEqual([]);
            const mail = page.locator('#mailDateInput');
            await expect(mail).toHaveAttribute('type', 'text');
            await expect(page.locator('#importDate')).toHaveAttribute('type', 'text');
        });
    }

    for (const p of ['/water-analysis/', '/heuktoram/']) {
        test(`${p} 일괄 검사일자`, async ({ page }) => {
            await page.goto(p);
            await page.waitForLoadState('networkidle');
            const bulk = page.locator('#bulkTestDate');
            await expect(bulk).toHaveAttribute('type', 'text');
            await bulk.pressSequentially('20261214');
            await expect(bulk).toHaveValue('2026-12-14');
        });
    }
});
