// @ts-check
/**
 * 분석결과 저장소(`{type}TestResults_{year}` — localStorage 의 JSON 맵) 쓰기 (SAMPL-1-221).
 * 못 쓰면 한 번 알리고 false 를 돌려준다 — 호출자는 성공 안내·창 닫기·입력 비우기·클라우드 반영을 하지 않는다.
 * 저장 형식은 그대로다.
 * @global window.ResultStore
 */
(function () {
    'use strict';

    const FAIL_QUOTA = '저장 공간이 부족해 분석결과를 저장하지 못했습니다. 오래된 연도의 데이터를 정리해 주세요.';
    const FAIL_OTHER = '분석결과를 저장하지 못했습니다. 저장소 접근 상태를 확인한 뒤 다시 시도해 주세요.';
    const REVERT_FAILED = '분석결과는 저장됐지만 접수 목록에는 반영하지 못했습니다. 다시 저장해 주세요.';
    const REVERT_SKIPPED = '그 사이 다른 창이 이 분석결과를 저장해 되돌리지 않았습니다. 결과와 접수 판정을 확인한 뒤 다시 저장해 주세요.';

    /** @param {any} e */
    function isQuota(e) {
        return !!e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22);
    }

    /** @param {any} e */
    function failMessage(e) {
        return isQuota(e) ? FAIL_QUOTA : FAIL_OTHER;
    }

    /** @param {string} message @param {string} level */
    function toast(message, level) {
        const w = typeof window !== 'undefined' ? /** @type {any} */ (window) : null;
        w?.showToast?.(message, level);
    }

    /** @param {any} e */
    function notifyFailure(e) {
        toast(failMessage(e), 'error');
    }

    /**
     * @param {string} key @param {Record<string, any>} map @param {Storage} [storage]
     * @returns {boolean}
     */
    function write(key, map, storage = localStorage) {
        try {
            storage.setItem(key, JSON.stringify(map));
            return true;
        } catch (e) {
            console.error('[ResultStore] 분석결과 저장 실패:', key, e);
            notifyFailure(e);
            return false;
        }
    }

    /**
     * 결과 한 건만 이전 값으로 되돌린다 — 결과는 썼는데 접수를 못 써 한쪽만 남는 것을 막는다.
     * 저장소를 다시 읽어 그 키만 바꾼다(그 사이 다른 창이 쓴 다른 키는 덮지 않는다). 그 키가 지금 이번에 쓴 값(written)이
     * 아니면 다른 창이 그 뒤에 저장한 것이라 건드리지 않고 알린다. 못 되돌리면 알리고 false.
     * @param {string} key @param {string} resultKey @param {Record<string, any>|undefined} prev 없던 결과면 undefined
     * @param {string} written 이번에 쓴 그 결과의 JSON @param {Storage} [storage] @returns {boolean}
     */
    function revertOne(key, resultKey, prev, written, storage = localStorage) {
        try {
            const map = JSON.parse(storage.getItem(key) || '{}') || {};
            if (JSON.stringify(map[resultKey]) !== written) {
                toast(REVERT_SKIPPED, 'warning');
                return false;
            }
            if (prev === undefined) delete map[resultKey]; else map[resultKey] = prev;
            storage.setItem(key, JSON.stringify(map));
            return true;
        } catch (e) {
            console.error('[ResultStore] 분석결과 되돌리기 실패:', key, resultKey, e);
            toast(REVERT_FAILED, 'warning');
            return false;
        }
    }

    const ResultStore = { write, revertOne, failMessage, notifyFailure, FAIL_QUOTA, FAIL_OTHER, REVERT_FAILED, REVERT_SKIPPED };
    if (typeof window !== 'undefined') /** @type {any} */ (window).ResultStore = ResultStore;
    if (typeof module !== 'undefined' && module.exports) module.exports = ResultStore;
})();
