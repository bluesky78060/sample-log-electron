// @ts-check
// SAMPL-1-216: 퇴비 접수에서 「액비도 함께 접수」 — 한 번 접수로 퇴비(N)+액비(N+1) 2건
//
// 합성 데이터만 쓴다. 클라우드로 나가는 길(firebase·firestore·juso 등)은 전부 abort 한다.
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
const { test, expect } = require('@playwright/test');
const { auditDark, formatFinding } = require('./helpers/dark-audit');

const YEAR = String(new Date().getFullYear());
const STORAGE_KEY = `compostSampleLogs_${YEAR}`;

/** @param {import('@playwright/test').Page} page @param {{ theme?: string, seed?: any[] | null, now?: string | null }} [o] */
async function open(page, { theme = 'light', seed = null, now = null } = {}) {
    // 농가 ID 는 2027-01-01 이후 접수부터 붙는다(farmer-link) — 그 경로를 타려면 시계를 옮긴다
    if (now) await page.clock.setFixedTime(new Date(now));
    await page.route(/firebaseio\.com|firestore\.googleapis|identitytoolkit|securetoken|juso\.go\.kr|foodsafetykorea|rda\.go\.kr|nongsaro|api\.ipify/, (r) => r.abort());
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    await page.addInitScript(({ th, logs, key }) => {
        try {
            localStorage.setItem('theme-preference', th);
            if (logs && !localStorage.getItem('__seeded')) {
                localStorage.setItem(key, JSON.stringify(logs));
                localStorage.setItem('__seeded', '1');
            }
        } catch (e) { /* noop */ }
    }, { th: theme, logs: seed, key: STORAGE_KEY });
    await page.goto('/compost/');
    await page.waitForFunction(() => !!window.compostManager && window.compostManager.selectedYear);
    await page.waitForLoadState('networkidle');
}

/** 필수 칸을 채운다 — 합성 값 */
async function fillFarm(page, { animal = '돼지' } = {}) {
    await page.fill('#farmName', '합성축산');
    await page.fill('#name', '김가상');
    await page.fill('#phoneNumber', '010-0000-1111');
    await page.fill('#farmAddressFull', '봉화군 가상리 1');
    await page.fill('#farmArea', '2000');
    await page.locator('.animal-type-options label.checkbox-card').filter({ hasText: animal }).click();
}

const stored = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), STORAGE_KEY);
const seedLog = (n) => ({ id: `seed-${n}`, receptionNumber: String(n), name: '기존', phoneNumber: '010-9999-0000', date: `${YEAR}-03-02`, sampleType: '가축분퇴비', animalType: '소' });

test.describe('액비도 함께 접수 (SAMPL-1-216)', () => {
    test('끄면 지금과 같다 — 1건, groupId 없음, 액비 칸·안내 없음', async ({ page }) => {
        await open(page);
        await expect(page.locator('#liquidAlso')).not.toBeChecked();
        await expect(page.locator('#liquidPanel')).toBeHidden();
        await fillFarm(page);
        await page.click('#navSubmitBtn');
        await expect(page.locator('#registrationResultModal')).toBeVisible();
        await expect(page.locator('#resultTableBody tr').first()).toContainText('접수번호');
        await expect(page.locator('#editLiquidResultBtn')).toBeHidden();
        const rows = await stored(page);
        expect(rows).toHaveLength(1);
        expect(rows[0].groupId).toBeUndefined();
        expect(rows[0].sampleType).toBe('가축분퇴비');
        await expect(page.locator('#receptionNumber')).toHaveValue('2');
    });

    test('켜면 2건 — 번호 N·N+1, 같은 groupId, 결과 창에 2건, 다음 번호 N+2', async ({ page }) => {
        await open(page);
        await fillFarm(page);
        await page.fill('#purpose', '퇴비 용도');
        await page.check('#liquidAlso');
        await expect(page.locator('#liquidPanel')).toBeVisible();
        await expect(page.locator('#liquidReceptionNumber')).toHaveValue('2');

        await page.click('#navSubmitBtn');
        const modal = page.locator('#registrationResultModal');
        await expect(modal).toBeVisible();
        await expect(modal.locator('.result-pair-head')).toContainText('가축분퇴비');
        await expect(modal.locator('.result-pair-head')).toContainText('가축분뇨발효액');
        await expect(page.locator('#editLiquidResultBtn')).toBeVisible();

        const rows = await stored(page);
        expect(rows).toHaveLength(2);
        const [c, l] = [rows.find(r => r.sampleType === '가축분퇴비'), rows.find(r => r.sampleType === '가축분뇨발효액')];
        expect([c.receptionNumber, l.receptionNumber]).toEqual(['1', '2']);
        expect(c.groupId).toBeTruthy();
        expect(c.groupId).toBe(l.groupId);
        expect(c.id).not.toBe(l.id);
        // 공유 칸
        for (const k of ['name', 'phoneNumber', 'farmName', 'farmAddress', 'farmArea', 'animalType', 'date']) expect(l[k]).toEqual(c[k]);
        expect(l.purpose).toBe('퇴비 용도');
        await expect(page.locator('#receptionNumber')).toHaveValue('3');
        // 켠 상태는 접수 뒤 꺼진다
        await expect(page.locator('#liquidAlso')).not.toBeChecked();
    });

    test('두 건 모두 같은 농가 ID 로 연결된다 (농가 ID 는 2027-01-01 접수부터 붙는다)', async ({ page }) => {
        await open(page, { now: '2027-01-15T09:00:00+09:00' });
        await fillFarm(page);
        await page.evaluate(() => {
            /** @type {any} */ const set = (id, v) => { /** @type {HTMLInputElement} */ (document.getElementById(id)).value = v; };
            set('addressPostcode', '36232'); set('addressRoad', '경상북도 봉화군 봉화읍 테스트로 1'); set('address', '(36232) 경상북도 봉화군 봉화읍 테스트로 1');
        });
        await page.fill('#phoneNumber', '010-2345-6789');
        await page.check('#liquidAlso');
        await page.click('#navSubmitBtn');
        await expect(page.locator('#registrationResultModal')).toBeVisible();
        const rows = await page.evaluate(() => JSON.parse(localStorage.getItem('compostSampleLogs_2027') || '[]'));
        expect(rows).toHaveLength(2);
        expect(rows[0].farmerId).toBeTruthy();
        expect(rows[1].farmerId).toBe(rows[0].farmerId);
        expect(new Set(rows.map(r => r.groupId)).size).toBe(1);
    });

    test('액비 칸은 퇴비를 따라가다가 고친 칸만 따로 간다 — 화면에서 접수 전에 보인다', async ({ page }) => {
        await open(page);
        await fillFarm(page);
        await page.check('#liquidAlso');
        await page.fill('#sampleCount', '3');
        await page.fill('#rawMaterials', '돈분 80%, 톱밥 20%');
        await page.fill('#purpose', '퇴비 용도');
        await page.fill('#note', '퇴비 메모');
        await expect(page.locator('#liquidSampleCount')).toHaveValue('3');
        await expect(page.locator('#liquidRawMaterials')).toHaveValue('돈분 80%, 톱밥 20%');
        await expect(page.locator('#liquidPurpose')).toHaveValue('퇴비 용도');
        await expect(page.locator('[data-liquid-state="purpose"]')).toContainText('퇴비 값을 따라갑니다');

        // 액비 용도만 따로
        await page.fill('#liquidPurpose', '액비 살포용');
        await expect(page.locator('[data-liquid-state="purpose"]')).toContainText('따로 입력');
        // 퇴비를 더 고쳐도 따로 쓴 칸은 그대로, 나머지는 계속 따라간다
        await page.fill('#purpose', '퇴비 용도 수정');
        await page.fill('#sampleCount', '5');
        await expect(page.locator('#liquidPurpose')).toHaveValue('액비 살포용');
        await expect(page.locator('#liquidSampleCount')).toHaveValue('5');

        await page.click('#navSubmitBtn');
        await expect(page.locator('#registrationResultModal')).toBeVisible();
        const rows = await stored(page);
        const c = rows.find(r => r.sampleType === '가축분퇴비');
        const l = rows.find(r => r.sampleType === '가축분뇨발효액');
        expect([c.purpose, l.purpose]).toEqual(['퇴비 용도 수정', '액비 살포용']);
        expect([c.sampleCount, l.sampleCount]).toEqual(['5', '5']);
        expect(l.rawMaterials).toBe('돈분 80%, 톱밥 20%');
        expect(l.note).toBe('퇴비 메모');
    });

    test('체크를 켜고 안내가 길어져도 의뢰내용 카드 폭이 변하지 않는다', async ({ page }) => {
        await open(page);
        const card = page.locator('.form-right-column .form-card').first();
        const before = (await card.boundingBox())?.width;
        await page.check('#liquidAlso');
        await page.fill('#receptionNumber', '5-1'); // 긴 오류 안내
        await expect(page.locator('#liquidNumberNotice')).toContainText('숫자');
        expect((await card.boundingBox())?.width).toBe(before);
        await page.fill('#receptionNumber', '12');
        expect((await card.boundingBox())?.width).toBe(before);
    });

    test('「퇴비와 같게」로 따로 쓴 칸을 되돌린다', async ({ page }) => {
        await open(page);
        await page.check('#liquidAlso');
        await page.fill('#purpose', '가');
        await page.fill('#liquidPurpose', '나');
        await page.locator('[data-liquid-state="purpose"] .liquid-follow-reset').click();
        await expect(page.locator('#liquidPurpose')).toHaveValue('가');
        await page.fill('#purpose', '다');
        await expect(page.locator('#liquidPurpose')).toHaveValue('다');
    });

    test('번호를 직접 고쳐 N 또는 N+1 이 이미 쓰였으면 저장 전에 알리고 저장하지 않는다', async ({ page }) => {
        await open(page, { seed: [seedLog(7), seedLog(12)] });
        await fillFarm(page);
        await page.check('#liquidAlso');
        await page.fill('#receptionNumber', '6'); // 6, 7 → 7 사용 중
        await expect(page.locator('#liquidReceptionNumber')).toHaveValue('7');
        await expect(page.locator('#liquidNumberNotice')).toContainText('7번은 이미 사용 중');
        await page.click('#navSubmitBtn');
        await expect(page.locator('.toast, #toast-container, [class*="toast"]').filter({ hasText: '이미 사용 중' }).first()).toBeVisible();
        expect(await stored(page)).toHaveLength(2); // 그대로
        await expect(page.locator('#registrationResultModal')).toBeHidden();

        // N 자신이 쓰인 경우
        await page.fill('#receptionNumber', '12');
        await expect(page.locator('#liquidNumberNotice')).toContainText('12번은 이미 사용 중');
        await page.click('#navSubmitBtn');
        await expect(page.locator('[class*="toast"]').filter({ hasText: '12번은 이미 사용 중' }).first()).toBeVisible();
        expect(await stored(page)).toHaveLength(2);

        // 비어 있는 연속 번호로 고치면 저장된다
        await page.fill('#receptionNumber', '20');
        await expect(page.locator('#liquidNumberNotice')).toHaveText('');
        await page.click('#navSubmitBtn');
        await expect(page.locator('#registrationResultModal')).toBeVisible();
        const nums = (await stored(page)).map(r => r.receptionNumber).sort();
        expect(nums).toEqual(['12', '20', '21', '7']);
    });

    test('숫자가 아닌 접수번호는 액비를 함께 접수할 수 없다', async ({ page }) => {
        await open(page);
        await fillFarm(page);
        await page.check('#liquidAlso');
        await page.fill('#receptionNumber', '5-1');
        await expect(page.locator('#liquidNumberNotice')).toContainText('숫자');
        await page.click('#navSubmitBtn');
        await expect(page.locator('[class*="toast"]').filter({ hasText: '숫자(예: 12)여야' }).first()).toBeVisible();
        expect(await stored(page)).toHaveLength(0);
    });

    const poultry = (page) => page.locator('.animal-type-options label.checkbox-card').filter({ hasText: '닭·오리' });
    const NOTICE = '액비처방용 축종';

    test('닭·오리 등도 함께 접수된다 — 흙토람 액비처방용 축종이 아니라는 안내만 뜨고 막지 않는다', async ({ page }) => {
        await open(page);
        await fillFarm(page, { animal: '소' });
        await page.check('#liquidAlso');
        await expect(page.locator('#liquidAnimalNotice')).toHaveText('');
        await poultry(page).click();
        await expect(page.locator('#liquidAlso')).toBeEnabled();
        await expect(page.locator('#liquidAlso')).toBeChecked();
        await expect(page.locator('#liquidAnimalNotice')).toContainText(NOTICE);
        await expect(page.locator('#liquidAnimalNotice')).toContainText('접수는 그대로 되며');
        await page.click('#navSubmitBtn');
        await expect(page.locator('#registrationResultModal')).toBeVisible();
        const rows = await stored(page);
        expect(rows.map(r => r.sampleType).sort()).toEqual(['가축분뇨발효액', '가축분퇴비']);
        expect(rows.every(r => r.animalType === '닭·오리 등')).toBe(true);
    });

    test('단건 액비 접수도 닭·오리 등을 막지 않는다 — 안내만', async ({ page }) => {
        await open(page);
        await fillFarm(page, { animal: '닭·오리' });
        await page.locator('label.checkbox-card').filter({ hasText: '가축분뇨발효액' }).first().click();
        await expect(page.locator('#liquidAnimalNotice')).toContainText(NOTICE);
        await page.click('#navSubmitBtn');
        await expect(page.locator('#registrationResultModal')).toBeVisible();
        const rows = await stored(page);
        expect(rows).toHaveLength(1);
        expect(rows[0].sampleType).toBe('가축분뇨발효액');
    });

    test('「기타」에 오리를 직접 적어도 같은 안내가 뜨고, 염소는 뜨지 않는다', async ({ page }) => {
        await open(page);
        await fillFarm(page, { animal: '기타' });
        await page.check('#liquidAlso');
        await page.fill('#animalTypeOther', '오리');
        await expect(page.locator('#liquidAlso')).toBeEnabled();
        await expect(page.locator('#liquidAnimalNotice')).toContainText(NOTICE);
        await page.fill('#animalTypeOther', '염소');
        await expect(page.locator('#liquidAnimalNotice')).toHaveText('');
    });

    test('시료종류가 가축분뇨발효액이면 체크를 쓸 수 없다', async ({ page }) => {
        await open(page);
        await page.locator('label.checkbox-card').filter({ hasText: '가축분뇨발효액' }).first().click();
        await expect(page.locator('#liquidAlso')).toBeDisabled();
    });

    test('한 건만 저장되는 일은 없다 — 저장소 용량 초과로 쓰기가 실패하면 두 건 다 저장되지 않고 알린다', async ({ page }) => {
        await open(page);
        await fillFarm(page);
        await page.check('#liquidAlso');
        await page.evaluate(() => {
            const orig = Storage.prototype.setItem;
            Storage.prototype.setItem = function (k, v) {
                if (String(k).startsWith('compostSampleLogs')) throw new DOMException('quota', 'QuotaExceededError');
                return orig.call(this, k, v);
            };
        });
        await page.click('#navSubmitBtn');
        await expect(page.locator('[class*="toast"]').filter({ hasText: '저장 공간이 부족' }).first()).toBeVisible();
        expect(await stored(page)).toHaveLength(0);
        expect(await page.evaluate(() => window.compostManager.sampleLogs.length)).toBe(0);
        await expect(page.locator('#registrationResultModal')).toBeHidden();
        // 실패하면 성공 안내 없이 입력이 그대로 남는다 — 다시 시도할 수 있게
        await expect(page.locator('[class*="toast"]').filter({ hasText: '2건이 등록되었습니다' })).toHaveCount(0);
        await expect(page.locator('#farmName')).toHaveValue('합성축산');
        await expect(page.locator('#liquidAlso')).toBeChecked();
        await expect(page.locator('#receptionNumber')).toHaveValue('1');
    });

    test('다른 창이 겹치지 않는 번호를 저장해 두었으면 함께 접수해도 그 접수가 사라지지 않는다', async ({ page }) => {
        await open(page);
        await fillFarm(page);
        await page.check('#liquidAlso');
        // 다른 창이 8번을 저장했다 — 이 창은 아직 모른다
        await page.evaluate(({ k, rec }) => localStorage.setItem(k, JSON.stringify([rec])), { k: STORAGE_KEY, rec: seedLog(8) });
        await page.click('#navSubmitBtn');
        await expect(page.locator('#registrationResultModal')).toBeVisible();
        const nums = (await stored(page)).map(r => r.receptionNumber).sort();
        expect(nums).toEqual(['1', '2', '8']);
        expect((await page.evaluate(() => window.compostManager.sampleLogs.map(l => l.receptionNumber))).sort()).toEqual(['1', '2', '8']);
        await expect(page.locator('[class*="toast"]').filter({ hasText: '다른 창에서 저장된 접수 1건' }).first()).toBeVisible();
    });

    test('후보 선택을 기다리는 동안 다른 창이 겹치지 않는 번호를 저장해도 사라지지 않는다', async ({ page }) => {
        await open(page);
        await fillFarm(page);
        await page.check('#liquidAlso');
        await page.evaluate(({ k, rec }) => {
            const m = window.compostManager;
            const orig = m.linkFarmerRecordsInteractive.bind(m);
            m.linkFarmerRecordsInteractive = async (...args) => {
                const prepared = await orig(...args);
                localStorage.setItem(k, JSON.stringify([rec]));
                return prepared;
            };
        }, { k: STORAGE_KEY, rec: seedLog(8) });
        await page.click('#navSubmitBtn');
        await expect(page.locator('#registrationResultModal')).toBeVisible();
        expect((await stored(page)).map(r => r.receptionNumber).sort()).toEqual(['1', '2', '8']);
    });

    test('이 창에서 지운 접수는 저장소 쓰기가 실패했어도 다음 함께 접수에서 되살아나지 않는다', async ({ page }) => {
        await open(page, { seed: [seedLog(8)] });
        // 지우기만 용량 초과로 실패 — 메모리에서는 사라지고 저장소에는 남는다
        await page.evaluate(() => {
            const orig = Storage.prototype.setItem;
            Storage.prototype.setItem = function (k, v) {
                if (String(k).startsWith('compostSampleLogs')) throw new DOMException('quota', 'QuotaExceededError');
                return orig.call(this, k, v);
            };
            /** @type {any} */ (window).__restoreSetItem = () => { Storage.prototype.setItem = orig; };
        });
        await page.evaluate(() => window.compostManager.deleteSample('seed-8'));
        expect((await stored(page)).map(r => r.receptionNumber)).toEqual(['8']);
        expect(await page.evaluate(() => window.compostManager.sampleLogs.length)).toBe(0);
        await page.evaluate(() => /** @type {any} */ (window).__restoreSetItem());

        await fillFarm(page);
        await page.check('#liquidAlso');
        await page.fill('#receptionNumber', '1'); // 칸은 지우기 전 값(9)이 남아 있다
        await page.click('#navSubmitBtn');
        await expect(page.locator('#registrationResultModal')).toBeVisible();
        expect((await stored(page)).map(r => r.receptionNumber).sort()).toEqual(['1', '2']);
        await expect(page.locator('[class*="toast"]').filter({ hasText: '다른 창에서 저장된 접수' })).toHaveCount(0);
    });

    /** 지우기만 용량 초과로 실패하게 한 뒤 지우고, 쓰기를 되돌린다 — 메모리에선 사라지고 저장소엔 남는다 */
    async function deleteWithFailedWrite(page, id) {
        await page.evaluate(() => {
            const orig = Storage.prototype.setItem;
            Storage.prototype.setItem = function (k, v) {
                if (String(k).startsWith('compostSampleLogs')) throw new DOMException('quota', 'QuotaExceededError');
                return orig.call(this, k, v);
            };
            /** @type {any} */ (window).__restoreSetItem = () => { Storage.prototype.setItem = orig; };
        });
        await page.evaluate((x) => window.compostManager.deleteSample(x), id);
        await page.evaluate(() => /** @type {any} */ (window).__restoreSetItem());
    }

    async function submitPairAt1(page) {
        await fillFarm(page);
        await page.check('#liquidAlso');
        await page.fill('#receptionNumber', '1');
        await page.click('#navSubmitBtn');
        await expect(page.locator('#registrationResultModal')).toBeVisible();
    }

    test('자동 저장 파일에서 복구한 접수도 지운 뒤(쓰기 실패) 함께 접수에서 되살아나지 않는다', async ({ page }) => {
        await open(page);
        await page.evaluate((rec) => {
            const w = /** @type {any} */ (window);
            w.isElectron = true;
            w.compostManager.FileAPI = { ...(w.compostManager.FileAPI || {}), autoSavePath: 'synthetic-autosave.json' };
            w.loadFromAutoSaveFile = async () => [rec];
        }, seedLog(8));
        await page.evaluate(() => window.compostManager.loadAutoSaveOnInit());
        expect((await stored(page)).map(r => r.receptionNumber)).toEqual(['8']);
        await deleteWithFailedWrite(page, 'seed-8');
        expect((await stored(page)).map(r => r.receptionNumber)).toEqual(['8']);
        expect(await page.evaluate(() => window.compostManager.sampleLogs.length)).toBe(0);
        await submitPairAt1(page);
        expect((await stored(page)).map(r => r.receptionNumber).sort()).toEqual(['1', '2']);
    });

    test('클라우드 병합으로 들어온 접수도 지운 뒤(쓰기 실패) 함께 접수에서 되살아나지 않는다', async ({ page }) => {
        await open(page);
        await page.evaluate((rec) => {
            const w = /** @type {any} */ (window);
            const m = w.compostManager;
            w.firebaseConfig = { ...(w.firebaseConfig || {}), isEnabled: () => true };
            m.loadFromFirebase = async () => ({ data: [rec], fromCache: false });
        }, seedLog(8));
        await page.evaluate(() => window.compostManager.syncWithCloud(window.compostManager.selectedYear, []));
        expect((await stored(page)).map(r => r.receptionNumber)).toEqual(['8']);
        await page.evaluate(() => { /** @type {any} */ (window).firebaseConfig.isEnabled = () => false; });
        await deleteWithFailedWrite(page, 'seed-8');
        expect((await stored(page)).map(r => r.receptionNumber)).toEqual(['8']);
        await submitPairAt1(page);
        expect((await stored(page)).map(r => r.receptionNumber).sort()).toEqual(['1', '2']);
    });

    test('병합으로 접수번호가 겹치게 되면 레코드는 그대로 두고 번호를 알린다', async ({ page }) => {
        await open(page, { seed: [seedLog(8)] });
        await fillFarm(page);
        await page.check('#liquidAlso');
        // 다른 창이 같은 8번을 다른 ID 로 저장했다
        await page.evaluate(({ k, recs }) => localStorage.setItem(k, JSON.stringify(recs)),
            { k: STORAGE_KEY, recs: [seedLog(8), { ...seedLog(8), id: 'other-8', name: '다른창' }] });
        await page.click('#navSubmitBtn');
        await expect(page.locator('#registrationResultModal')).toBeVisible();
        const rows = await stored(page);
        expect(rows.map(r => r.id)).toEqual(expect.arrayContaining(['seed-8', 'other-8']));
        expect(rows.filter(r => r.receptionNumber === '8')).toHaveLength(2);
        expect(rows).toHaveLength(4);
        await expect(page.locator('[class*="toast"]').filter({ hasText: '접수번호가 겹칩니다: 8번' }).first()).toBeVisible();
    });

    test('다른 창이 먼저 저장한 번호(localStorage)와 겹치면 이 창의 메모리에 없어도 막는다', async ({ page }) => {
        await open(page);
        await fillFarm(page);
        await page.check('#liquidAlso');
        // 다른 창이 1번을 저장했다 — 이 창은 아직 모른다
        await page.evaluate(({ k, rec }) => localStorage.setItem(k, JSON.stringify([rec])), { k: STORAGE_KEY, rec: seedLog(1) });
        await page.click('#navSubmitBtn');
        await expect(page.locator('[class*="toast"]').filter({ hasText: '1번은 이미 사용 중' }).first()).toBeVisible();
        expect(await page.evaluate(() => window.compostManager.sampleLogs.length)).toBe(0);
        expect(await stored(page)).toHaveLength(1); // 다른 창의 것만 그대로
    });

    test('후보 선택을 기다리는 동안 다른 창이 N+1 을 저장해도 쓰기 직전에 막는다', async ({ page }) => {
        await open(page);
        await fillFarm(page);
        await page.check('#liquidAlso');
        await page.evaluate(({ k, rec }) => {
            const m = window.compostManager;
            const orig = m.linkFarmerRecordsInteractive.bind(m);
            m.linkFarmerRecordsInteractive = async (...args) => {
                const prepared = await orig(...args);
                localStorage.setItem(k, JSON.stringify([rec])); // 대기 중 다른 창이 2번(N+1)을 저장
                return prepared;
            };
        }, { k: STORAGE_KEY, rec: seedLog(2) });
        await page.click('#navSubmitBtn');
        await expect(page.locator('[class*="toast"]').filter({ hasText: '2번은 이미 사용 중' }).first()).toBeVisible();
        expect(await page.evaluate(() => window.compostManager.sampleLogs.length)).toBe(0);
    });

    test('클라우드 배치 경계(450건)에서 퇴비와 액비가 갈라지지 않는다 — 기존 449건', async ({ page }) => {
        const seed = Array.from({ length: 449 }, (_, i) => seedLog(i + 1));
        await open(page, { seed });
        await fillFarm(page);
        await page.check('#liquidAlso');
        await expect(page.locator('#liquidReceptionNumber')).toHaveValue('451');
        // 클라우드를 흉내 낸다 — 실제 Firestore 로는 나가지 않는다
        await page.evaluate(() => {
            const w = /** @type {any} */ (window);
            w.__batches = [];
            w.firebaseConfig = {
                isEnabled: () => true,
                getDb: () => ({
                    collection: () => ({ doc: (id) => ({ id }) }),
                    batch: () => {
                        const ids = [];
                        return { set: (ref) => { ids.push(ref.id); }, commit: async () => { w.__batches.push(ids); } };
                    }
                })
            };
        });
        await page.click('#navSubmitBtn');
        await expect(page.locator('#registrationResultModal')).toBeVisible();
        await page.waitForFunction(() => /** @type {any} */ (window).__batches.flat().length === 451);
        const result = await page.evaluate(() => {
            const w = /** @type {any} */ (window);
            const logs = w.compostManager.sampleLogs;
            const pair = logs.filter(l => l.groupId).map(l => l.id);
            return { pair, batches: w.__batches.map(b => b.length), together: w.__batches.some(b => pair.every(id => b.includes(id))) };
        });
        expect(result.pair).toHaveLength(2);
        expect(result.together).toBe(true);
        expect(Math.max(...result.batches)).toBeLessThanOrEqual(450);
    });

    test('후보 선택을 기다리는 동안 N+1 을 다른 접수가 가져가면 쓰기 직전에 막는다', async ({ page }) => {
        await open(page);
        await fillFarm(page);
        await page.check('#liquidAlso');
        await page.evaluate(() => {
            const m = window.compostManager;
            const orig = m.linkFarmerRecordsInteractive.bind(m);
            m.linkFarmerRecordsInteractive = async (...args) => {
                const prepared = await orig(...args);
                // 대기 중 다른 접수가 N+1(=2)을 가져갔다
                m.sampleLogs.push({ id: 'racer', receptionNumber: '2', name: '끼어듦', sampleType: '가축분퇴비', animalType: '소' });
                return prepared;
            };
        });
        await page.click('#navSubmitBtn');
        await expect(page.locator('[class*="toast"]').filter({ hasText: '2번은 이미 사용 중' }).first()).toBeVisible();
        expect(await page.evaluate(() => window.compostManager.sampleLogs.map(l => l.id))).toEqual(['racer']);
        expect(await stored(page)).toHaveLength(0);
    });

    test('생산일도 퇴비를 따라가고, 쓰다 만 날짜는 「퇴비와 같게」로 되돌아간다', async ({ page }) => {
        await open(page);
        await page.check('#liquidAlso');
        await page.fill('#productionDate', '2026-05-01');
        await expect(page.locator('#liquidProductionDate')).toHaveValue('2026-05-01');
        await page.fill('#productionDate', '');
        await page.fill('#liquidProductionDate', '2026');
        await page.locator('[data-liquid-state="productionDate"] .liquid-follow-reset').click();
        await expect(page.locator('#liquidProductionDate')).toHaveValue('');
        await expect(page.locator('#liquidProductionDate')).not.toHaveClass(/date-field-invalid/);
    });

    test('시료종류를 잘못 눌렀다 되돌리면 켜 두었던 체크가 돌아온다', async ({ page }) => {
        await open(page);
        await fillFarm(page, { animal: '돼지' });
        await page.check('#liquidAlso');
        const type = (t) => page.locator('label.checkbox-card').filter({ hasText: t }).first();
        await type('가축분뇨발효액').click();
        await expect(page.locator('#liquidAlso')).not.toBeChecked();
        await expect(page.locator('#liquidAlsoHint')).toHaveClass(/is-error/);
        await type('가축분퇴비').click();
        await expect(page.locator('#liquidAlso')).toBeChecked();
        await expect(page.locator('#liquidPanel')).toBeVisible();
    });

    test('액비를 받지 않는 퇴비 접수에는 닭·오리여도 액비 안내가 뜨지 않는다', async ({ page }) => {
        await open(page);
        await poultry(page).click();
        await expect(page.locator('#liquidAnimalNotice')).toHaveText('');
        await expect(page.locator('#liquidAlsoHint')).toHaveText('');
    });

    test('켜 둔 채 수정에 들어갔다 취소하면 체크·액비 칸이 처음 상태로 돌아간다', async ({ page }) => {
        await open(page, { seed: [seedLog(3)] });
        await page.check('#liquidAlso');
        await page.fill('#liquidPurpose', '남으면 안 되는 값');
        await page.evaluate(() => window.compostManager.editSample('seed-3'));
        await expect(page.locator('#liquidAlsoBox')).toBeHidden();
        await expect(page.locator('#liquidPanel')).toBeHidden();
        await page.evaluate(() => window.compostManager.cancelEditMode());
        await expect(page.locator('#liquidAlsoBox')).toBeVisible();
        await expect(page.locator('#liquidAlso')).not.toBeChecked();
        await expect(page.locator('#liquidPanel')).toBeHidden();
        await page.check('#liquidAlso');
        await expect(page.locator('#liquidPurpose')).toHaveValue('');
    });

    test('수정·삭제는 건별이다 — 수정 화면엔 체크가 없고, 한 건을 지워도 다른 건은 남는다', async ({ page }) => {
        await open(page);
        await fillFarm(page);
        await page.check('#liquidAlso');
        await page.click('#navSubmitBtn');
        await expect(page.locator('#registrationResultModal')).toBeVisible();
        await page.click('#editLiquidResultBtn');

        await expect(page.locator('#liquidAlsoBox')).toBeHidden();
        await expect(page.locator('#sampleType, input[name="sampleType"]:checked')).toHaveValue('가축분뇨발효액');
        await expect(page.locator('#receptionNumber')).toHaveValue('2');
        await page.fill('#purpose', '액비만 수정');
        await page.click('#navSubmitBtn');
        await page.waitForTimeout(300);
        let rows = await stored(page);
        expect(rows).toHaveLength(2);
        expect(rows.find(r => r.sampleType === '가축분뇨발효액').purpose).toBe('액비만 수정');
        expect(rows.find(r => r.sampleType === '가축분퇴비').purpose || '').toBe('');

        // 수정이 끝나면 신규 접수 화면의 체크가 다시 나온다
        await page.click('[data-view="form"]');
        await expect(page.locator('#liquidAlsoBox')).toBeVisible();

        const liquidId = rows.find(r => r.sampleType === '가축분뇨발효액').id;
        await page.evaluate((id) => window.compostManager.deleteSample(id), liquidId);
        rows = await stored(page);
        expect(rows).toHaveLength(1);
        expect(rows[0].sampleType).toBe('가축분퇴비');
    });

    test('groupId 가 있어도 목록에는 두 건이 각각 한 행으로 나온다', async ({ page }) => {
        await open(page);
        await fillFarm(page);
        await page.check('#liquidAlso');
        await page.click('#navSubmitBtn');
        await page.click('#closeResultBtn');
        await page.click('[data-view="list"]');
        await page.selectOption('#completedFilter', '');
        await expect(page.locator('#recordCount')).toContainText('2건');
        await expect(page.locator('#logTableBody tr:not(.farm-separator)')).toHaveCount(2);
    });

    test('다크 모드 — 체크·액비 패널·결과 창의 글자가 읽힌다', async ({ page }) => {
        await open(page, { theme: 'dark' });
        await fillFarm(page);
        await page.check('#liquidAlso');
        await page.locator('.animal-type-options label.checkbox-card').filter({ hasText: '닭·오리' }).click(); // 축종 안내까지 그린다
        await expect(page.locator('#liquidAnimalNotice')).not.toHaveText('');
        await page.fill('#liquidPurpose', '액비 용도');
        await page.fill('#receptionNumber', 'x'); // 오류 안내까지 그린다
        expect(await auditDark(page, { scopeSelector: '#liquidAlsoBox', includeLightSurface: true }).then(f => f.map(formatFinding))).toEqual([]);
        expect(await auditDark(page, { scopeSelector: '#liquidPanel', includeLightSurface: true }).then(f => f.map(formatFinding))).toEqual([]);
        await page.fill('#receptionNumber', '4');
        await page.click('#navSubmitBtn');
        await expect(page.locator('#registrationResultModal')).toBeVisible();
        expect(await auditDark(page, { scopeSelector: '#registrationResultModal .modal-content', includeLightSurface: true }).then(f => f.map(formatFinding))).toEqual([]);
    });
});
