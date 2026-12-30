// @ts-check
/**
 * e2e 공용 test — 시계를 고정해 해 넘김을 흉내 낸다 (SAMPL-1-225).
 *   TEST_NOW=2027-01-02T10:00:00+09:00 npx playwright test
 * 값이 없으면 시계를 건드리지 않는다. 브라우저 시계는 context 마다 설치되고(시간은 그대로 흐른다),
 * 테스트 코드(node) 쪽 「오늘」은 now()/YEAR 로 읽는다 — spec 안의 `new Date()` 는 고정되지 않는다.
 */
const base = require('@playwright/test');

const NOW = process.env.TEST_NOW ? new Date(process.env.TEST_NOW) : null;
if (NOW && isNaN(NOW.getTime())) throw new Error(`TEST_NOW 를 읽을 수 없습니다: ${process.env.TEST_NOW}`);

/** 테스트 코드의 「오늘」 */
const now = () => (NOW ? new Date(NOW.getTime()) : new Date());
/** 테스트 코드의 「올해」 */
const YEAR = String(now().getFullYear());
const thisYear = () => now().getFullYear();
/** 테스트 코드의 「오늘」 yyyy-mm-dd — 이 기기 달력 기준(앱과 같다) */
const today = () => {
    const d = now();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const test = base.test.extend({
    context: async ({ context }, use) => {
        if (NOW) await context.clock.install({ time: NOW });
        await use(context);
    },
});

// 스프레드로 내보내면 선언 방출(TS9006)이 playwright 내부 타입 이름을 못 쓴다 — expect 를 공개 타입으로 못 박는다
/** @type {typeof import('@playwright/test').expect} */
const expect = base.expect;

module.exports = { test, expect, now, YEAR, thisYear, today };
