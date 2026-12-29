// @ts-check
// 설정의 내보내기는 5종의 올해 접수만 담는다 — 이름·설명이 「전체」·백업이라고 하지 않는다 (SAMPL-1-227)
const { test, expect } = require('@playwright/test');

const SCOPE = /지난 연도.*분석결과.*들어가지 않[^]*복원용 백업이 아닙니다/;

test('설정의 내보내기 버튼과 설명이 실제 범위를 말한다', async ({ page }) => {
    await page.goto('/settings/');
    const btn = page.locator('#exportAllBtn');
    await expect(btn).toHaveText(/올해 접수만 내보내기/);
    await expect(btn).not.toHaveText(/전체/);
    await expect(page.locator('#exportAllHelp')).toHaveText(SCOPE);
});

test('설명서의 로컬 데이터 관리가 실제 범위를 말한다', async ({ page }) => {
    await page.goto('/manual/');
    await expect(page.locator('#exportAllManual')).toHaveText(SCOPE);
});
