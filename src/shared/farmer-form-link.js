// @ts-check
/**
 * 폼 저장 경로와 FarmerLink 사이의 접착층 — 기기 ID, 병합 쓰기 저장소, 「키 불변이면 호출 안 함」, 예외 차단.
 * 저장은 어떤 경우에도 막지 않는다(소유자, 2026-12-10). 경고에는 사유와 레코드 id만 쓴다.
 * 결정과 이유: docs-internal/ai-pm/SAMPL-1-190/SAMPL-1-190-plan.md
 * @global window.FarmerFormLink
 */
(function () {
    'use strict';

    const DEVICE_KEY = 'farmerDeviceId';
    const DEVICE_PATTERN = /^DV-[0-9a-f]{32}$/;
    const FARMER_FIELDS = ['farmerId', 'farmerBasis', 'farmerReview', 'farmerUnlinked', 'farmerExcluded'];
    const NOTICE_REASONS = ['master-corrupt', 'master-unreadable', 'storage-write-failed', 'link-error'];
    const NOTICE = '농가 ID를 연결하지 못했습니다 — 접수는 저장됩니다. 농가 목록 점검이 필요합니다.';
    // 후보 화면을 띄우는 사유(SAMPL-1-193 §0) — new는 후보 1건 이상, reuse는 사유별 최소 화면 후보 수
    const MODAL_REASONS = ['name-only', 'producer-name', 'applicant-type-mismatch'];
    const REUSE_MODAL_MIN = /** @type {Record<string, number>} */ ({ 'applicant-type-unknown': 1, 'exact-multiple': 2 });
    const NOTICES = {
        uiFailed: '후보 화면을 열지 못해 새 농가로 저장했습니다 — 확인 필요 표시가 남습니다.',
        uiFailedReuse: '후보 화면을 열지 못해 자동 연결된 농가로 저장했습니다 — 확인 필요 표시가 남습니다.',
        candidateMissing: '고른 농가를 찾지 못해 새 농가로 저장했습니다 — 확인 필요 표시가 남습니다.',
        candidateMissingReuse: '고른 농가를 찾지 못해 자동 연결된 농가로 저장했습니다 — 확인 필요 표시가 남습니다.',
        choiceStale: '고른 뒤 입력 정보가 바뀌어 선택을 쓰지 않았습니다 — 자동 판정대로 저장했고 확인 필요 표시가 남습니다.',
        aliasFailed: '선택한 농가에 묶어 저장했습니다 — 새 번호는 기록하지 못했습니다.',
        saveFailed: '저장 공간이 부족해 접수를 저장하지 못했습니다.',
        saveFailedOther: '접수를 저장하지 못했습니다.'
    };

    /** @type {string | null} localStorage에 못 쓸 때 이 창에서만 쓰는 값 */
    let sessionDeviceId = null;

    /** @param {(n: number) => ArrayLike<number>} [randomBytes] */
    function newDeviceId(randomBytes) {
        const bytes = randomBytes ? randomBytes(16) : globalThis.crypto.getRandomValues(new Uint8Array(16));
        return 'DV-' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }

    /**
     * 비식별 무작위 기기 ID. 없거나 형식이 틀리면 한 번 만들어 보관한다.
     * @param {Storage} [storage] @param {(n: number) => ArrayLike<number>} [randomBytes]
     */
    function getDeviceId(storage, randomBytes) {
        const s = storage || globalThis.localStorage;
        try {
            const saved = s.getItem(DEVICE_KEY);
            if (saved && DEVICE_PATTERN.test(saved)) return saved;
            const id = newDeviceId(randomBytes);
            s.setItem(DEVICE_KEY, id);
            return id;
        } catch (e) {
            if (!sessionDeviceId) sessionDeviceId = newDeviceId(randomBytes);
            return sessionDeviceId;
        }
    }

    /** @param {string} message @returns {Error} 저장소 쓰기 실패가 아니라 합칠 수 없음 — FarmerLink가 미연결로 처리 */
    function conflict(message) {
        const e = new Error(message);
        e.name = window.FarmerLink.MASTER_CONFLICT;
        return e;
    }

    /** @param {unknown} v @returns {number} 못 읽으면 NaN */
    function timeOf(v) {
        try { return window.FarmerId.entryTimeMs(v); } catch (e) { return NaN; }
    }

    /**
     * 같은 ID의 두 농가를 합친다(§1.8). aliases·updatedAt 말고 다르면 던진다. 입력은 바꾸지 않는다.
     * @param {any} latest 다시 읽은 것 @param {any} incoming 쓰려는 것
     */
    function mergeFarmer(latest, incoming) {
        const F = window.FarmerId;
        const keys = new Set([...Object.keys(latest), ...Object.keys(incoming)]);
        for (const k of keys) {
            if (k === 'aliases' || k === 'updatedAt') continue;
            if (JSON.stringify(latest[k]) !== JSON.stringify(incoming[k])) {
                throw conflict('FarmerFormLink: 같은 농가 ID가 다른 내용으로 이미 있습니다');
            }
        }
        const keyOf = (/** @type {any} */ a) => {
            const key = !a || typeof a !== 'object' ? null
                : latest.basis === 'producer' ? F.normalizeName(a.name) || null
                    : F.applicantKey(F.normalizeName(a.name), F.normalizePhone(a.phoneDigits));
            if (!key) throw conflict('FarmerFormLink: 키를 만들 수 없는 별칭');
            return key;
        };
        const a = latest.aliases === undefined ? [] : latest.aliases;
        const b = incoming.aliases === undefined ? [] : incoming.aliases;
        if (!Array.isArray(a) || !Array.isArray(b)) throw conflict('FarmerFormLink: aliases가 배열이 아닙니다');
        const seen = new Set(a.map(keyOf));
        const aliases = a.slice();
        for (const x of b) {
            const k = keyOf(x);
            if (!seen.has(k)) { seen.add(k); aliases.push(x); }
        }
        const out = { ...latest };
        if (latest.aliases !== undefined || incoming.aliases !== undefined) out.aliases = aliases;
        const tl = timeOf(latest.updatedAt);
        const ti = timeOf(incoming.updatedAt);
        // 둘 다 못 읽으면 latest 그대로(없으면 없음). 하나만 읽히면 그 값
        if (!Number.isNaN(ti) && (Number.isNaN(tl) || ti > tl)) out.updatedAt = incoming.updatedAt;
        return out;
    }

    /**
     * 쓰는 순간 다시 읽어 없는 ID를 붙이고, 같은 ID는 별칭 합집합만 허용한다(§1.8) — 마스터는 추가 전용이라
     * 다른 창이 그사이 더한 농가·별칭을 지우지 않는다. 합칠 수 없으면 MASTER_CONFLICT로 던진다(저장소 무변경).
     * @param {Storage} [storage] @param {string} [key]
     */
    function createMergingStore(storage, key) {
        const FL = window.FarmerLink;
        if (!FL) throw new Error('FarmerFormLink: farmer-link.js가 먼저 로드돼야 합니다');
        const k = key || FL.MASTER_KEY;
        const base = FL.createLocalStorageStore(storage, k);
        return {
            read: base.read,
            /** @param {any[]} farmers */
            write(farmers) {
                let latest;
                try {
                    latest = base.read();
                    // T1이 최초 읽기에 쓰는 검증을 재읽기에도 건다 — 그 사이 손상됐으면 덧붙이지 않고 던진다
                    window.FarmerRegistry.findDuplicateFarmers(latest);
                } catch (e) {
                    throw conflict('FarmerFormLink: 다시 읽은 농가 마스터가 손상됐습니다');
                }
                const index = new Map(latest.map((/** @type {any} */ f, /** @type {number} */ i) => [f.id, i]));
                const merged = latest.slice();
                for (const f of farmers) {
                    const i = index.get(f.id);
                    if (i === undefined) {
                        index.set(f.id, merged.length);
                        merged.push(f);
                    } else if (JSON.stringify(merged[i]) !== JSON.stringify(f)) {
                        merged[i] = mergeFarmer(merged[i], f);
                    }
                }
                try {
                    window.FarmerRegistry.findDuplicateFarmers(merged);
                } catch (e) {
                    throw conflict('FarmerFormLink: 합친 농가 마스터가 검증을 통과하지 못했습니다');
                }
                base.write(merged);
            }
        };
    }

    /** @param {any} r @param {string} sampleType */
    function linkSignature(r, sampleType) {
        const link = window.FarmerId.resolveFarmerLink(r, sampleType);
        const t = r.applicantType === undefined || r.applicantType === null ? '' : String(r.applicantType);
        return `${link.basis}\u0000${link.key}\u0000${t}`;
    }

    /** @param {any[]} oldLogs @param {any[]} newLogs @param {string} sampleType */
    function keysUnchanged(oldLogs, newLogs, sampleType) {
        const sigs = new Set([...oldLogs, ...newLogs].map((r) => linkSignature(r, sampleType)));
        return sigs.size === 1;
    }

    /** @param {any} r */
    function farmerState(r) {
        /** @type {Record<string, unknown>} */ const out = {};
        for (const f of FARMER_FIELDS) if (r[f] !== undefined) out[f] = r[f];
        return out;
    }

    /**
     * @typedef {{ sampleType: string, year: number, now?: number, device?: string,
     *   store?: { read: () => unknown, write: (f: object[]) => void },
     *   logger?: { warn: (...a: unknown[]) => void } }} SaveContext
     * @typedef {{ records: any[], status: string, reason: string, notice: string | null }} SaveResult
     */

    /**
     * 저장 직전에 부른다. 반환 records를 저장한다(입력 배열은 바꾸지 않는다).
     * @param {any[]} newLogs 이번에 저장할 그룹 전체 @param {any[]} oldLogs 수정 전 레코드(신규면 빈 배열)
     * @param {SaveContext} ctx
     * @returns {SaveResult}
     */
    function prepareForSave(newLogs, oldLogs, ctx) {
        const { records, status, reason, notice } = linkForSave(newLogs, oldLogs, ctx, null);
        return { records, status, reason, notice };
    }

    /**
     * prepareForSave 본체. choice가 있으면 T1에 넘기고 created·alias까지 돌려준다.
     * @param {any[]} newLogs @param {any[]} oldLogs @param {SaveContext} ctx @param {any} choice
     * @returns {SaveResult & { created: boolean, alias?: string, farmerId: string | null }}
     */
    function linkForSave(newLogs, oldLogs, ctx, choice) {
        const logger = ctx.logger || window.logger || console;
        const logIds = newLogs.map((r) => r && r.id);
        try {
            if (oldLogs.length > 0 && keysUnchanged(oldLogs, newLogs, ctx.sampleType)) {
                // 키가 그대로면 판정을 다시 하지 않는다 — 잔류농약 생산자처럼 부를 때마다 확인 필요가 붙는 경우가 있다.
                // 그룹 수정이 새로 만든 멤버(옛 레코드를 펼치지 않은 행)도 그룹의 상태를 받는다
                const states = new Set(oldLogs.map((r) => JSON.stringify(farmerState(r))));
                if (states.size !== 1) {
                    logger.warn('[FarmerFormLink] 그룹 농가 상태가 섞여 그대로 저장', { reason: 'farmer-state-mixed', logIds });
                    return { records: newLogs, status: 'kept', reason: 'farmer-state-mixed', notice: null, created: false,
                        farmerId: null };
                }
                const state = [...states][0];
                const records = newLogs.map((r) => {
                    const copy = { ...r };
                    for (const f of FARMER_FIELDS) delete copy[f];
                    return Object.assign(copy, JSON.parse(state));
                });
                return { records, status: 'kept', reason: 'keys-unchanged', notice: null, created: false, farmerId: null };
            }
            const res = window.FarmerLink.linkGroup(newLogs, {
                mode: 'form',
                sampleType: ctx.sampleType,
                year: ctx.year,
                device: ctx.device || getDeviceId(),
                store: ctx.store || createMergingStore(),
                now: ctx.now === undefined ? Date.now() : ctx.now,
                logger,
                ...(choice ? { choice } : {})
            });
            return { records: res.records, status: res.status, reason: res.reason,
                notice: NOTICE_REASONS.includes(res.reason) ? NOTICE : null, created: res.created,
                farmerId: res.farmerId, ...(res.alias ? { alias: res.alias } : {}) };
        } catch (e) {
            // 설정 오류(모듈 미로드·연도 오류 등)도 접수 저장은 막지 않는다
            logger.warn('[FarmerFormLink] 농가 연결 실패 — 그대로 저장', { reason: 'link-error', logIds,
                error: e instanceof Error ? e.name : typeof e });
            return { records: newLogs, status: 'error', reason: 'link-error', notice: NOTICE, created: false, farmerId: null };
        }
    }

    /**
     * 저장 결과로만 안내를 고른다(§3) — 결과에 없는 「새 농가」·「확인 필요」를 말하지 않는다.
     * @param {any} out linkForSave 결과 + uiFailed
     * @returns {{ message: string, type: 'warning' | 'success' } | null}
     */
    function noticeFor(out) {
        if (!out) return null;
        if (out.reason === 'candidate-missing') {
            return { message: out.created ? NOTICES.candidateMissing : NOTICES.candidateMissingReuse, type: 'warning' };
        }
        if (out.reason === 'choice-stale') return { message: NOTICES.choiceStale, type: 'warning' };
        if (NOTICE_REASONS.includes(out.reason)) return { message: NOTICE, type: 'warning' };
        if (out.uiFailed && out.status === 'linked') {
            return { message: out.created ? NOTICES.uiFailed : NOTICES.uiFailedReuse, type: 'warning' };
        }
        if (out.alias === 'failed') return { message: NOTICES.aliasFailed, type: 'warning' };
        if (out.reason === 'chosen') return { message: `선택한 농가(${out.farmerId})에 묶어 저장했습니다.`, type: 'success' };
        return null;
    }

    /**
     * 시료 로컬 저장 실패 안내(§1.7). 마스터 영수증으로만 정한다 — 선택 종류만 보고 「기록됨」을 말하지 않는다.
     * 공간 정리는 용량 초과일 때만 권한다(접근 차단 등은 정리로 풀리지 않는다).
     * @param {{ aliasAdded?: boolean, aliasFailed?: boolean } | null | undefined} receipt @param {boolean} [quota]
     */
    function saveFailureNotice(receipt, quota) {
        const r = receipt || {};
        const head = quota === true ? NOTICES.saveFailed : NOTICES.saveFailedOther;
        const fix = quota === true ? '공간을 정리한 뒤 다시 저장해 주세요' : '저장소 접근 상태를 확인한 뒤 다시 저장해 주세요';
        if (r.aliasAdded) return `${head} 고른 농가에 새 번호만 기록됐습니다 — ${fix}.`;
        if (r.aliasFailed) return `${head} 접수와 새 번호 모두 기록되지 않았습니다 — ${fix}(후보를 다시 고릅니다).`;
        return `${head} ${fix}.`;
    }

    /**
     * 한 번만 쓰는 확정 객체(§1.2). commit은 동기이며, 진입 즉시 소모된다 — 훅 예외·중단 뒤에도 다시 부를 수 없다.
     * @param {() => any} run 확정(마스터 쓰기는 여기서 처음) @param {{ uiFailed?: boolean }} [extra]
     */
    function makePrepared(run, extra = {}) {
        let state = 'prepared';
        return {
            get state() { return state; },
            /** @param {{ validate: () => any, apply: (records: any[]) => any }} hooks */
            commit(hooks) {
                if (state !== 'prepared') throw new Error('FarmerFormLink: 이미 commit한 Prepared입니다 — 처음부터 다시 저장하세요');
                state = 'consumed';
                const v = hooks.validate();
                if (!v || v.ok !== true) return { aborted: (v && v.reason) || 'invalid' };
                const out = { ...run(), uiFailed: !!extra.uiFailed };
                const applied = hooks.apply(out.records);
                const result = { ...out, notice: noticeFor(out) };
                const masterReceipt = { newFarmer: !!out.created, aliasAdded: out.alias === 'added',
                    aliasFailed: out.alias === 'failed' };
                return { result, masterReceipt, localSaved: !!(applied && applied.localSaved === true),
                    localQuota: !!(applied && applied.quota === true) };
            }
        };
    }

    /** @param {any[]} records 입력의 연결 확인 사유·후보 — 화면에는 쓰지 않는다 */
    function priorOf(records) {
        const confirm = window.FarmerLink.CONFIRM_REASONS;
        /** @type {Set<string>} */ const reasons = new Set();
        /** @type {Set<string>} */ const candidateIds = new Set();
        for (const r of records) {
            const v = r && r.farmerReview;
            if (!v || !Array.isArray(v.reasons)) continue;
            v.reasons.filter((/** @type {string} */ x) => confirm.includes(x)).forEach((/** @type {string} */ x) => reasons.add(x));
            if (Array.isArray(v.candidateIds)) v.candidateIds.forEach((/** @type {string} */ x) => candidateIds.add(x));
        }
        return { reasons: [...reasons], candidateIds: [...candidateIds] };
    }

    /**
     * 미리보기 결과가 후보 화면 조건(§0)이면 증거(§1.3), 아니면 null.
     * @param {any} preview @param {any[]} newLogs @param {string} sampleType
     */
    function evidenceOf(preview, newLogs, sampleType) {
        const d = preview && preview.decision;
        if (!d || preview.status !== 'linked') return null;
        const isNew = d.action === 'new' && preview.created && MODAL_REASONS.includes(d.reason) && d.candidateIds.length >= 1;
        // keep(기존 ID)은 결과 reason이 'keep'이라 판정 사유와 다르다 — 그것으로 거른다
        const isReuse = d.action === 'reuse' && !preview.created && preview.reason === d.reason
            && d.farmerId && d.candidateIds.length >= (REUSE_MODAL_MIN[d.reason] || Infinity);
        if (!isNew && !isReuse) return null;
        return {
            current: { reason: d.reason, action: d.action, autoId: isReuse ? d.farmerId : null,
                candidateIds: d.candidateIds.slice(), basis: d.basis, typeRelations: { ...d.typeRelations },
                signature: linkSignature(newLogs[0], sampleType) },
            prior: priorOf(newLogs)
        };
    }

    /**
     * 저장 준비(§1.2) — 미리보기와 후보 선택까지만. 마스터·시료를 쓰지 않는다.
     * 취소(「접수 화면으로 돌아가기」)면 null, 아니면 Prepared. reject하지 않는다.
     * @param {any[]} newLogs @param {any[]} oldLogs
     * @param {SaveContext & { pick?: (ev: any, c: any) => Promise<any>, document?: Document, returnFocus?: Element | null }} ctx
     */
    async function prepareInteractive(newLogs, oldLogs, ctx) {
        const plain = (/** @type {SaveContext} */ c) => makePrepared(() => linkForSave(newLogs, oldLogs, c, null));
        let store;
        let preview;
        let c = ctx;
        try {
            if (oldLogs.length > 0 && keysUnchanged(oldLogs, newLogs, ctx.sampleType)) return plain(ctx);
            store = ctx.store || createMergingStore();
            c = { ...ctx, store, device: ctx.device || getDeviceId(), now: ctx.now === undefined ? Date.now() : ctx.now };
            const dry = { read: () => store.read(), write: () => {} };
            preview = window.FarmerLink.linkGroup(newLogs, { mode: 'form', sampleType: c.sampleType, year: c.year,
                device: c.device, store: dry, now: c.now, logger: { warn: () => {} } });
        } catch (e) {
            return plain(c); // 미리보기 예외·모듈 부재 — 확정에서 T2 경로가 처리한다
        }
        const evidence = evidenceOf(preview, newLogs, c.sampleType);
        if (!evidence) return plain(c);
        const picked = await pickSafely(evidence, {
            basis: evidence.current.basis, sampleType: c.sampleType, readMaster: () => store.read(),
            document: ctx.document, returnFocus: ctx.returnFocus
        }, ctx.pick);
        if (picked.cancelled) return null;
        // 새 농가 미확인(옛 응답)도 「직원 결정 없음」이다 — 'new'는 버튼을 눌렀을 때만
        const kind = picked.choice === 'new' && picked.confirmed === true ? 'new'
            : picked.choice === 'new' || picked.choice === 'auto' ? 'auto' : 'farmer';
        const choice = { kind, confirmed: kind !== 'auto' && picked.confirmed === true, evidence,
            ...(kind === 'farmer' ? { farmerId: picked.choice } : {}) };
        return makePrepared(() => linkForSave(newLogs, oldLogs, c, choice), { uiFailed: picked.failed === true });
    }

    /** picker가 없거나 무엇을 던지거나 엉뚱한 값을 줘도 「직원 결정 없음(auto) + 실패」로 끝난다 */
    async function pickSafely(/** @type {any} */ evidence, /** @type {any} */ pctx, /** @type {any} */ pick) {
        const failed = { choice: 'auto', confirmed: false, failed: true };
        try {
            const fn = pick || (window.FarmerCandidatePicker && window.FarmerCandidatePicker.pick);
            if (typeof fn !== 'function') return failed;
            const r = await fn(evidence, pctx);
            if (r && r.cancelled === true) return { cancelled: true };
            const okChoice = r && (r.choice === 'new' || r.choice === 'auto' || evidence.current.candidateIds.includes(r.choice));
            return okChoice ? r : failed;
        } catch (e) {
            return failed;
        }
    }

    /**
     * Firestore set(merge)에서 지워야 할 farmer 필드. farmerId가 있는 레코드에서 사라진 정리 대상 필드만.
     * farmerId 없는 레코드는 아무것도 지우지 않는다 — 구버전·경계 전 저장이 클라우드의 ID를 지우지 않게.
     * @param {any} data @returns {string[]}
     */
    function cloudDeleteFields(data) {
        if (!data || typeof data !== 'object' || !data.farmerId) return [];
        return ['farmerReview', 'farmerUnlinked'].filter((k) => data[k] === undefined);
    }

    window.FarmerFormLink = { DEVICE_KEY, FARMER_FIELDS, NOTICE, NOTICES, MODAL_REASONS, REUSE_MODAL_MIN, getDeviceId, createMergingStore,
        keysUnchanged, prepareForSave, prepareInteractive, noticeFor, saveFailureNotice, cloudDeleteFields };
})();
