/**
 * 토양 시료 로그 레코드 빌더 (순수 팩토리 · 단위 테스트 대상)
 *
 * submitForm의 4개 분기(그룹수정/신규 × 작물분할/단일)에 거의 동일하게 중복되던
 * 레코드 객체 리터럴을 단일화한다. 모드별 차이는 opts로 흡수해 동작을 그대로 보존:
 *   - isGroupEdit=true  : 그룹 수정 — existingLog 전체를 보존(폼 밖 필드 포함, SAMPL-1-147)
 *                         (createdAt/isComplete는 totalParcels 뒤에 명시 삽입)
 *   - isGroupEdit=false : 신규 등록 — createdAt/updatedAt 등은 호출측 commonData에 포함
 *   - crop 지정         : 한 필지 다중작물 분할 모드(작물별 1건, subLots 미복제, cropIndex 부여)
 *   - crop 미지정       : 필지 단위 1건(작물 전체 합산)
 *
 * 메인 데이터 모델 보존 포인트(soil 프로젝트와의 차이):
 *   - cropIndex는 분할 모드에서 parcelIndex 바로 뒤(totalParcels 앞)에 삽입한다.
 *   - 그룹 수정은 existingLog를 전개해 폼 밖 필드까지 보존한다 (SAMPL-1-147).
 *     mailDate·gongikOrder·gongikBaseYear·businessRegNo·basePnu는 폼에 입력란이 없고
 *     목록 인라인/일괄바/결과 가져오기로만 설정되므로, 열거 방식으로는 조용히 유실됐다.
 *   - commonData에 landClass1/receptionMethod 등 메인 고유 필드가 spread로 포함된다.
 *
 * @global window.SoilLogRecord
 */
(function () {
    'use strict';

    function newId(fallback) {
        return (typeof crypto !== 'undefined' && crypto.randomUUID)
            ? crypto.randomUUID()
            : fallback;
    }

    /**
     * 레코드 1건 생성.
     * @param {Object} parcel - 필지 { lotAddress, isMountain, subLots, crops, category, purpose, note }
     * @param {Object} opts
     * @param {string} opts.receptionNumber
     * @param {Object} opts.commonData     - 폼 공통 데이터(모드별 구성 다름, 그대로 spread)
     * @param {string} opts.groupId
     * @param {number} opts.index          - 0-based 필지 인덱스
     * @param {number} opts.totalParcels
     * @param {Object} [opts.crop]         - 분할 모드의 단일 작물 (없으면 필지 단위)
     * @param {number} [opts.cropIndex]    - 0-based 작물 인덱스 (분할 모드)
     * @param {boolean} [opts.isGroupEdit] - 그룹 수정 모드 여부
     * @param {Object} [opts.existingLog]  - 그룹 수정 시 보존할 기존 레코드(없을 수 있음)
     * @param {string} [opts.now]          - 생성 시각 ISO(미지정 시 호출 시점)
     * @param {string} [opts.sampleBundleId] - 한 시료 묶음 id ('' = 묶음 아님, 그룹 수정에서 undefined = 기존 값 유지)
     * @returns {Object} 시료 로그 레코드
     */
    function buildSoilLogRecord(parcel, opts) {
        const o = opts || {};
        const common = o.commonData || {};
        const crop = o.crop || null;
        const isSplit = crop != null;
        const existingLog = o.existingLog;
        const isGroupEdit = !!o.isGroupEdit;
        const nowISO = o.now || new Date().toISOString();

        const rec = {
            // 그룹 수정 시 기존 레코드를 먼저 펼쳐 폼 밖 필드를 보존한다 (SAMPL-1-147).
            // mailDate(우편발송일자)와 공익직불제 필드(gongikOrder/gongikBaseYear/businessRegNo/basePnu)는
            // 폼에 입력란이 없고 목록 인라인·일괄바·결과 가져오기로만 설정되므로,
            // 보존 목록을 열거하는 방식으로는 필드가 추가될 때마다 조용히 유실된다.
            // 단건 수정 분기(soil-script.js: `...existingLog`)와 계약을 일치시킨다.
            // 아래 필드들은 전개 뒤에서 전부 재대입되므로 낡은 값이 남지 않는다.
            ...(isGroupEdit && existingLog ? existingLog : {}),
            id: (existingLog && existingLog.id) || newId(nowISO),
            receptionNumber: o.receptionNumber,
            ...common,
            subCategory: parcel.category || common.subCategory,
            purpose: parcel.purpose || common.purpose,
            groupId: o.groupId,
            // 한 시료 묶음 (SAMPL-1-200). 묶음이 아니어도 ''을 명시한다 —
            // Firestore merge:true라 필드를 빼면 클라우드의 옛 묶음이 남는다.
            // 그룹 수정에서 undefined면 기존 값을 잇는다(묶음을 고를 수 없는 화면).
            sampleBundleId: (o.sampleBundleId === undefined && isGroupEdit && existingLog)
                ? (existingLog.sampleBundleId || '')
                : (o.sampleBundleId || ''),
            parcelIndex: o.index + 1
        };

        // 분할 모드: cropIndex는 parcelIndex 바로 뒤(totalParcels 앞)에 삽입 — 메인 인라인 순서 보존
        if (isSplit) rec.cropIndex = o.cropIndex + 1;
        // 분할이 아니면 기존 레코드에서 펼쳐진 낡은 cropIndex를 제거 (작물 2개 → 1개로 줄인 경우)
        else if ('cropIndex' in rec) delete rec.cropIndex;

        rec.totalParcels = o.totalParcels;

        // 그룹 수정 모드: 기존 레코드에서 보존(없으면 기본값) — totalParcels 뒤 명시 삽입
        if (isGroupEdit) {
            rec.createdAt = (existingLog && existingLog.createdAt) || nowISO;
            rec.isComplete = (existingLog && existingLog.isComplete) || false;
        }

        rec.parcels = [{
            id: newId(nowISO),
            lotAddress: parcel.lotAddress,
            isMountain: parcel.isMountain || false,
            subLots: isSplit ? [] : parcel.subLots.map(stripSubLotTags),
            crops: isSplit ? [stripCropTag({ ...crop })] : parcel.crops.map(c => stripCropTag({ ...c })),
            category: parcel.category || '',
            purpose: parcel.purpose || '',
            note: parcel.note || ''
        }];
        rec.lotAddress = parcel.lotAddress;
        rec.area = (isSplit ? cropAreaM2(crop) : totalAreaM2(parcel.crops)).toString();
        rec.cropsDisplay = isSplit
            ? (crop.name || '-')
            : (parcel.crops.map(c => c.name).join(', ') || '-');

        return rec;
    }

    // ── 폼 복원 폴백 (SAMPL-1-119) ─────────────────────────────────────
    // parcels[0]가 비어있는 레코드(레거시/Firestore 동기화/부분저장)는 수정 폼 복원 시
    // 레코드 최상위 권위 필드로 보완한다. 정상 데이터(필지별 값 존재)는 발동하지 않아 동작 보존.

    /** 필지 구분: 필지별 값 우선, 없으면 최상위 subCategory('-' 센티넬 제외) */
    function resolveParcelCategory(parcelCategory, log) {
        if (parcelCategory) return parcelCategory;
        const sub = log && log.subCategory;
        return (sub && sub !== '-') ? sub : '';
    }

    /** 필지 용도: 필지별 값 우선, 없으면 최상위 purpose */
    function resolveParcelPurpose(parcelPurpose, log) {
        return parcelPurpose || (log && log.purpose) || '';
    }

    /**
     * cropsDisplay(콤마 결합 가능) + area → crops 배열 재구성.
     * 콤마 결합형은 작물별 면적 분배가 불가하므로 area는 첫 작물에만 부여한다.
     */
    function cropsFromDisplay(log) {
        const disp = ((log && log.cropsDisplay) || '').trim();
        if (!disp || disp === '-') return [];
        const names = disp.split(',').map(s => s.trim()).filter(Boolean);
        return names.map((name, i) => ({ name, area: i === 0 ? ((log && log.area) || '') : '' }));
    }

    // ── 면적·가져오기·등록결과 (SAMPL-1-203) ────────────────────────────

    /** 흙토람과 같은 환산값 (heuktoram-script.js PYEONG_TO_SQM) */
    const PYEONG_TO_SQM = 3.3058;

    /** 작물 면적의 ㎡ 값. 평은 흙토람처럼 작물마다 환산 후 반올림한다 — 환산 없이 더하면 100㎡ + 50평이 150이 됐다 */
    function cropAreaM2(crop) {
        const a = parseFloat(crop && crop.area) || 0;
        return (crop && crop.unit === 'pyeong') ? Math.round(a * PYEONG_TO_SQM) : a;
    }

    /** 작물 목록의 ㎡ 합 (레코드 `area`, 대장 엑셀 「면적(m²)」) */
    function totalAreaM2(crops) {
        return (Array.isArray(crops) ? crops : []).reduce((sum, c) => sum + cropAreaM2(c), 0);
    }

    const MOUNTAIN_SUFFIX = /\s*\(산\)\s*$/;

    /** 대장 엑셀이 붙인 ` (산)`을 떼어 `isMountain`으로 되돌린다 — 안 떼면 주소에 남고 산 표시는 꺼진다 */
    function splitMountainSuffix(address) {
        const s = String(address || '');
        return MOUNTAIN_SUFFIX.test(s)
            ? { lotAddress: s.replace(MOUNTAIN_SUFFIX, ''), isMountain: true }
            : { lotAddress: s, isMountain: false };
    }

    /** 엑셀 면적 칸 → 숫자. 텍스트 셀의 천 단위 쉼표(`1,200`)를 떼지 않으면 parseFloat가 1을 낸다 */
    function parseImportArea(area) {
        return parseFloat(String(area ?? '').replace(/,/g, '')) || 0;
    }

    /**
     * 대장 엑셀의 작물 칸(`고추, 배추`) + 면적 칸 → crops 배열.
     * 대장은 면적을 ㎡ 합 하나로만 내므로 작물별 면적은 되살릴 수 없다. 합은 첫 작물에 둔다(`cropsFromDisplay`와 같은 규칙).
     */
    function cropsFromImport(cropsDisplay, area) {
        return cropsFromDisplay({ cropsDisplay, area: parseImportArea(area).toString() });
    }

    /**
     * 등록결과(모달·엑셀)에 실을 필지 내용. 하위필지도 번호·지번·작물·면적을 싣는다 — 전에는 주소만 이어 붙였다.
     * @param {Object} parcel
     * @param {string} receptionNumber 이 필지 레코드의 접수번호
     * @returns {{crops: Array<{name: string, area: string, unit: string}>, subLots: Array<{number: string, lotAddress: string, crops: Array<{name: string, area: string, unit: string}>}>}}
     */
    function registrationParcelView(parcel, receptionNumber) {
        const cropsOf = (list) => (Array.isArray(list) ? list : [])
            .filter(c => c && String(c.name || '').trim())
            .map(c => ({ name: c.name, area: c.area || '', unit: c.unit === 'pyeong' ? 'pyeong' : 'm2' }));
        const subLots = (parcel && Array.isArray(parcel.subLots) ? parcel.subLots : []).map((lot, si) => {
            const obj = (lot && typeof lot === 'object') ? lot : { lotAddress: lot, crops: [] };
            return {
                number: window.SubLotIdentity.subLotNumber(receptionNumber, si),
                lotAddress: obj.lotAddress || '',
                crops: cropsOf(obj.crops)
            };
        });
        return { crops: cropsOf(parcel && parcel.crops), subLots };
    }

    /** 그룹 수정 폼에서 작물 항목이 들고 다니는 원래 레코드 id (SAMPL-1-201). 저장 레코드에는 남기지 않는다 */
    const ORIG_LOG_KEY = '_origLogId';

    function stripCropTag(c) {
        if (!c || typeof c !== 'object' || !(ORIG_LOG_KEY in c)) return c;
        const { [ORIG_LOG_KEY]: _omit, ...rest } = c;
        return rest;
    }

    function stripSubLotTags(lot) {
        if (!lot || typeof lot !== 'object' || !Array.isArray(lot.crops)) return lot;
        return { ...lot, crops: lot.crops.map(stripCropTag) };
    }

    /**
     * 그룹 수정 카드 하나에서, 새 레코드 자리마다 이어 받을 옛 레코드를 고른다 (SAMPL-1-201).
     * 후보는 그 카드를 열 때의 레코드뿐이고, 작물 항목이 들고 다니는 원래 id(`tags`)로만 잇는다 —
     * 이름이나 순서로 짐작하면 지운 작물의 신원을 남은 작물이 받는다. 표시 없는 작물(새로 더한 것)은 새 레코드다.
     * 예외 하나: 원래 분할하지 않은 레코드(cropIndex 없음)는 필지 단위 레코드라,
     * 표시가 없는 단건·첫 작물 자리가 잇는다(작물을 통째로 바꿔도 그 지번의 시료다).
     * @param {Array<Object>} cardLogs 카드가 연 옛 레코드
     * @param {Array<{cropNo: number, tags?: Array<string|undefined>}>} slots cropNo 0 = 분할 아님, 1.. = 분할 작물 자리
     * @returns {Array<Object|undefined>} slots와 같은 길이
     */
    function matchCardRecords(cardLogs, slots) {
        const pool = (cardLogs || []).filter(Boolean);
        const used = new Set();
        const out = slots.map(() => undefined);
        slots.forEach((s, i) => {
            for (const tag of (s.tags || [])) {
                const hit = tag != null && pool.find(l => !used.has(l) && String(l.id) === String(tag));
                if (hit) { out[i] = hit; used.add(hit); return; }
            }
        });
        slots.forEach((s, i) => {
            if (out[i] || s.cropNo > 1 || (s.tags || []).some(t => t != null)) return;
            const hit = pool.find(l => !used.has(l) && !l.cropIndex);
            if (hit) { out[i] = hit; used.add(hit); }
        });
        return out;
    }

    /**
     * 그룹 수정에서 필지마다 쓸 기준 접수번호 (SAMPL-1-230 감사 4).
     * 담당자가 기준번호를 그대로 뒀으면 기존 필지는 원래 번호를 지킨다 — 묶음에서 한 건을 지운 뒤
     * 다른 칸만 고쳐도 5·7이 5·6으로 당겨져 외부 서류의 번호와 어긋났다. 새로 더한 필지만 가장 큰 번호 다음을 받는다.
     * 기준번호를 바꿨으면 예전처럼 그 번호부터 차례로 매긴다.
     * @param {Array<string|undefined>} keptBases 필지마다 원래 기준번호(새 필지는 undefined)
     * @param {string} editedBase 폼의 기준번호 @param {string} oldBase 수정 화면을 열 때의 기준번호
     * @returns {Array<string>}
     */
    function groupEditBaseNumbers(keptBases, editedBase, oldBase) {
        const fill = String(editedBase).startsWith('F') ? 'F' : '';
        const n = s => parseInt(String(s).replace(/^F/, ''), 10);
        const start = n(editedBase) || 1;
        if (String(editedBase) !== String(oldBase)) return keptBases.map((_, i) => fill + (start + i));
        let next = Math.max(start - 1, ...keptBases.filter(Boolean).map(n).filter(Number.isFinite));
        return keptBases.map(b => (b ? String(b) : fill + (++next)));
    }

    const api = {
        buildSoilLogRecord, resolveParcelCategory, resolveParcelPurpose, cropsFromDisplay, matchCardRecords, ORIG_LOG_KEY, groupEditBaseNumbers,
        PYEONG_TO_SQM, cropAreaM2, totalAreaM2, splitMountainSuffix, parseImportArea, cropsFromImport, registrationParcelView
    };
    if (typeof window !== 'undefined') window.SoilLogRecord = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
