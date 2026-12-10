// @ts-check
/**
 * 농가 ID 재사용 규칙 — 기존 농가를 다시 쓸지, 새 ID를 만들지 판정한다.
 * DOM·저장소·네트워크에 기대지 않는다. 마스터 레코드는 호출자가 넘긴다.
 * 규칙 원문: docs-internal/plans/2026-11-25-farmer-id-report-qr-plan.md §3.6.3·§3.6.5
 * window.FarmerId(farmer-id.js)는 호출 시점에 찾는다 — 첫 호출 전에만 로드돼 있으면 된다.
 *
 * @global window.FarmerRegistry
 */
(function () {
    'use strict';

    const BASES = ['applicant', 'producer'];
    const APPLICANT_TYPES = ['개인', '법인'];
    const MODES = ['form', 'import'];
    const MAX_EPOCH_MS = 8.64e15;
    const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

    function farmerId() {
        const F = window.FarmerId;
        if (!F) throw new Error('FarmerRegistry: farmer-id.js(window.FarmerId)가 먼저 로드돼야 합니다');
        return F;
    }

    /** @param {unknown} v @returns {'개인' | '법인' | null} */
    function normalizeApplicantType(v) {
        if (v === undefined || v === null || v === '') return null;
        if (typeof v === 'string' && APPLICANT_TYPES.includes(v)) return /** @type {'개인' | '법인'} */ (v);
        throw new TypeError(`FarmerRegistry: applicantType은 개인·법인·빈 값만 받습니다 (${String(v)})`);
    }

    /** @param {unknown} v @param {string} id @returns {number} */
    function createdAtMs(v, id) {
        let ms = NaN;
        if (typeof v === 'number') ms = v;
        else if (typeof v === 'string' && ISO_WITH_OFFSET.test(v)) ms = Date.parse(v);
        if (!Number.isFinite(ms) || Math.abs(ms) > MAX_EPOCH_MS) {
            throw new TypeError(`FarmerRegistry: ${id}의 createdAt을 해석할 수 없습니다`);
        }
        return ms;
    }

    /**
     * @typedef {Object} FarmerEntry
     * @property {string} id
     * @property {'applicant' | 'producer'} basis
     * @property {string[]} keys 현재 키가 [0], 별칭 키가 뒤
     * @property {string[]} names 정규화한 현재 이름·별칭 이름
     * @property {'개인' | '법인' | null} applicantType
     * @property {number} createdMs
     */

    /** @param {unknown} list @returns {FarmerEntry[]} */
    function readFarmers(list) {
        if (!Array.isArray(list)) throw new TypeError('FarmerRegistry: farmers는 배열이어야 합니다');
        const F = farmerId();
        const seen = new Set();
        return list.map((f, i) => {
            if (!f || typeof f !== 'object') throw new TypeError(`FarmerRegistry: farmers[${i}]가 객체가 아닙니다`);
            if (!F.isValidFarmerId(f.id)) throw new TypeError(`FarmerRegistry: farmers[${i}].id 형식 오류`);
            // 같은 ID 두 건은 ID 충돌 격리(§3.5) 대상이다 — 1c가 정할 때까지 하나로 합치지 않는다
            if (seen.has(f.id)) throw new TypeError(`FarmerRegistry: ${f.id}가 두 번 있습니다`);
            seen.add(f.id);
            if (!BASES.includes(f.basis)) throw new TypeError(`FarmerRegistry: ${f.id}의 basis 오류`);
            if (f.mergedInto !== undefined && f.mergedInto !== null) {
                throw new TypeError(`FarmerRegistry: ${f.id}에 mergedInto가 있습니다 — 1단계는 병합을 해석하지 않습니다`);
            }
            if (f.aliases !== undefined && !Array.isArray(f.aliases)) {
                throw new TypeError(`FarmerRegistry: ${f.id}의 aliases가 배열이 아닙니다`);
            }
            const people = [{ name: f.name, phoneDigits: f.phoneDigits }, ...(f.aliases || [])];
            const keys = [];
            const names = [];
            for (const p of people) {
                if (!p || typeof p !== 'object') throw new TypeError(`FarmerRegistry: ${f.id}의 별칭 형식 오류`);
                const name = F.normalizeName(p.name);
                const key = f.basis === 'producer' ? name : F.applicantKey(p.name, p.phoneDigits);
                if (key) keys.push(key);
                if (name) names.push(name);
            }
            if (keys.length === 0) throw new TypeError(`FarmerRegistry: ${f.id}에서 키를 만들 수 없습니다`);
            return {
                id: f.id,
                basis: f.basis,
                keys,
                names,
                applicantType: normalizeApplicantType(f.applicantType),
                createdMs: createdAtMs(f.createdAt, f.id)
            };
        });
    }

    /**
     * 입력 순서와 무관하게 같은 순서 — createdAt이 이른 것, 같으면 ID 사전순
     * @param {FarmerEntry} a @param {FarmerEntry} b
     */
    function byAge(a, b) {
        if (a.createdMs !== b.createdMs) return a.createdMs - b.createdMs;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    }

    /** @param {unknown} link */
    function readLink(link) {
        const l = /** @type {any} */ (link);
        if (!l || typeof l !== 'object' || !BASES.includes(l.basis) || typeof l.autoReuse !== 'boolean'
            || !(l.key === null || (typeof l.key === 'string' && l.key !== ''))) {
            throw new TypeError('FarmerRegistry: link는 FarmerId.resolveFarmerLink 결과여야 합니다');
        }
        // resolveFarmerLink가 만들 수 없는 조합은 받지 않는다 — 생산자는 키가 있고 자동 재사용이 없다
        const consistent = l.basis === 'applicant' ? l.autoReuse === (l.key !== null) : (!l.autoReuse && l.key !== null);
        if (!consistent) throw new TypeError('FarmerRegistry: link의 basis·key·autoReuse 조합이 맞지 않습니다');
        return /** @type {{ basis: 'applicant' | 'producer', key: string | null, autoReuse: boolean }} */ (l);
    }

    /**
     * @typedef {Object} Candidate
     * @property {string} id
     * @property {'key' | 'alias' | 'name'} match
     * @property {'same' | 'different' | 'unknown' | null} applicantType 생산자 기준이면 null
     */

    /**
     * @typedef {Object} LinkDecision
     * @property {'reuse' | 'new' | 'keep'} action
     * @property {string | null} farmerId reuse면 고른 ID, keep이면 기존 ID, new면 null(새 ID는 호출자가 만든다)
     * @property {boolean} needsReview
     * @property {string} reason
     * @property {Candidate[]} candidates
     * @property {string[]} duplicates 같은 basis·키로 재사용 가능한 농가가 2건 이상일 때 전부(§3.6.5 보고)
     */

    /**
     * 계획서 §3.6.3 결과 표를 판정한다.
     * @param {unknown} link FarmerId.resolveFarmerLink 결과
     * @param {unknown} applicantType 레코드의 신청인 구분(개인·법인·빈 값)
     * @param {unknown} farmers 농가 마스터 레코드 배열
     * @param {{ mode: 'form' | 'import', existingFarmerId?: string }} opts
     * @returns {LinkDecision}
     */
    function decideFarmerLink(link, applicantType, farmers, opts) {
        const l = readLink(link);
        const type = normalizeApplicantType(applicantType);
        const mode = opts && opts.mode;
        if (!MODES.includes(/** @type {string} */ (mode))) {
            throw new TypeError("FarmerRegistry: opts.mode는 'form' 또는 'import'여야 합니다");
        }
        const existing = opts.existingFarmerId;
        if (existing !== undefined && !farmerId().isValidFarmerId(existing)) {
            throw new TypeError('FarmerRegistry: existingFarmerId 형식 오류');
        }
        const pool = readFarmers(farmers).filter((f) => f.basis === l.basis).sort(byAge);

        const decision = decide(l, type, pool, mode);
        if (existing === undefined) return decision;
        // 이미 붙은 ID는 바꾸지 않는다. 판정이 다르면 직원 확인만 요청한다(§3.6.3 5항)
        return {
            ...decision,
            action: 'keep',
            farmerId: existing,
            needsReview: decision.farmerId !== existing
        };
    }

    /**
     * @param {{ basis: 'applicant' | 'producer', key: string | null, autoReuse: boolean }} l
     * @param {'개인' | '법인' | null} type
     * @param {FarmerEntry[]} pool 같은 basis, byAge 정렬
     * @param {string} mode
     * @returns {LinkDecision}
     */
    function decide(l, type, pool, mode) {
        /** @param {FarmerEntry} f @returns {Candidate['applicantType']} */
        const typeMatch = (f) => {
            if (l.basis !== 'applicant') return null;
            if (f.applicantType === null || type === null) return f.applicantType === type ? 'same' : 'unknown';
            return f.applicantType === type ? 'same' : 'different';
        };
        /**
         * @param {LinkDecision['action']} action @param {string} reason @param {boolean} needsReview
         * @param {Candidate[]} candidates @param {string | null} [farmerId] @param {string[]} [duplicates]
         * @returns {LinkDecision}
         */
        const result = (action, reason, needsReview, candidates, farmerId = null, duplicates = []) =>
            ({ action, farmerId, needsReview, reason, candidates, duplicates });

        if (l.key === null) return result('new', 'no-key', true, []);

        const exact = pool.filter((f) => f.keys.includes(/** @type {string} */ (l.key)));
        const asCandidate = (f) => ({
            id: f.id,
            match: /** @type {Candidate['match']} */ (f.keys[0] === l.key ? 'key' : 'alias'),
            applicantType: typeMatch(f)
        });

        if (exact.length > 0) {
            const candidates = exact.map(asCandidate);
            if (!l.autoReuse) return result('new', 'producer-name', true, candidates);
            const usable = exact.filter((f) => typeMatch(f) === 'same');
            if (usable.length === 0) {
                const different = candidates.some((c) => c.applicantType === 'different');
                return result('new', different ? 'applicant-type-mismatch' : 'applicant-type-unknown', true, candidates);
            }
            const duplicates = usable.length > 1 ? usable.map((f) => f.id) : [];
            if (usable.length === 1) return result('reuse', 'exact', false, candidates, usable[0].id);
            // 가져오기는 화면 선택이 없어 정확 일치 1건만 자동으로 쓴다(§3.6.3 6항)
            if (mode === 'import') return result('new', 'exact-multiple', true, candidates, null, duplicates);
            return result('reuse', 'exact-multiple', false, candidates, usable[0].id, duplicates);
        }

        if (l.basis === 'applicant') {
            const name = l.key.slice(0, l.key.lastIndexOf('|'));
            const sameName = pool.filter((f) => f.names.includes(name));
            if (sameName.length > 0) {
                return result('new', 'name-only', true,
                    sameName.map((f) => ({ id: f.id, match: /** @type {'name'} */ ('name'), applicantType: typeMatch(f) })));
            }
        }
        return result('new', 'no-match', false, []);
    }

    /**
     * 직원이 후보를 고른 뒤 그 농가에 새 이름·번호를 별칭으로 더한다. 현재 값은 바꾸지 않는다(§3.6.3 5항).
     * 이미 같은 키가 있으면 그대로 돌려준다. 입력 객체는 바꾸지 않는다.
     * @param {any} farmer 농가 마스터 레코드
     * @param {unknown} name
     * @param {unknown} phone
     * @param {string | null} [until]
     */
    function addAlias(farmer, name, phone, until) {
        if (until !== undefined && until !== null && typeof until !== 'string') {
            throw new TypeError('FarmerRegistry: until은 문자열 또는 null이어야 합니다');
        }
        const [entry] = readFarmers([farmer]);
        const F = farmerId();
        const key = entry.basis === 'producer' ? F.normalizeName(name) : F.applicantKey(name, phone);
        if (!key) throw new TypeError('FarmerRegistry: 별칭으로 쓸 이름·번호가 없습니다');
        if (entry.keys.includes(key)) return farmer;
        const alias = {
            name: F.normalizeName(name),
            phoneDigits: entry.basis === 'producer' ? '' : F.normalizePhone(phone),
            until: until === undefined ? null : until
        };
        return { ...farmer, aliases: [...(farmer.aliases || []), alias] };
    }

    /**
     * 같은 basis·같은 현재 키의 농가가 2건 이상인 묶음(§3.6.5 「중복 농가 후보」). 병합하지 않는다.
     * @param {unknown} farmers
     * @returns {string[][]} 묶음마다 byAge 순 ID. 묶음끼리는 첫 ID 순
     */
    function findDuplicateFarmers(farmers) {
        /** @type {Map<string, FarmerEntry[]>} */
        const groups = new Map();
        for (const f of readFarmers(farmers)) {
            const k = `${f.basis}\u0000${f.keys[0]}`;
            const g = groups.get(k);
            if (g) g.push(f); else groups.set(k, [f]);
        }
        return [...groups.values()]
            .filter((g) => g.length > 1)
            .map((g) => g.sort(byAge))
            .sort((a, b) => byAge(a[0], b[0]))
            .map((g) => g.map((f) => f.id));
    }

    window.FarmerRegistry = { decideFarmerLink, addAlias, findDuplicateFarmers };
})();
