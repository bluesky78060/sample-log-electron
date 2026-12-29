// @ts-check
// SAMPL-1-210 / SAMPL-1-211
//  - 릴리스 화면: 인라인 <script> 는 Electron CSP(script-src 'self' file:)에 막혀 다크모드·접기 버튼이 죽는다
//  - 설정 화면: DOMPurify 가 import 평가 뒤에 대입돼, 모듈 평가 중 sanitizeHTML 이 태그를 글자로 이스케이프한다
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
const { test, expect } = require('./helpers/fixtures');

test('릴리스: CSP(script-src self)가 걸려도 다크모드·접기 버튼이 동작한다 (SAMPL-1-210)', async ({ page }) => {
    // 앱(src/index.js)과 같은 script-src. 인라인 스크립트는 여기서 차단된다.
    await page.route('**/release/**', async (route) => {
        const res = await route.fetch();
        await route.fulfill({
            response: res,
            headers: { ...res.headers(), 'content-security-policy': "script-src 'self'" },
        });
    });
    const violations = [];
    page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) violations.push(m.text()); });

    await page.goto('/release/');
    await page.waitForSelector('#themeToggleBtn');
    await page.click('#themeToggleBtn');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    const btn = page.locator('.toggle-btn').first();
    const card = page.locator('.version-card:has(.toggle-btn)').first();
    const before = await card.evaluate((el) => el.classList.contains('collapsed'));
    await btn.click();
    expect(await card.evaluate((el) => el.classList.contains('collapsed'))).toBe(!before);
    expect(violations, 'CSP 위반 로그가 없어야 한다').toEqual([]);
});

test('설정: 웹 환경 인증 파일 안내가 태그 글자가 아니라 마크업으로 보인다 (SAMPL-1-211)', async ({ page }) => {
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    await page.goto('/settings/');
    const info = page.locator('#authFileSection .alert-info');
    await expect(info.locator('strong')).toHaveText('인증 파일이란?');
    expect(await info.textContent()).not.toContain('<strong>');
});
