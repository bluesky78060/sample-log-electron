// @ts-check
/**
 * 「액비도 함께 접수」 순수 규칙 (SAMPL-1-216) — 화면·저장소를 만지지 않는다.
 *
 * 한 번 접수로 퇴비(번호 N) + 액비(번호 N+1) 두 레코드를 만든다. 두 레코드는 `groupId` 를 공유하지만
 * 퇴비 화면의 수정·삭제·검정결과는 지금처럼 **건별**이다 — groupId 는 「같이 접수됐다」는 표시일 뿐
 * Base 의 그룹 수정(getGroupMembers)은 water/pesticide 만 쓴다.
 * @global window.CompostLiquidPair
 */
(function () {
    'use strict';

    const COMPOST_TYPE = '가축분퇴비';
    const LIQUID_TYPE = '가축분뇨발효액';

    /** 흙토람 액비처방용 축종이 아닌 것 — 양식 안내(「축종은 돼지, 소·젖소, 기타만」)와 액비 판정 기준(돼지만 구리·아연)이 닭·오리를 다루지 않는다.
     *  접수는 막지 않는다(기존에도 되던 접수) — 안내만 한다 */
    const POULTRY_LABEL = '닭·오리 등';
    /** 「기타」로 직접 적어도 가금류이면 같은 안내를 한다 — 흙토람 변환이 모르는 축종을 전부 「기타」로 보내서. 아는 이름까지만 잡는다 */
    const POULTRY_FREE_TEXT = /닭|오리|조류|가금|육계|산란계|종계|토종계|오골계|거위|타조|메추리|메추라기|칠면조|꿩|비둘기|기러기|에뮤/;

    /**
     * @param {unknown} animalType 저장될 축종(「기타」면 직접 입력한 글)
     * @returns {string} 안내 한 줄. 해당 없으면 ''
     */
    function liquidAnimalNotice(animalType) {
        const t = String(animalType ?? '').trim();
        if (t === POULTRY_LABEL || POULTRY_FREE_TEXT.test(t)) {
            return '닭·오리 등은 흙토람 양식의 액비처방용 축종(돼지·소·젖소·기타)에 없습니다. 접수는 그대로 되며, 흙토람에 낼 때 확인이 필요합니다.';
        }
        return '';
    }

    /**
     * 접수번호가 N+1 을 만들 수 있는 숫자인가. `5-1`·`F5` 같은 형식은 +1 의 뜻이 없어 받지 않는다.
     * @param {unknown} value @returns {number | null}
     */
    function baseNumber(value) {
        const s = String(value ?? '').trim();
        if (!/^\d{1,9}$/.test(s)) return null;
        const n = parseInt(s, 10);
        return n >= 1 ? n : null;
    }

    /** 정수 번호 집합 — 접수번호를 칠 때마다 대장 전체를 훑지 않게 한 번만 만든다 @param {Array<{receptionNumber?: unknown}>} logs */
    function numberSet(logs) {
        const set = new Set();
        for (const l of Array.isArray(logs) ? logs : []) {
            const s = l ? String(l.receptionNumber ?? '').trim() : '';
            if (/^\d+$/.test(s)) set.add(parseInt(s, 10));
        }
        return set;
    }

    /**
     * N·N+1 중 이미 쓰인 번호.
     * @param {Array<{receptionNumber?: unknown}>} logs 이번 연도 레코드
     * @param {number} base
     * @returns {number[]}
     */
    function usedNumbers(logs, base) {
        const set = numberSet(logs);
        return [base, base + 1].filter(n => set.has(n));
    }

    /**
     * base 이상에서 N·N+1 이 둘 다 비어 있는 첫 짝의 N — 안내 문구용.
     * @param {Array<{receptionNumber?: unknown}>} logs @param {number} base
     */
    function nextFreePair(logs, base) {
        const set = numberSet(logs);
        let n = base;
        while ((set.has(n) || set.has(n + 1)) && n < base + 100000) n++;
        return n;
    }

    /** 충돌 안내 한 줄 @param {number[]} used @param {number} suggest */
    function conflictMessage(used, suggest) {
        return `접수번호 ${used.join('·')}번은 이미 사용 중입니다. 퇴비·액비는 연속된 두 번호가 비어 있어야 접수할 수 있습니다. `
            + `(비어 있는 연속 번호: ${suggest}, ${suggest + 1})`;
    }

    /** 접수번호 비교 키 — 012 와 12 는 같은 번호, 숫자가 아니면 공백만 뗀 문자열 */
    function numberKey(log) {
        const s = log ? String(log.receptionNumber ?? '').trim() : '';
        return /^\d+$/.test(s) ? String(parseInt(s, 10)) : s;
    }

    /**
     * 다른 창에서 들여온 접수(adopted) 중 이미 있는 접수(kept)나 서로와 번호가 겹치는 것의 번호.
     * 레코드는 지우지 않고 알리기만 하려고 쓴다.
     * @param {Array<{receptionNumber?: unknown}>} kept @param {Array<{receptionNumber?: unknown}>} adopted
     * @returns {string[]}
     */
    function overlappingNumbers(kept, adopted) {
        const seen = new Set((Array.isArray(kept) ? kept : []).map(numberKey).filter(Boolean));
        const dup = new Set();
        for (const l of Array.isArray(adopted) ? adopted : []) {
            const k = numberKey(l);
            if (!k) continue;
            if (seen.has(k)) dup.add(k); else seen.add(k);
        }
        return [...dup].sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }));
    }

    /** 액비로 따로 쓸 수 있는 칸 — 나머지(농가·연락처·주소·면적·축종·통보방법·접수일자)는 퇴비 값을 그대로 쓴다 */
    const FOLLOW_FIELDS = ['productionDate', 'sampleCount', 'rawMaterials', 'purpose', 'note'];

    /**
     * 퇴비 레코드로 액비 레코드를 만든다. id·번호·시료종류·따로 쓰는 칸만 바꾸고 나머지는 복사한다.
     * @param {Record<string, any>} compost
     * @param {{ id: string, receptionNumber: string, productionDate: string, sampleCount: string,
     *           rawMaterials: string, purpose: string, note: string }} liquid
     */
    function buildLiquidRecord(compost, liquid) {
        const rec = { ...compost };
        // 농가 ID 는 저장 직전 linkFarmerRecords 가 두 건에 같이 붙인다 — 복사해 온 값이 있으면 그 연결을 지운다
        delete rec.farmerId;
        return {
            ...rec,
            id: liquid.id,
            receptionNumber: liquid.receptionNumber,
            sampleType: LIQUID_TYPE,
            productionDate: liquid.productionDate,
            sampleCount: liquid.sampleCount || '1',
            rawMaterials: liquid.rawMaterials,
            purpose: liquid.purpose,
            note: liquid.note,
        };
    }

    const CompostLiquidPair = {
        COMPOST_TYPE, LIQUID_TYPE, FOLLOW_FIELDS,
        liquidAnimalNotice, baseNumber, usedNumbers, nextFreePair, conflictMessage, overlappingNumbers, buildLiquidRecord,
    };

    if (typeof window !== 'undefined') {
        /** @type {any} */ (window).CompostLiquidPair = CompostLiquidPair;
    }
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = CompostLiquidPair;
    }
})();
