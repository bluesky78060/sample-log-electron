// @ts-check
// SAMPL-1-209: 설정 화면 체크박스가 입력칸처럼 전체 너비로 늘어나던 것
//
// `.form-group input { width: 100% }`가 체크박스·라디오에도 걸려 박스가 테두리 입력칸이 되고
// 라벨이 오른쪽 끝으로 밀렸다. 박스의 실제 폭과, 라벨과 같은 줄에 있는지를 잰다.
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
const { test, expect } = require('./helpers/fixtures');

test('설정의 체크박스·라디오는 입력칸처럼 늘어나지 않고 라벨과 한 줄에 놓인다', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/settings/');
    const toggle = page.locator('#subLotSettingToggle');
    await expect(toggle).toBeVisible();

    const m = await page.evaluate(() => {
        const out = [];
        document.querySelectorAll('input[type="checkbox"], input[type="radio"]').forEach((el) => {
            const input = /** @type {HTMLInputElement} */ (el);
            const label = input.closest('label');
            const ib = input.getBoundingClientRect();
            const lb = label ? label.getBoundingClientRect() : null;
            out.push({ id: input.id, w: ib.width, h: ib.height, labelH: lb ? lb.height : 0,
                labelRight: lb ? lb.right : 0, inputRight: ib.right });
        });
        return out;
    });
    expect(m.length).toBeGreaterThan(0);
    for (const c of m) {
        expect(c.w, `${c.id} 폭`).toBeLessThan(40);
        expect(c.labelH, `${c.id} 라벨이 한 줄`).toBeLessThan(40);
    }
});
