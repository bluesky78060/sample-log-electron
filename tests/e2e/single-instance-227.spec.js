// @ts-check
// 앱을 두 번 켜면 두 번째 실행은 창을 만들지 않고 끝나고 첫 창을 앞으로 가져와야 한다 (SAMPL-1-227) — 임시 userData 로만 띄운다
const { test, expect, _electron } = require('@playwright/test');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const electronPath = /** @type {string} */ (/** @type {unknown} */ (require('electron')));

const ROOT = path.join(__dirname, '..', '..');

/**
 * 같은 userData 로 첫 앱을 띄우고, between 뒤에 두 번째 실행을 한다. 두 번째가 끝나지 않으면 죽이고 'still running'
 * @param {(app: import('@playwright/test').ElectronApplication) => Promise<void>} between
 * @param {(app: import('@playwright/test').ElectronApplication, exit: unknown) => Promise<void>} check
 */
async function launchTwice(between, check) {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'sampl-227-'));
    const args = [ROOT, `--user-data-dir=${userData}`];
    const first = await _electron.launch({ args });
    const second = { proc: /** @type {import('node:child_process').ChildProcess | null} */ (null) };
    try {
        await first.firstWindow();
        // 실제 앱 데이터가 아닌 임시 폴더로 떴는지 — 잠금도 이 폴더 단위다
        expect(await first.evaluate(({ app }) => app.getPath('userData'))).toBe(fs.realpathSync(userData));
        await between(first);
        const proc = second.proc = spawn(electronPath, args, { stdio: 'ignore' });
        const exit = await new Promise((resolve) => {
            const timer = setTimeout(() => resolve('still running'), 15000);
            proc.on('exit', (code) => { clearTimeout(timer); resolve(code); });
        });
        await check(first, exit);
    } finally {
        if (second.proc && second.proc.exitCode === null) second.proc.kill();
        await first.close();
        fs.rmSync(userData, { recursive: true, force: true });
    }
}

const windowCount = (/** @type {import('@playwright/test').ElectronApplication} */ app) =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
const firstMinimized = (/** @type {import('@playwright/test').ElectronApplication} */ app) =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized());

test.describe.configure({ timeout: 60000 });

test('두 번째 실행은 곧 끝나고 첫 창 하나만 남는다', async () => {
    await launchTwice(async () => {}, async (first, exit) => {
        expect(exit).toBe(0);
        expect(await windowCount(first)).toBe(1);
    });
});

test('최소화한 첫 창을 다시 실행하면 되살린다', async () => {
    await launchTwice(async (first) => {
        await first.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize());
        await expect.poll(() => firstMinimized(first)).toBe(true);
    }, async (first, exit) => {
        expect(exit).toBe(0);
        await expect.poll(() => firstMinimized(first)).toBe(false);
    });
});

test('창을 모두 닫은 채 남은 앱에 다시 실행하면 창을 새로 연다', async () => {
    // 창을 모두 닫아도 앱이 남는 것은 macOS 뿐이다(index.js window-all-closed)
    test.skip(process.platform !== 'darwin', 'macOS 동작');
    await launchTwice(async (first) => {
        await first.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.destroy()));
    }, async (first, exit) => {
        expect(exit).toBe(0);
        await expect.poll(() => windowCount(first)).toBe(1);
    });
});
