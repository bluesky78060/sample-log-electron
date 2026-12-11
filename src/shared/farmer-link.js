// @ts-check
/**
 * 농가 연결 서비스 — 레코드 묶음(그룹)에 농가 ID를 붙이고 로컬 농가 마스터에 새 농가를 더한다.
 * 규칙은 farmer-id.js(대상·연결 기준·생성)와 farmer-registry.js(재사용 판정)에 있고, 여기는 순서와 실패 처리만 한다.
 * 입력 레코드는 바꾸지 않고 새 객체를 돌려준다. 접수 저장을 막지 않는다 — 마스터가 깨졌거나 저장소가
 * 실패하면 미연결로 남기고 경고한다(소유자, 2026-12-10). 경고·로그에 이름·전화·연결 키를 쓰지 않는다.
 * 계약 원문: docs-internal/ai-pm/SAMPL-1-189/SAMPL-1-189-plan.md
 *
 * @global window.FarmerLink
 */
(function () {
    'use strict';

    const MASTER_KEY = 'farmers';
    const MODES = ['form', 'import'];
    // 접수일자는 시각 없는 달력 날짜(KST 업무일)다. parseExcelDate가 「2027-1-5」 꼴도 만든다
    const IMPORT_START_DATE = [2027, 1, 1];
    const DATE_PATTERN = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;

    function deps() {
        const F = window.FarmerId;
        const R = window.FarmerRegistry;
        if (!F || !R) throw new Error('FarmerLink: farmer-id.js·farmer-registry.js가 먼저 로드돼야 합니다');
        return { F, R };
    }

    /**
     * 가져온 행의 접수일자가 부여 대상인가(소유자, 2026-12-10 — 2027-01-01 이후만).
     * @param {unknown} date
     * @returns {'new' | 'before' | 'missing' | 'invalid'}
     */
    function classifyImportDate(date) {
        if (date === undefined || date === null || date === '') return 'missing';
        if (typeof date !== 'string') return 'invalid';
        const m = DATE_PATTERN.exec(date);
        if (!m) return 'invalid';
        const [y, mo, d] = [1, 2, 3].map((i) => Number(m[i]));
        const t = new Date(Date.UTC(2000, mo - 1, d));
        t.setUTCFullYear(y, mo - 1, d);
        if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return 'invalid';
        const [sy, sm, sd] = IMPORT_START_DATE;
        const cmp = y !== sy ? y - sy : mo !== sm ? mo - sm : d - sd;
        return cmp >= 0 ? 'new' : 'before';
    }

    /**
     * 기본 저장소 — localStorage 'farmers'에 마스터 배열을 JSON으로 둔다. 키가 없으면 빈 배열.
     * @param {Storage} [storage]
     * @param {string} [key]
     */
    function createLocalStorageStore(storage, key = MASTER_KEY) {
        const s = storage || globalThis.localStorage;
        if (!s || typeof s.getItem !== 'function' || typeof s.setItem !== 'function') {
            throw new TypeError('FarmerLink: localStorage를 쓸 수 없습니다');
        }
        return {
            read() {
                const raw = s.getItem(key);
                return raw === null ? [] : JSON.parse(raw);
            },
            /** @param {object[]} farmers */
            write(farmers) { s.setItem(key, JSON.stringify(farmers)); }
        };
    }

    /**
     * @typedef {{ read: () => unknown, write: (farmers: object[]) => void }} FarmerStore
     * @typedef {{ mode: 'form' | 'import', sampleType: string, year: number, device: string,
     *   store?: FarmerStore, now?: number, randomBytes?: (n: number) => ArrayLike<number>,
     *   logger?: { warn: (...args: unknown[]) => void } }} LinkOptions
     * @typedef {{ status: 'before' | 'skipped' | 'excluded' | 'linked' | 'unlinked', reason: string,
     *   farmerId: string | null, created: boolean, review: string[], records: object[] }} GroupResult
     */

    /** @param {unknown} opts */
    function readOptions(opts) {
        const o = /** @type {any} */ (opts);
        if (!o || typeof o !== 'object') throw new TypeError('FarmerLink: opts가 필요합니다');
        if (!MODES.includes(o.mode)) throw new TypeError("FarmerLink: opts.mode는 'form' 또는 'import'여야 합니다");
        if (typeof o.sampleType !== 'string' || o.sampleType.trim() === '') {
            throw new TypeError('FarmerLink: opts.sampleType이 필요합니다');
        }
        if (!Number.isSafeInteger(o.year) || o.year < 1) throw new TypeError('FarmerLink: opts.year는 양의 정수여야 합니다');
        if (typeof o.device !== 'string' || o.device.trim() === '') throw new TypeError('FarmerLink: opts.device가 필요합니다');
        const now = o.now === undefined ? Date.now() : o.now;
        if (!Number.isFinite(now)) throw new TypeError('FarmerLink: opts.now는 유한한 epoch ms여야 합니다');
        const store = o.store === undefined ? createLocalStorageStore() : o.store;
        if (!store || typeof store.read !== 'function' || typeof store.write !== 'function') {
            throw new TypeError('FarmerLink: opts.store는 read·write 함수를 가져야 합니다');
        }
        if (o.randomBytes !== undefined && typeof o.randomBytes !== 'function') {
            throw new TypeError('FarmerLink: opts.randomBytes는 함수여야 합니다');
        }
        const logger = o.logger === undefined ? (window.logger || console) : o.logger;
        if (!logger || typeof logger.warn !== 'function') throw new TypeError('FarmerLink: opts.logger.warn이 필요합니다');
        return { mode: o.mode, sampleType: o.sampleType, year: o.year, device: o.device, now, store,
            randomBytes: o.randomBytes, logger };
    }

    /** @param {unknown} records @param {number} g @returns {any[]} */
    function readGroup(records, g) {
        if (!Array.isArray(records) || records.length === 0) {
            throw new TypeError(`FarmerLink: groups[${g}]는 레코드가 1건 이상인 배열이어야 합니다`);
        }
        for (let i = 0; i < records.length; i++) {
            const r = records[i];
            if (!r || typeof r !== 'object') throw new TypeError(`FarmerLink: groups[${g}][${i}]가 객체가 아닙니다`);
            if (!((typeof r.id === 'string' && r.id !== '') || Number.isFinite(r.id))) {
                throw new TypeError(`FarmerLink: groups[${g}][${i}].id가 없습니다`);
            }
        }
        return records;
    }

    /** @param {unknown} v @returns {'개인' | '법인' | null | undefined} undefined = 허용 밖 값 */
    function recordApplicantType(v) {
        if (v === undefined || v === null || v === '') return null;
        return v === '개인' || v === '법인' ? v : undefined;
    }

    /**
     * 그룹마다 순서대로 처리한다. 마스터는 한 번 읽고, 이 호출에서 만든 농가는 뒤 그룹이 다시 쓴다.
     * @param {unknown} groups 레코드 배열의 배열
     * @param {LinkOptions} opts
     * @returns {GroupResult[]}
     */
    function linkGroups(groups, opts) {
        const o = readOptions(opts);
        if (!Array.isArray(groups)) throw new TypeError('FarmerLink: groups는 배열이어야 합니다');
        const list = [];
        for (let g = 0; g < groups.length; g++) list.push(readGroup(groups[g], g));
        const { F, R } = deps();
        const batch = { master: /** @type {any[] | null} */ (null), problem: '', loaded: false,
            /** @type {Map<string, string[]>} 이 호출에서 만든 농가 → 만들 때의 확인 사유 */ created: new Map() };
        return list.map((records) => linkOne(records, o, batch, F, R));
    }

    /** @param {unknown} records @param {LinkOptions} opts @returns {GroupResult} */
    function linkGroup(records, opts) {
        return linkGroups([records], opts)[0];
    }

    /** @param {any} batch @param {any} o @param {any} R */
    function loadMaster(batch, o, R) {
        if (batch.loaded) return;
        batch.loaded = true;
        let master;
        try {
            master = o.store.read();
        } catch (e) {
            batch.problem = 'master-unreadable';
            return;
        }
        try {
            R.findDuplicateFarmers(master); // registry의 마스터 검사를 그대로 쓴다
        } catch (e) {
            if (!(e instanceof TypeError)) throw e;
            batch.problem = 'master-corrupt';
            return;
        }
        batch.master = /** @type {any[]} */ (master).slice();
    }

    /**
     * @param {any[]} records @param {any} o @param {any} batch @param {any} F @param {any} R
     * @returns {GroupResult}
     */
    function linkOne(records, o, batch, F, R) {
        const ids = records.map((r) => r.id);
        /** @param {string} reason @param {string[]} review */
        const skip = (reason, review) => {
            o.logger.warn('[FarmerLink] 농가 연결 건너뜀', { reason, logIds: ids });
            return { status: /** @type {'skipped'} */ ('skipped'), reason, farmerId: null, created: false, review, records };
        };
        /** @param {object} fields @param {string[]} [drop] */
        const patch = (fields, drop = []) => records.map((r) => {
            const copy = { ...r, ...fields };
            for (const k of drop) delete copy[k];
            return copy;
        });
        /** @param {string} reason @param {boolean} warn */
        const unlinked = (reason, warn) => {
            if (warn) o.logger.warn('[FarmerLink] 미연결로 저장', { reason, logIds: ids });
            return { status: /** @type {'unlinked'} */ ('unlinked'), reason, farmerId: null, created: false,
                review: [reason], records: patch({ farmerUnlinked: { reason } }, ['farmerId', 'farmerBasis', 'farmerReview']) };
        };

        const eras = new Set(records.map((r) => F.classifyEntryEra(r.createdAt)));
        if (eras.has('invalid')) return skip('created-at-invalid', ['created-at-invalid']);
        if (eras.size > 1) return skip('group-era-mixed', ['group-era-mixed']);
        if (eras.has('before')) {
            return { status: 'before', reason: 'before', farmerId: null, created: false, review: [], records };
        }

        const excluded = records.find((r) => r.farmerExcluded !== undefined);
        if (excluded) {
            const reason = excluded.farmerExcluded && excluded.farmerExcluded.reason;
            if (typeof reason !== 'string' || reason === '') return skip('group-excluded-invalid', ['group-excluded-invalid']);
            // 가져올 때 한 번 정한 제외는 수정으로 뒤집지 않는다
            return { status: 'excluded', reason, farmerId: null, created: false, review: [], records };
        }
        const existingIds = new Set(records.map((r) => r.farmerId).filter((v) => v !== undefined && v !== null && v !== ''));
        const existing = existingIds.size === 1 ? [...existingIds][0] : undefined;
        if (existingIds.size > 1 || (existing !== undefined && !F.isValidFarmerId(existing))) {
            return skip('group-farmer-id-conflict', ['group-farmer-id-conflict']);
        }

        if (o.mode === 'import' && existing === undefined) {
            const order = /** @type {const} */ (['invalid', 'missing', 'before']);
            const kinds = records.map((r) => classifyImportDate(r.date));
            const worst = order.find((k) => kinds.includes(k));
            if (worst) {
                const reason = `import-date-${worst}`;
                const review = worst === 'before' ? [] : [reason];
                const fields = { farmerExcluded: { reason }, ...(review.length ? { farmerReview: { reasons: review, candidateIds: [] } } : {}) };
                return { status: 'excluded', reason, farmerId: null, created: false, review,
                    records: patch(fields, ['farmerUnlinked']) };
            }
        }

        // 가져오기의 개인/법인은 실제 자료가 아니라 '개인'으로 박아 넣은 값이다 — 모름으로 본다(소유자, 2026-12-10)
        const types = records.map((r) => (o.mode === 'import' ? null : recordApplicantType(r.applicantType)));
        if (types.includes(undefined)) return unlinked('applicant-type-invalid', true);
        const links = records.map((r) => F.resolveFarmerLink(r, o.sampleType));
        const sig = (/** @type {any} */ l, /** @type {any} */ t) => `${l.basis}\u0000${l.key}\u0000${t}`;
        if (new Set(links.map((l, i) => sig(l, types[i]))).size > 1) return unlinked('group-link-mixed', true);
        const link = links[0];
        const type = types[0];

        loadMaster(batch, o, R);
        if (batch.problem) {
            if (existing === undefined) return unlinked(batch.problem, true);
            // 이미 붙은 ID는 지우지 않는다 — 비교만 못 했다고 알린다
            o.logger.warn('[FarmerLink] 마스터를 쓸 수 없어 기존 ID 유지', { reason: batch.problem, logIds: ids });
            return { status: 'linked', reason: batch.problem, farmerId: existing, created: false,
                review: [batch.problem], records };
        }

        const decision = R.decideFarmerLink(link, type, batch.master, {
            mode: o.mode, ...(existing !== undefined ? { existingFarmerId: existing } : {})
        });
        /** @type {string[]} */
        let review = decision.needsReview ? [decision.reason] : [];
        let farmerId = decision.farmerId;
        let created = false;

        if (decision.action === 'new') {
            if (link.key === null) return unlinked('no-key', false);
            const taken = new Set(batch.master.map((/** @type {any} */ f) => f.id));
            try {
                farmerId = F.generateUniqueFarmerId((/** @type {string} */ id) => taken.has(id),
                    o.randomBytes ? { randomBytes: o.randomBytes } : undefined);
            } catch (e) {
                return unlinked('id-generation-failed', true);
            }
            const entry = newMasterEntry(farmerId, link, type, records[0], o, F);
            try {
                o.store.write([...batch.master, entry]);
            } catch (e) {
                return unlinked('storage-write-failed', true);
            }
            batch.master.push(entry);
            batch.created.set(farmerId, review);
            created = true;
        } else if (decision.action === 'reuse' && batch.created.has(farmerId)) {
            // 이 호출에서 만든 농가를 다시 쓰면 만들 때의 확인 사유를 물려받는다 — 행 순서와 무관하게 같아진다
            review = [...new Set([...batch.created.get(farmerId), ...review])];
        }

        const fields = { farmerId, farmerBasis: link.basis };
        const reviewField = review.length
            ? { farmerReview: { reasons: review, candidateIds: decision.candidates.map((/** @type {any} */ c) => c.id) } }
            : {};
        return {
            status: 'linked', reason: decision.reason, farmerId, created, review,
            records: patch({ ...fields, ...reviewField }, ['farmerUnlinked', ...(review.length ? [] : ['farmerReview'])])
        };
    }

    /** @param {string} id @param {any} link @param {any} type @param {any} first @param {any} o @param {any} F */
    function newMasterEntry(id, link, type, first, o, F) {
        const producer = link.basis === 'producer';
        const at = new Date(o.now).toISOString();
        return {
            id,
            basis: link.basis,
            name: producer ? link.key : F.normalizeName(first.name),
            phoneDigits: producer ? '' : F.normalizePhone(first.phoneNumber),
            applicantType: producer ? null : type,
            address: String((producer ? first.producerAddress : first.address) || ''),
            aliases: [],
            mergedInto: null,
            createdAt: at,
            updatedAt: at,
            createdBy: { device: o.device, sampleType: o.sampleType, year: o.year, logId: first.id }
        };
    }

    window.FarmerLink = { MASTER_KEY, linkGroup, linkGroups, classifyImportDate, createLocalStorageStore };
})();
