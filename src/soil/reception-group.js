/**
 * 접수번호 그룹핑 순수 로직 (DOM/매니저 비의존 · 단위 테스트 대상)
 *
 * 본필지+하위필지 연동 규칙:
 *  - 접수번호 '503', '503-1', '503-2'는 첫 '-' 앞의 본번 '503'으로 같은 그룹.
 *  - 성토(F접두) 시료는 번호가 같아도 일반 시료와 별개 그룹으로 분리한다.
 *    예: '503'과 'F503'은 base는 같지만 isFill이 달라 다른 그룹.
 *  - 본번이 빈 문자열('')이면 그룹 없음(어떤 그룹과도 매칭되지 않음).
 *  - 경지구분(landClass1)이 다르면 별개 그룹 (SAMPL-1-178).
 *  - 같은 「한 시료 묶음」(sampleBundleId)은 번호가 달라도 같은 그룹 (SAMPL-1-200).
 *    경지구분별로 번호를 따로 매기므로 '농가의뢰 5'와 '공익직불제 5'는 다른 농가 시료다.
 *
 * SoilSampleManager의 완료 버튼 그룹 연동(테이블 이벤트 위임)과
 * 일괄 완료 대상 계산(_bindBulkActions)이 모두 이 함수에 위임한다(알고리즘 단일화).
 *
 * @global window.ReceptionGroup
 */
(function () {
    'use strict';

    // soil-script.js LAND_CLASS1_DEFAULT 와 같아야 한다. 누락값(옛 데이터)은 이 값으로 본다.
    const LAND_CLASS1_DEFAULT = '농가의뢰';
    const landClassOf = (v) => v || LAND_CLASS1_DEFAULT;
    // sample-bundle.js의 bundleIdOf와 같은 규칙 — 이 모듈은 단독으로도 쓰여 사본을 둔다
    const bundleOf = (log) => (typeof log?.sampleBundleId === 'string' ? log.sampleBundleId.trim() : '');

    /**
     * 접수번호를 그룹 키로 파싱한다.
     * @param {string} receptionNumber - 접수번호 (예: '503-1', 'F503')
     * @returns {{base: string, isFill: boolean}} base=본번(F제거·'-' 앞), isFill=성토 여부
     */
    function parseReceptionGroup(receptionNumber) {
        const rec = receptionNumber || '';
        return { base: rec.replace(/^F/, '').split('-')[0], isFill: rec.startsWith('F') };
    }

    /**
     * 두 접수번호가 같은 그룹(같은 본번 + 같은 성토 여부)인지.
     * base가 빈 문자열이면 항상 false.
     * ⚠️ 경지구분(landClass1)은 비교하지 않는다. 운영 사용처는 없고(테스트뿐) 인자가 번호 문자열이라
     * 경지구분을 볼 수 없다. 경지구분까지 봐야 하면 findRelatedLogs를 쓴다.
     * @param {string} recA
     * @param {string} recB
     * @returns {boolean}
     */
    function isSameGroup(recA, recB) {
        const a = parseReceptionGroup(recA);
        const b = parseReceptionGroup(recB);
        return a.base !== '' && a.base === b.base && a.isFill === b.isFill;
    }

    /**
     * 기준 로그와 같은 그룹인 로그 전체를 반환한다 (테이블 완료 버튼용).
     * 기준을 로그 객체로 받는 것은 경지구분 인자를 빠뜨릴 수 없게 하려는 것이다 (SAMPL-1-182).
     * @param {Array<{receptionNumber?: string, landClass1?: string}>} logs
     * @param {{receptionNumber?: string, landClass1?: string}} targetLog - 기준 시료 (경지구분 누락 = 농가의뢰)
     * @returns {Array} 같은 그룹 로그 배열 (base가 비면 빈 배열)
     */
    function findRelatedLogs(logs, targetLog) {
        const target = parseReceptionGroup(targetLog?.receptionNumber || '');
        const targetBundle = bundleOf(targetLog);
        if (target.base === '' && !targetBundle) return [];
        const targetClass = landClassOf(targetLog.landClass1);
        return (logs || []).filter(l => {
            // 한 시료 묶음(SAMPL-1-200)은 번호가 달라도 함께 완료한다. groupId는 보지 않는다.
            if (targetBundle && bundleOf(l) === targetBundle) return true;
            if (target.base === '') return false;
            const g = parseReceptionGroup(l.receptionNumber || '');
            return g.base === target.base && g.isFill === target.isFill
                && landClassOf(l.landClass1) === targetClass;
        });
    }

    /**
     * 선택된 id들의 그룹 + 연관 로그까지 포함한 대상 id 집합을 반환한다 (일괄 완료용).
     * 선택된 항목은 본번이 비어도 무조건 포함하고, 그 외에는 선택 그룹과 일치할 때만 포함한다.
     * @param {Array<{id: *, receptionNumber?: string, landClass1?: string}>} logs
     * @param {Array<string|number>} selectedIds
     * @param {(log: any) => string} [keyOf] 선택 값과 견줄 로그의 값 — 화면 행 값(rowRef)을 쓰면 ID 없는 접수도 가린다 (SAMPL-1-219)
     * @returns {Set<string>} 대상 값(keyOf) 집합
     */
    function computeBulkTargetIds(logs, selectedIds, keyOf = (l) => String(l.id)) {
        const all = logs || [];
        const selectedSet = new Set((selectedIds || []).map(String));
        // 선택된 항목들의 그룹 키 목록 (본번 있는 것만)
        const selectedGroups = (selectedIds || [])
            .map(id => {
                const log = all.find(l => keyOf(l) === String(id));
                return { ...parseReceptionGroup(log?.receptionNumber || ''), landClass: landClassOf(log?.landClass1) };
            })
            .filter(g => g.base);
        const selectedBundles = new Set((selectedIds || [])
            .map(id => bundleOf(all.find(l => keyOf(l) === String(id))))
            .filter(Boolean));

        const targetIds = new Set();
        all.forEach(log => {
            if (selectedSet.has(keyOf(log))) {
                targetIds.add(keyOf(log));
                return;
            }
            if (selectedBundles.has(bundleOf(log))) {
                targetIds.add(keyOf(log));
                return;
            }
            const g = parseReceptionGroup(log.receptionNumber || '');
            const cls = landClassOf(log.landClass1);
            if (g.base && selectedGroups.some(s => s.base === g.base && s.isFill === g.isFill && s.landClass === cls)) {
                targetIds.add(keyOf(log));
            }
        });
        return targetIds;
    }

    const api = { parseReceptionGroup, isSameGroup, findRelatedLogs, computeBulkTargetIds };
    if (typeof window !== 'undefined') window.ReceptionGroup = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
