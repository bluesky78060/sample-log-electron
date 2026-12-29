// @ts-check
// SAMPL-1-155: 접수번호 정합성 점검 (설정 화면)
//
// SAMPL-1-153이 앞으로의 가져오기를, SAMPL-2-30이 입구를 막았지만
// **그 전에 저장된 레코드는 아무도 손대지 않았다.** 이 화면은 그것을 찾아낸다.
//
// ⚠️ 이 스펙이 단정하는 방식: 순수 함수는 단위 테스트가 덮으므로, 여기서는
//    **화면이 실제로 무엇을 말하는지**를 본다. 특히 "문제 0건"을 분명히
//    말하는지 — 조용한 성공은 점검이 돌지 않은 것과 구별되지 않는다.
//
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
const { test, expect } = require('./helpers/fixtures');

async function openSettings(page) {
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    const res = await page.goto('/settings/');
    expect(res && res.status(), 'docs/settings/ 없음 — `npm run build` 먼저').toBeLessThan(400);
    // 버튼 배선이 끝날 때까지 기다린다. 요소 존재만 보면 배선 전에 눌러
    // "아무 일도 안 일어난다"를 제품 결함으로 오독한다 (SAMPL-2-36에서 배운 것).
    await page.waitForFunction(() => !!window.ReceptionAudit, { timeout: 15000 });
    await expect(page.locator('#receptionAuditBtn')).toBeVisible();
}

/** 연도별 토양 데이터를 심고 새로고침한다 */
async function seed(page, byYear) {
    await page.evaluate((data) => {
        localStorage.clear();
        for (const [year, logs] of Object.entries(data)) {
            localStorage.setItem(`soilSampleLogs_${year}`, JSON.stringify(logs));
        }
    }, byYear);
    await page.reload();
    await page.waitForFunction(() => !!window.ReceptionAudit, { timeout: 15000 });
}

const log = (id, rn, sub, cls) => ({
    id, receptionNumber: rn, name: `민원인${id}`, subCategory: sub,
    landClass1: cls || '농가의뢰', parcels: [],
});

test.describe('접수번호 정합성 점검 (SAMPL-1-155)', () => {
    test('데이터가 정상이면 "문제 0건"이라고 분명히 말한다', async ({ page }) => {
        await openSettings(page);
        await seed(page, {
            2026: [log('a', '1', '논'), log('b', 'F1', '성토'), log('c', '2-1', '밭')],
        });

        await page.locator('#receptionAuditBtn').click();
        const box = page.locator('#receptionAuditResult');
        await expect(box).toContainText('문제 0건');
        await expect(box).toContainText('3건 검사');
        // 문제가 없으면 CSV 버튼은 나오지 않는다
        await expect(page.locator('#receptionAuditCsvBtn')).toBeHidden();
    });

    test('손상 데이터를 유형별로 집계해 보여준다', async ({ page }) => {
        await openSettings(page);
        await seed(page, {
            2025: [log('ok', '1', '논')],
            2026: [
                log('a', '1', '성토'),      // 성토인데 F 없음
                log('b', 'F9', '논'),       // F인데 성토 아님
                log('c', 'f3', '성토'),     // 소문자 f
                log('d', '12abc', '논'),    // 형식 아님
            ],
        });

        await page.locator('#receptionAuditBtn').click();
        const box = page.locator('#receptionAuditResult');
        await expect(box).toContainText('4건 확인됨');
        await expect(box).toContainText('2026년');
        await expect(box).toContainText('성토인데 F 없음 1건');
        await expect(box).toContainText('F인데 성토 아님 1건');
        await expect(box).toContainText('소문자 f 1건');
        await expect(box).toContainText('형식 아님 1건');
        // 문제 없는 연도는 나열하지 않는다
        await expect(box).not.toContainText('2025년');
        // ⚠️ 고치지 않는다는 것을 화면이 말해야 한다 — 사용자가 "정리됐다"고 오해하면 안 된다
        await expect(box).toContainText('고치지 않습니다');
        await expect(page.locator('#receptionAuditCsvBtn')).toBeVisible();
    });

    test('같은 경지구분 안의 중복 번호를 잡는다', async ({ page }) => {
        await openSettings(page);
        await seed(page, {
            2026: [log('a', '5', '논', '농가의뢰'), log('b', '5', '밭', '농가의뢰')],
        });
        await page.locator('#receptionAuditBtn').click();
        await expect(page.locator('#receptionAuditResult')).toContainText('중복 번호 1종(2건)');
    });

    test('경지구분이 다른 같은 번호는 중복이 아니다 (과잉탐지 방지)', async ({ page }) => {
        await openSettings(page);
        await seed(page, {
            2026: [log('a', '5', '논', '농가의뢰'), log('b', '5', '논', '공익직불제')],
        });
        await page.locator('#receptionAuditBtn').click();
        await expect(page.locator('#receptionAuditResult')).toContainText('문제 0건');
    });

    // 🚨 담당자가 실제로 막힌 지점 (SAMPL-1-163). 예전에는 아래 세 경우가 전부
    //    '저장된 토양 데이터가 없습니다.' 한 문장이라 다음에 뭘 할지 알 수 없었다.
    test('저장소가 완전히 비면 환경을 의심하라고 말한다', async ({ page }) => {
        await openSettings(page);
        await seed(page, {});
        await page.locator('#receptionAuditBtn').click();
        const box = page.locator('#receptionAuditResult');
        await expect(box).toContainText('시료 데이터가 전혀 없습니다');
        await expect(box).toContainText('다른 곳에서 점검했을 가능성');
        // 어디서 돌렸는지 + Firestore 범위 밖임을 화면이 말해야 한다
        await expect(box).toContainText('웹 브라우저');
        await expect(box).toContainText('Firestore');
    });

    test('다른 시료는 있고 토양만 없으면 그렇게 말한다 — 환경은 맞다', async ({ page }) => {
        await openSettings(page);
        await page.evaluate(() => {
            localStorage.clear();
            localStorage.setItem('waterSampleLogs_2026', JSON.stringify([{ id: 'w', receptionNumber: '1' }]));
            localStorage.setItem('compostSampleLogs_2026', JSON.stringify([{ id: 'c', receptionNumber: '1' }]));
        });
        await page.reload();
        await page.waitForFunction(() => !!window.ReceptionAudit, { timeout: 15000 });

        await page.locator('#receptionAuditBtn').click();
        const box = page.locator('#receptionAuditResult');
        await expect(box).toContainText('다른 시료 데이터는 2종');
        await expect(box).toContainText('저장소 자체는 맞습니다');
        // 완전히 빈 경우와 **다른 문장**이어야 한다
        await expect(box).not.toContainText('전혀 없습니다');
    });

    test('토양 저장소는 있는데 0건이면 정상일 수 있다고 말한다', async ({ page }) => {
        await openSettings(page);
        await seed(page, { 2026: [] });
        await page.locator('#receptionAuditBtn').click();
        const box = page.locator('#receptionAuditResult');
        await expect(box).toContainText('레코드가 0건입니다');
        await expect(box).toContainText('정상입니다');
        await expect(box).not.toContainText('전혀 없습니다');
    });

    test('점검 배선이 다른 설정 기능을 죽이지 않는다', async ({ page }) => {
        // SAMPL-1-156이 값비싸게 배운 것: 배선 하나가 던지면 뒤에 남은 배선이 통째로 죽는다.
        await openSettings(page);
        // 이 파일 뒤쪽에서 배선되는 버튼들이 살아 있는지 본다
        await expect(page.locator('#clearCacheBtn')).toBeVisible();
        await expect(page.locator('#exportAllBtn')).toBeVisible();
    });
});

test.describe('점검이 조용히 거짓말하지 않는다 (SAMPL-1-155 · 독립 리뷰 반영)', () => {
    test('연도 없는 레거시 키도 검사한다', async ({ page }) => {
        // cache-manager.js:24가 레거시 키(soilSampleLogs)의 존재를 명시한다.
        // 연도 키만 훑으면 그 데이터를 통째로 건너뛰고 "문제 0건"이라 말하게 된다.
        await openSettings(page);
        await page.evaluate(() => {
            localStorage.clear();
            localStorage.setItem('soilSampleLogs', JSON.stringify([
                { id: 'legacy', receptionNumber: '1', name: '옛민원', subCategory: '성토', landClass1: '농가의뢰', parcels: [] },
            ]));
        });
        await page.reload();
        await page.waitForFunction(() => !!window.ReceptionAudit, { timeout: 15000 });

        await page.locator('#receptionAuditBtn').click();
        const box = page.locator('#receptionAuditResult');
        await expect(box).toContainText('1건 확인됨');
        await expect(box).toContainText('연도없음(레거시)');
        await expect(box).toContainText('성토인데 F 없음 1건');
    });

    test('읽지 못한 저장소가 있으면 결과보다 먼저 알린다', async ({ page }) => {
        // 손상된 JSON을 조용히 빈 배열로 넘기면 "문제 0건"이 거짓이 된다.
        await openSettings(page);
        await page.evaluate(() => {
            localStorage.clear();
            localStorage.setItem('soilSampleLogs_2026', '{이건 JSON이 아니다');
            localStorage.setItem('soilSampleLogs_2025', JSON.stringify([
                { id: 'ok', receptionNumber: '1', name: 'A', subCategory: '논', landClass1: '농가의뢰', parcels: [] },
            ]));
        });
        await page.reload();
        await page.waitForFunction(() => !!window.ReceptionAudit, { timeout: 15000 });

        await page.locator('#receptionAuditBtn').click();
        const box = page.locator('#receptionAuditResult');
        // ⚠️ "문제 0건"이 "검사하지 못했다"를 덮으면 안 된다
        await expect(box).toContainText('읽지 못한 저장소가 있습니다');
        await expect(box).toContainText('2026');
    });
});

test.describe('진단이 스스로 모순되지 않는다 (SAMPL-1-163 · 독립 리뷰 반영)', () => {
    // 🚨 리뷰 MINOR 2. 손상된 토양 키가 있으면 위에는 "읽지 못한 저장소"라고 하면서
    //    본문은 "이 환경에 시료 데이터가 전혀 없습니다"라고 말했다 — 화면이 서로 다른 말을 한다.
    test('읽지 못한 토양 키를 "키 없음"으로 재분류하지 않는다', async ({ page }) => {
        await openSettings(page);
        await page.evaluate(() => {
            localStorage.clear();
            localStorage.setItem('soilSampleLogs_2026', '{이건 JSON이 아니다');
        });
        await page.reload();
        await page.waitForFunction(() => !!window.ReceptionAudit, { timeout: 15000 });

        await page.locator('#receptionAuditBtn').click();
        const box = page.locator('#receptionAuditResult');
        await expect(box).toContainText('읽지 못한 저장소가 있습니다');
        // 키는 **찾았으므로** '전혀 없습니다'가 나오면 안 된다
        await expect(box).not.toContainText('전혀 없습니다');
        await expect(box).toContainText('레코드가 0건입니다');
    });

    // 🚨 리뷰 MINOR 1. 저장소 규칙 밖의 키를 세면 오탐이고,
    //    한 타입의 두 연도를 "2종"이라 하면 담당자가 시료 종류로 오해한다.
    test('저장소 규칙 밖의 키는 세지 않고, 한 타입의 여러 연도는 1종으로 센다', async ({ page }) => {
        await openSettings(page);
        await page.evaluate(() => {
            localStorage.clear();
            // 같은 타입의 두 연도 → 1종
            localStorage.setItem('waterSampleLogs_2025', JSON.stringify([{ id: 'a' }]));
            localStorage.setItem('waterSampleLogs_2026', JSON.stringify([{ id: 'b' }]));
            // 규칙 밖의 키 → 세지 않는다
            localStorage.setItem('waterSampleLogs_backup', 'x');
            localStorage.setItem('compostSampleLogsExtra', 'x');
        });
        await page.reload();
        await page.waitForFunction(() => !!window.ReceptionAudit, { timeout: 15000 });

        await page.locator('#receptionAuditBtn').click();
        await expect(page.locator('#receptionAuditResult')).toContainText('다른 시료 데이터는 1종');
    });
});

test.describe('주간 캐시 정리를 원인으로 지목한다 (SAMPL-1-164)', () => {
    // 🚨 담당자가 금요일에 실제로 마주친 화면을 그대로 재현한다.
    //    이 앱은 매주 금요일 시료 캐시를 지우고, 지워진 데이터는 시료 목록 화면을
    //    열 때 Firebase에서 다시 불러온다. 설정 화면에는 그 기능이 없다.
    test('캐시 정리 흔적이 있으면 환경이 아니라 캐시를 원인으로 말한다', async ({ page }) => {
        await openSettings(page);
        await page.evaluate(() => {
            localStorage.clear();
            // CacheManager가 정리 후 남기는 흔적 (KEYS_TO_PRESERVE라 지워지지 않는다).
            // ⚠️ **최근**이고 **실제로 지운 건수가 있어야** 근거가 된다 —
            //    영구 보존 키라 오래된 흔적을 지금의 원인으로 단정하면 안 되고,
            //    0건을 지운 실행도 시각을 남기기 때문이다 (독립 리뷰 MAJOR).
            localStorage.setItem('lastCacheClear', String(Date.now() - 24 * 60 * 60 * 1000));
            localStorage.setItem('lastCacheClearCount', '4');
        });
        await page.reload();
        await page.waitForFunction(() => !!window.ReceptionAudit, { timeout: 15000 });

        await page.locator('#receptionAuditBtn').click();
        const box = page.locator('#receptionAuditResult');
        await expect(box).toContainText('캐시가 정리돼');
        await expect(box).toContainText(/캐시가 정리돼 로컬에 시료 데이터가 없습니다 \(\d{4}-\d{2}-\d{2}\)/);
        // ⚠️ 데이터가 사라졌다는 오해를 적극적으로 막아야 한다
        await expect(box).toContainText('사라진 것이 아닙니다');
        await expect(box).toContainText('토양 목록 화면을 한 번 열어');
        // 틀린 방향(환경 탓)을 가리키면 안 된다
        await expect(box).not.toContainText('전혀 없습니다');
    });

    test('캐시 흔적이 없으면 기존 환경 안내가 나온다 (과잉적용 방지)', async ({ page }) => {
        await openSettings(page);
        await seed(page, {});
        await page.locator('#receptionAuditBtn').click();
        const box = page.locator('#receptionAuditResult');
        await expect(box).toContainText('전혀 없습니다');
        await expect(box).not.toContainText('캐시가 정리돼');
    });

    test('안내문이 점검 전에 캐시 제약을 알린다', async ({ page }) => {
        await openSettings(page);
        // 실행해 보기 전에 읽을 수 있어야 한다 — 사후 설명만으로는 늦다
        await expect(page.locator('#receptionAuditBtn').locator('xpath=../..'))
            .toContainText('매주 금요일 캐시가 정리되므로');
    });
});

test.describe('캐시 흔적의 근거를 검증한다 (SAMPL-1-164 · 독립 리뷰 MAJOR)', () => {
    test('오래된 정리 흔적은 원인으로 삼지 않는다', async ({ page }) => {
        await openSettings(page);
        await page.evaluate(() => {
            localStorage.clear();
            // 90일 전 흔적 — 그 사이에 목록을 열었다면 데이터가 돌아왔을 것이다
            localStorage.setItem('lastCacheClear', String(Date.now() - 90 * 24 * 60 * 60 * 1000));
            localStorage.setItem('lastCacheClearCount', '5');
        });
        await page.reload();
        await page.waitForFunction(() => !!window.ReceptionAudit, { timeout: 15000 });

        await page.locator('#receptionAuditBtn').click();
        const box = page.locator('#receptionAuditResult');
        await expect(box).not.toContainText('캐시가 정리돼');
        await expect(box).toContainText('전혀 없습니다');
    });

    test('0건을 지운 정리는 원인으로 삼지 않는다', async ({ page }) => {
        await openSettings(page);
        await page.evaluate(() => {
            localStorage.clear();
            localStorage.setItem('lastCacheClear', String(Date.now() - 60 * 60 * 1000));
            localStorage.setItem('lastCacheClearCount', '0');
        });
        await page.reload();
        await page.waitForFunction(() => !!window.ReceptionAudit, { timeout: 15000 });

        await page.locator('#receptionAuditBtn').click();
        await expect(page.locator('#receptionAuditResult')).not.toContainText('캐시가 정리돼');
    });

    // CacheManager가 실제로 건수를 남기는지 — 진단의 근거가 되는 계약이다
    test('캐시 삭제가 삭제 건수를 기록한다', async ({ page }) => {
        await openSettings(page);
        const recorded = await page.evaluate(() => {
            localStorage.clear();
            localStorage.setItem('soilSampleLogs_2026', JSON.stringify([{ id: 'a' }]));
            localStorage.setItem('waterSampleLogs_2026', JSON.stringify([{ id: 'b' }]));
            window.CacheManager.clearCache(false);
            return {
                count: localStorage.getItem('lastCacheClearCount'),
                at: localStorage.getItem('lastCacheClear'),
            };
        });
        expect(recorded.count).toBe('2');
        expect(Number(recorded.at)).toBeGreaterThan(0);
    });
});

test.describe('어떤 번호가 문제인지 화면에서 보인다 (SAMPL-1-165)', () => {
    // 🚨 담당자가 실제로 마주친 결과: "중복 번호 3종(6건)"만 보이고
    //    어떤 번호인지는 CSV를 열어야 알 수 있었다.
    test('중복 번호와 그 번호를 쓰는 사람이 화면에 나온다', async ({ page }) => {
        await openSettings(page);
        await seed(page, {
            2026: [
                log('a', '5', '논', '농가의뢰'),
                log('b', '5', '밭', '농가의뢰'),
                log('c', '9', '논', '농가의뢰'),
                log('d', '9', '논', '농가의뢰'),
            ],
        });
        await page.locator('#receptionAuditBtn').click();
        const box = page.locator('#receptionAuditResult');
        await expect(box).toContainText('중복 번호 2종(4건)');
        // 어떤 번호인지 화면에서 바로 보여야 한다
        await expect(box).toContainText('농가의뢰 5');
        await expect(box).toContainText('농가의뢰 9');
        // 누구의 접수인지도 보여야 판단할 수 있다
        await expect(box).toContainText('민원인a');
        await expect(box).toContainText('민원인b');
    });

    test('유형별 제목과 함께 나온다', async ({ page }) => {
        await openSettings(page);
        await seed(page, {
            2026: [log('a', '1', '성토'), log('b', 'F9', '논')],
        });
        await page.locator('#receptionAuditBtn').click();
        const box = page.locator('#receptionAuditResult');
        await expect(box).toContainText('2026년 · 성토인데 F 접두 없음');
        await expect(box).toContainText('2026년 · F 접두인데 성토 아님');
    });

    // ⚠️ 값은 사용자 데이터다. 성명에 태그가 들어 있어도 해석되면 안 된다.
    test('값에 태그가 있어도 글자로만 보인다', async ({ page }) => {
        await openSettings(page);
        await page.evaluate(() => {
            localStorage.clear();
            localStorage.setItem('soilSampleLogs_2026', JSON.stringify([
                { id: 'x', receptionNumber: '1', name: '<img src=x onerror=alert(1)>', subCategory: '성토', landClass1: '농가의뢰', parcels: [] },
            ]));
        });
        await page.reload();
        await page.waitForFunction(() => !!window.ReceptionAudit, { timeout: 15000 });

        const dialogs = [];
        page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss().catch(() => {}); });
        await page.locator('#receptionAuditBtn').click();
        const box = page.locator('#receptionAuditResult');
        await expect(box).toContainText('<img src=x onerror=alert(1)>');
        // 태그로 해석됐다면 img 요소가 생긴다
        expect(await box.locator('img').count()).toBe(0);
        expect(dialogs, `alert가 떴다: ${dialogs}`).toEqual([]);
    });

    test('상한을 넘으면 잘렸다고 말한다', async ({ page }) => {
        await openSettings(page);
        await page.evaluate(() => {
            localStorage.clear();
            const many = [];
            for (let i = 1; i <= 25; i++) {
                many.push({ id: `x${i}`, receptionNumber: String(i), name: `사람${i}`,
                    subCategory: '성토', landClass1: '농가의뢰', parcels: [] });
            }
            localStorage.setItem('soilSampleLogs_2026', JSON.stringify(many));
        });
        await page.reload();
        await page.waitForFunction(() => !!window.ReceptionAudit, { timeout: 15000 });

        await page.locator('#receptionAuditBtn').click();
        await expect(page.locator('#receptionAuditResult'))
            .toContainText('외 15건은 CSV에서 확인하세요');
    });
});
