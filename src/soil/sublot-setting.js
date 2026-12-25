// @ts-check
/**
 * 설정 「하위필지 접수」 (SAMPL-1-203) — 기본 끔, PC별.
 *
 * 기관명·기본 시·도와 같은 `app_*` localStorage 키라 클라우드로 동기화하지 않는다.
 * 켜면 새 접수·수정의 필지 카드에 하위필지 지번 입력칸이 나온다.
 * 끄면 입력칸만 숨는다 — 이미 하위필지가 있는 필지는 칸을 계속 보이고, 목록·엑셀·흙토람도 그대로 낸다.
 *
 * 노출: window.SubLotSetting
 */
(function () {
    'use strict';

    const KEY = 'app_soil_sublots';

    /** @param {{getItem(k: string): string|null}|null|undefined} storage */
    function isEnabled(storage) {
        try { return !!storage && storage.getItem(KEY) === 'on'; } catch { return false; }
    }

    /**
     * @param {{setItem(k: string, v: string): void, removeItem(k: string): void}} storage
     * @param {boolean} on
     */
    function setEnabled(storage, on) {
        if (on) storage.setItem(KEY, 'on');
        else storage.removeItem(KEY);
    }

    /**
     * 필지 카드에 하위필지 입력칸을 보일지. 이미 하위필지가 있으면 설정과 무관하게 보인다(자료를 숨기지 않는다).
     * @param {any} parcel
     * @param {boolean} enabled
     */
    function showInputFor(parcel, enabled) {
        return enabled || (!!parcel && Array.isArray(parcel.subLots) && parcel.subLots.length > 0);
    }

    window.SubLotSetting = { KEY, isEnabled, setEnabled, showInputFor };
})();
