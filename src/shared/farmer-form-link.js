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

    /**
     * 쓰는 순간 다시 읽어 없는 ID만 붙인다 — 마스터는 추가 전용이라 다른 창이 그사이 더한 농가를 지우지 않는다.
     * 같은 ID가 다른 내용으로 있으면 던진다(저장소 무변경 → FarmerLink가 미연결로 처리).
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
                const latest = base.read();
                // T1이 최초 읽기에 쓰는 검증을 재읽기에도 건다 — 그 사이 손상됐으면 덧붙이지 않고 던진다
                window.FarmerRegistry.findDuplicateFarmers(latest);
                const byId = new Map(latest.map((f) => [f && f.id, JSON.stringify(f)]));
                const merged = latest.slice();
                for (const f of farmers) {
                    const prev = byId.get(f.id);
                    if (prev === undefined) {
                        merged.push(f);
                        byId.set(f.id, JSON.stringify(f));
                    } else if (prev !== JSON.stringify(f)) {
                        throw new Error('FarmerFormLink: 같은 농가 ID가 다른 내용으로 이미 있습니다');
                    }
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
        const logger = ctx.logger || window.logger || console;
        const logIds = newLogs.map((r) => r && r.id);
        try {
            if (oldLogs.length > 0 && keysUnchanged(oldLogs, newLogs, ctx.sampleType)) {
                // 키가 그대로면 판정을 다시 하지 않는다 — 잔류농약 생산자처럼 부를 때마다 확인 필요가 붙는 경우가 있다.
                // 그룹 수정이 새로 만든 멤버(옛 레코드를 펼치지 않은 행)도 그룹의 상태를 받는다
                const states = new Set(oldLogs.map((r) => JSON.stringify(farmerState(r))));
                if (states.size !== 1) {
                    logger.warn('[FarmerFormLink] 그룹 농가 상태가 섞여 그대로 저장', { reason: 'farmer-state-mixed', logIds });
                    return { records: newLogs, status: 'kept', reason: 'farmer-state-mixed', notice: null };
                }
                const state = [...states][0];
                const records = newLogs.map((r) => {
                    const copy = { ...r };
                    for (const f of FARMER_FIELDS) delete copy[f];
                    return Object.assign(copy, JSON.parse(state));
                });
                return { records, status: 'kept', reason: 'keys-unchanged', notice: null };
            }
            const res = window.FarmerLink.linkGroup(newLogs, {
                mode: 'form',
                sampleType: ctx.sampleType,
                year: ctx.year,
                device: ctx.device || getDeviceId(),
                store: ctx.store || createMergingStore(),
                now: ctx.now === undefined ? Date.now() : ctx.now,
                logger
            });
            return { records: res.records, status: res.status, reason: res.reason,
                notice: NOTICE_REASONS.includes(res.reason) ? NOTICE : null };
        } catch (e) {
            // 설정 오류(모듈 미로드·연도 오류 등)도 접수 저장은 막지 않는다
            logger.warn('[FarmerFormLink] 농가 연결 실패 — 그대로 저장', { reason: 'link-error', logIds,
                error: e instanceof Error ? e.name : typeof e });
            return { records: newLogs, status: 'error', reason: 'link-error', notice: NOTICE };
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

    window.FarmerFormLink = { DEVICE_KEY, FARMER_FIELDS, NOTICE, getDeviceId, createMergingStore,
        keysUnchanged, prepareForSave, cloudDeleteFields };
})();
