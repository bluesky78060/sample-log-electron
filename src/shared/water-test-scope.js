// @ts-check
// ========================================
// 수질 검사항목(testItems)별 분석결과 입력 대상 판정 (SAMPL-1-218)
// ========================================
// 접수 화면의 분석결과 모달(water-script.js)과 분석결과 입력 페이지(water-analysis-script.js)가
// 같은 규칙을 쓰도록 한 곳에 둔다. 항목 표(WATER_QUALITY_FIELDS)는 두 파일에 따로 있어 건드리지 않는다.
//
// 규칙
//   - 'pH'      : pH 한 칸만 입력한다(pH 단독 의뢰). 기준은 농업용수 기준(6.0~8.5)을 쓴다(소유자 결정).
//   - '농업용수' : 생활용수 전용 4항목 제외. 총대장균군은 목적이 '글로벌GAP' 인 접수에만 입력한다.
//   - 그 밖(생활용수·빈 값) : 전 항목.
//
// ⚠️ 글로벌GAP: 수질 목적의 「기타」 선택지를 '글로벌GAP' 으로 바꿨다(소유자 결정). 기존 'GAP'(국내 GAP) 접수는
//    대장균 대상이 아니다. 이미 저장된 'GAP'·'기타' 값은 자동으로 바꾸지 않는다 — 글로벌GAP 이면 수정 화면에서
//    목적을 직접 골라야 칸이 열린다.
// ⚠️ 대상이 아닌 항목은 입력할 수 없고 화면·내보내기에 값 대신 「-」를 보인다(소유자 결정). 이미 저장된 값은
//    지우거나 덮어쓰지 않는다 — 저장 쪽은 applicableFields 만 쓰므로 나머지 키는 그대로 남고, 목적을
//    글로벌GAP 으로 바꾸면 다시 보인다.

export const TEST_ITEM_LIVING = '생활용수';
export const TEST_ITEM_AGRI = '농업용수';
export const TEST_ITEM_PH = 'pH';

export const COLIFORM_KEY = 'totalColiform';
export const PH_KEY = 'pH';
export const PURPOSE_GLOBAL_GAP = '글로벌GAP';
/** 총대장균군 입력 대상이 되는 농업용수 목적 값 */
export const COLIFORM_PURPOSES = Object.freeze([PURPOSE_GLOBAL_GAP]);

/**
 * 저장값/가져오기 값의 pH 표기 흔들림(PH, ph, "pH 단독")만 'pH' 로 모은다. 나머지는 그대로 둔다.
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeTestItems(value) {
    const s = typeof value === 'string' ? value.trim() : '';
    return /^ph(\s*단독)?$/i.test(s) ? TEST_ITEM_PH : s;
}

/**
 * 가져오기 값의 글로벌GAP 표기 흔들림(글로벌 GAP, Global GAP, GLOBALG.A.P.)만 '글로벌GAP' 으로 모은다.
 * 'GAP' 단독은 국내 GAP 이라 건드리지 않는다.
 * @param {unknown} value
 * @returns {string}
 */
export function normalizePurpose(value) {
    const s = typeof value === 'string' ? value.trim() : '';
    return /^(글로벌|global)[\s-]*g\.?a\.?p\.?$/i.test(s) ? PURPOSE_GLOBAL_GAP : s;
}

/**
 * @typedef {{ key: string, livingOnly?: boolean }} WaterField
 * @typedef {{ testItems?: string, purpose?: string } | null | undefined} WaterLog
 */

/**
 * @param {WaterField} field
 * @param {WaterLog} log
 * @returns {boolean}
 */
export function isFieldApplicable(field, log) {
    const testItems = normalizeTestItems(log?.testItems);
    if (testItems === TEST_ITEM_PH) return field.key === PH_KEY;
    if (testItems === TEST_ITEM_AGRI) {
        if (field.livingOnly) return false;
        if (field.key === COLIFORM_KEY) return COLIFORM_PURPOSES.includes(normalizePurpose(log?.purpose));
    }
    return true;
}

/**
 * @template {WaterField} F
 * @param {F[]} allFields
 * @param {WaterLog} log
 * @returns {F[]}
 */
export function applicableFields(allFields, log) {
    return allFields.filter(f => isFieldApplicable(f, log));
}

/** 검사 대상이 아닌 칸을 화면·내보내기에 보일 때 쓰는 글자 (해당 없음) */
export const NOT_APPLICABLE_TEXT = '-';

/**
 * 화면·내보내기에 보일 칸 글자. 대상이 아닌 항목은 저장된 값이 있어도 「-」로 가린다(값 자체는 건드리지 않는다).
 * @param {WaterField} field
 * @param {WaterLog} log
 * @param {Record<string, unknown> | null | undefined} result
 * @returns {string}
 */
export function resultText(field, log, result) {
    if (!isFieldApplicable(field, log)) return NOT_APPLICABLE_TEXT;
    const v = result?.[field.key];
    return v == null ? '' : String(v);
}

/**
 * 검사항목에 맞는 기준 문자열. pH 단독 접수는 농업용수 기준을 쓴다.
 * @param {{ living?: string, agri?: string }} field
 * @param {string | undefined} testItems
 * @returns {string}
 */
export function standardFor(field, testItems) {
    const t = normalizeTestItems(testItems);
    return (t === TEST_ITEM_AGRI || t === TEST_ITEM_PH ? field.agri : field.living) || '-';
}

const api = {
    TEST_ITEM_LIVING, TEST_ITEM_AGRI, TEST_ITEM_PH, COLIFORM_KEY, PH_KEY, PURPOSE_GLOBAL_GAP, COLIFORM_PURPOSES,
    normalizeTestItems, normalizePurpose, isFieldApplicable, applicableFields, resultText, standardFor,
    NOT_APPLICABLE_TEXT,
};

/** @type {any} */ (window).WaterTestScope = api;
