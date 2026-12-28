// @ts-check
/**
 * 연도 대장 쓰기 직전의 3자 병합 (SAMPL-1-217).
 * 같은 컴퓨터의 창들은 localStorage 연도 대장 하나를 함께 쓴다. 메모리 목록을 그대로 쓰면
 * 다른 창이 그 사이 저장한 접수·수정·삭제가 이 창의 옛 목록으로 덮인다.
 * 이 창이 마지막으로 읽거나 쓴 때의 지문(base)과 비교해, 레코드마다 누가 바꿨는지로 고른다.
 * 둘 다 바꿨으면 고르지 않고 conflicts 로 돌려준다 — 호출자는 쓰지 않고 알린다.
 * @global window.YearBucketMerge
 */
(function () {
    'use strict';

    /**
     * 키 순서와 무관한 지문. 같은 내용을 다른 순서로 만든 객체를 「바뀌었다」로 보지 않으려고 쓴다.
     * @param {unknown} value @returns {string}
     */
    function print(value) {
        return JSON.stringify(value, function (_k, v) {
            if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
            /** @type {Record<string, unknown>} */
            const out = {};
            for (const k of Object.keys(v).sort()) out[k] = v[k];
            return out;
        }) ?? '';
    }

    /** 저장 형태 그대로의 지문 — 빠르다. 키 순서만 다른 것은 same() 이 다시 본다 @param {unknown} v */
    function raw(v) {
        return JSON.stringify(v) ?? '';
    }

    // 동기화가 붙이는 꼬리표 — 클라우드에서 다시 받은 사본은 이것만 달라도 레코드 전체가 「바뀐」 것처럼 보인다.
    // id 는 이미 키로 맞췄고 숫자/문자 표기만 다를 수 있다.
    const SYNC_META = ['updatedAt', 'syncedAt', 'createdAt', 'id'];

    /** 동기화 꼬리표를 뺀 내용 지문 @param {unknown} v */
    function content(v) {
        if (!v || typeof v !== 'object' || Array.isArray(v)) return print(v);
        /** @type {Record<string, unknown>} */
        const c = { .../** @type {any} */ (v) };
        for (const k of SYNC_META) delete c[k];
        return print(c);
    }

    /**
     * 레코드 obj(그 raw 지문 p)가 지문 q 와 같은 내용인가 — 키 순서와 동기화 꼬리표(SYNC_META)는 보지 않는다.
     * 대부분 문자열 비교로 끝난다.
     * @param {any} obj @param {string} p @param {string | undefined} q
     */
    function same(obj, p, q) {
        if (q === undefined) return false;
        if (p === q) return true;
        try {
            return content(obj) === content(JSON.parse(q));
        } catch {
            return false;
        }
    }

    /**
     * @typedef {{ storedPrints: Map<string, string>, memPrints: Map<string, string> }} BucketBase
     * storedPrints: 그때 저장소에 있던 레코드의 지문 / memPrints: 그때 이 창 메모리 레코드의 지문(읽기 마이그레이션 뒤)
     */

    /** @param {Array<any>} logs @param {Array<any>} [storedLogs] @returns {BucketBase} */
    function snapshot(logs, storedLogs = logs) {
        /** @type {Map<string, string>} */ const memPrints = new Map();
        for (const l of logs) if (l && idKey(l.id)) memPrints.set(idKey(l.id), raw(l));
        if (storedLogs === logs) return { storedPrints: memPrints, memPrints };
        /** @type {Map<string, string>} */ const storedPrints = new Map();
        for (const l of storedLogs) if (l && idKey(l.id)) storedPrints.set(idKey(l.id), raw(l));
        return { storedPrints, memPrints };
    }

    /** 클라우드 문서 경로와 같은 ID 기준(firestore-db batchSave 와 맞춘다). '' 이면 ID 없음 @param {unknown} id */
    function idKey(id) {
        return id == null ? '' : String(id).trim();
    }

    // 접수끼리 묶는 필드 — 그룹 수정·하위필지 묶음이 이 값으로 함께 열린다
    const RELATION_FIELDS = ['groupId', 'sampleBundleId'];

    /** @returns {string} */
    function newId() {
        const c = /** @type {any} */ (globalThis).crypto;
        if (c?.randomUUID) return c.randomUUID();
        return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
    }

    /**
     * ID 없는 접수에 무작위 ID 를 붙이고(제자리), 같은 ID(idKey)에 내용이 다른 접수가 겹치면 뒤의 것도 새로 붙인다 —
     * 클라우드에선 문서 하나라 한쪽이 덮인다. 내용 해시로 정하지 않는다: 같은 백업을 들인 다른 PC 사본끼리 같은 문서가 된다.
     * 같은 컴퓨터의 창들이 같은 ID 를 보는 것은 붙인 뒤 곧바로 저장하는 호출자가 맡는다.
     * @param {Array<any>} logs @param {string[] | undefined} [reuse] 빈 자리 순서대로 다시 쓸 ID @returns {string[]} 붙인 ID
     */
    function fillIds(logs, reuse) {
        /** @type {Map<string, string>} */ const first = new Map();
        /** @type {Array<any>} */ const split = [];
        for (const l of logs) {
            if (!l || typeof l !== 'object') continue;
            const id = idKey(l.id);
            if (id === '') continue;
            const c = content(l);
            if (!first.has(id)) first.set(id, c);
            else if (first.get(id) !== c) { delete l.id; split.push(l); }
        }
        /** @type {string[]} */ const given = [];
        const next = () => {
            const again = reuse?.[given.length];
            const id = again && !first.has(again) ? again : newId();
            first.set(id, '');
            given.push(id);
            return id;
        };
        for (const l of logs) {
            if (!l || typeof l !== 'object' || idKey(l.id) !== '') continue;
            l.id = next();
        }
        // 갈라낸 사본이 원본 묶음에 남으면 원본 그룹 수정에 끼어 서로의 값을 덮는다 — 사본끼리의 묶음은 유지한다
        for (const field of RELATION_FIELDS) {
            /** @type {Map<string, string>} */ const renamed = new Map();
            for (const l of split) {
                const v = l[field];
                if (v == null || String(v).trim() === '') continue;
                if (!renamed.has(String(v))) renamed.set(String(v), next());
                l[field] = renamed.get(String(v));
            }
        }
        return given;
    }

    /** @param {Array<any>} logs @returns {Array<any>} */
    function assignLegacyIds(logs) {
        fillIds(logs);
        return logs;
    }

    /** 53비트 문자열 해시(cyrb53) — idCache 키. 대장 문자열을 통째로 들고 있지 않으려고 @param {string} str */
    function hash53(str) {
        let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
        for (let i = 0; i < str.length; i++) {
            const ch = str.charCodeAt(i);
            h1 = Math.imul(h1 ^ ch, 2654435761);
            h2 = Math.imul(h2 ^ ch, 1597334677);
        }
        h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
        h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
        return `${str.length}:${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}`;
    }

    // 저장소 문자열 → 그때 붙인 ID. 곧바로 쓰지 못했을 때(용량 초과) 같은 문자열을 다시 읽어도 같은 ID 를 붙여
    // 다음 저장의 병합이 같은 접수로 본다
    /** @type {Map<string, string[]>} */ const idCache = new Map();

    /**
     * @param {string | null} text @returns {{ logs: Array<any>, filled: number } | null}
     *   못 읽으면 null. ID 없는 접수엔 ID 를 붙인다(fillIds) — filled: 붙인 수(0 이 아니면 호출자가 곧바로 써야 창끼리 같다)
     */
    function parseStoredFilled(text) {
        if (text === null || text === undefined || text === '') return null;
        let v;
        try {
            v = JSON.parse(text);
        } catch {
            return null;
        }
        if (!Array.isArray(v)) return null;
        const key = hash53(text);
        const given = fillIds(v, idCache.get(key));
        if (given.length) {
            idCache.delete(key);
            idCache.set(key, given);
            if (idCache.size > 4) idCache.delete(/** @type {string} */ (idCache.keys().next().value));
        }
        return { logs: v, filled: given.length };
    }

    /** @param {string | null} text @returns {Array<any> | null} */
    function parseStored(text) {
        return parseStoredFilled(text)?.logs ?? null;
    }

    /**
     * @param {{ mine: Array<any>, stored: Array<any> | null, base: BucketBase | null, unrelated?: boolean, explicit?: Set<string> | null }} input
     *   mine: 이 창이 쓰려는 목록(id 가 채워진 뒤) / stored: 지금 저장소의 목록(못 읽으면 null) /
     *   base: 이 창이 마지막으로 읽거나 쓴 때의 지문(이 연도를 읽은 적이 없으면 null) /
     *   unrelated: 저장소가 base 와 이어지는지 모른다(캐시 정리·뒤로 가기 캐시) — 저장소에 없다는 것을 「다른 창이 지웠다」로 읽지 않는다 /
     *   explicit: 이 창이 이번에 명시적으로 넣은 접수 id(가져오기) — base 와 같아도 이 창이 바꾼 것으로 본다
     * @returns {{ logs: Array<any>, adopted: Array<any>, updatedByOther: Array<any>, removedByOther: Array<any>,
     *   conflicts: Array<{ id: string, kind: 'both-changed' | 'deleted-by-other' | 'changed-by-other', mine: any, stored: any }> }}
     *   adopted: 다른 창이 새로 저장한 접수 / updatedByOther: 다른 창의 수정을 받아들인 것 / removedByOther: 다른 창이 지운 것을 뺀 것
     */
    function merge({ mine, stored, base, unrelated: givenUnrelated = false, explicit = null }) {
        let unrelated = givenUnrelated;
        const out = { logs: /** @type {Array<any>} */ ([]), adopted: /** @type {Array<any>} */ ([]),
            updatedByOther: /** @type {Array<any>} */ ([]), removedByOther: /** @type {Array<any>} */ ([]),
            conflicts: /** @type {Array<any>} */ ([]) };
        // 저장소가 비었거나 깨졌다 — 캐시 정리(cache-manager)가 시료 키를 통째로 지운 경우도 여기다.
        // 그걸 「다른 창이 전부 지웠다」로 읽으면 이 창의 목록까지 사라지므로, 읽을 수 없으면 메모리를 그대로 쓴다.
        if (!stored) { out.logs = mine; return out; }

        /** @type {Map<string, any>} */
        const storedById = new Map();
        for (const s of stored) if (s && idKey(s.id)) storedById.set(idKey(s.id), s);
        // 저장소에 이 창이 알던 접수가 하나도 없다 — 캐시 정리 뒤 다른 창이 새로 만든 대장이다.
        // 그대로 견주면 이 창의 접수가 전부 「다른 창이 지운 것」이 된다(되살아날 수는 있어도 잃지 않는 쪽을 고른다).
        if (base && storedById.size > 0 && (base.storedPrints.size > 0 || base.memPrints.size > 0)
            && ![...storedById.keys()].some(id => base.storedPrints.has(id) || base.memPrints.has(id))) unrelated = true;
        const mineIds = new Set();

        for (const m of mine) {
            if (!m || !idKey(m.id)) { out.logs.push(m); continue; }
            const id = idKey(m.id);
            mineIds.add(id);
            const s = storedById.get(id);
            const sb = base?.storedPrints.get(id);
            const mb = base?.memPrints.get(id);
            const known = sb !== undefined || mb !== undefined;
            const pm = raw(m);
            if (!known) { // 이 창이 새로 만든 것 — 또는 이 연도를 읽은 적이 없어 모른다(예전처럼 쓴다)
                // 다른 창도 같은 ID 를 새로 넣었는데 내용이 다르다(같은 ID 의 다른 판을 각각 가져옴) — 한쪽을 덮지 않는다
                if (base && s !== undefined && !same(m, pm, raw(s))) out.conflicts.push({ id, kind: 'both-changed', mine: m, stored: s });
                out.logs.push(m);
                continue;
            }
            const mineChanged = explicit?.has(id) === true || !same(m, pm, mb);
            if (s === undefined) {
                // 없다는 것이 삭제의 증거가 아니다 — 단 명시적으로 들인 접수는 아래에서 충돌로 알린다
                if (unrelated && !explicit?.has(id)) { out.logs.push(m); continue; }
                if (!mineChanged) { out.removedByOther.push(m); continue; } // 다른 창이 지웠고 이 창은 손대지 않았다
                out.conflicts.push({ id, kind: 'deleted-by-other', mine: m, stored: null });
                out.logs.push(m);
                continue;
            }
            const ps = raw(s);
            const otherChanged = !same(s, ps, sb) && !same(s, ps, mb);
            if (!otherChanged || same(m, pm, ps)) { out.logs.push(m); continue; }
            if (!mineChanged) { out.updatedByOther.push(s); out.logs.push(s); continue; }
            out.conflicts.push({ id, kind: 'both-changed', mine: m, stored: s });
            out.logs.push(m);
        }

        for (const [id, s] of storedById) {
            if (mineIds.has(id)) continue;
            const sb = base?.storedPrints.get(id);
            const mb = base?.memPrints.get(id);
            if (sb === undefined && mb === undefined) { out.adopted.push(s); out.logs.push(s); continue; }
            const ps = raw(s);
            if (same(s, ps, sb) || same(s, ps, mb)) continue; // 이 창이 지웠다 — 되살리지 않는다
            // 이 창은 지웠는데 다른 창이 그 뒤에 고쳤다
            out.conflicts.push({ id, kind: 'changed-by-other', mine: null, stored: s });
        }
        return out;
    }

    /** 접수번호 비교 키 — 숫자면 앞의 0 을 뗀다 @param {any} log */
    function numberKey(log) {
        const s = log ? String(log.receptionNumber ?? '').trim() : '';
        return /^\d+$/.test(s) ? String(parseInt(s, 10)) : s;
    }

    /**
     * 다른 창에서 들여온 접수(adopted) 중 이미 있는 접수(kept)나 서로와 번호가 겹치는 것의 번호.
     * 레코드는 지우지 않고 알리기만 하려고 쓴다.
     * @param {Array<any>} kept @param {Array<any>} adopted @param {(log: any) => string} [keyOf]
     * @returns {string[]}
     */
    function overlappingNumbers(kept, adopted, keyOf = numberKey) {
        const seen = new Set((Array.isArray(kept) ? kept : []).map(keyOf).filter(Boolean));
        const dup = new Set();
        for (const l of Array.isArray(adopted) ? adopted : []) {
            const k = keyOf(l);
            if (!k) continue;
            if (seen.has(k)) dup.add(k); else seen.add(k);
        }
        return [...dup].sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }));
    }

    // _forgetIds: 시험용 — 창마다 따로인 idCache 를 한 페이지에서 흉내 낸다
    const _forgetIds = () => idCache.clear();
    const YearBucketMerge = { print, content, same, snapshot, idKey, parseStored, parseStoredFilled, assignLegacyIds, _forgetIds, merge, numberKey, overlappingNumbers };
    if (typeof window !== 'undefined') /** @type {any} */ (window).YearBucketMerge = YearBucketMerge;
    if (typeof module !== 'undefined' && module.exports) module.exports = YearBucketMerge;
})();
