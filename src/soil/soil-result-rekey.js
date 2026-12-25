// @ts-check
/**
 * 접수 수정 때 흙토람 검정결과를 작물·지번을 따라 옮긴다 (SAMPL-1-202).
 *
 * 결과 키는 행 자리(`${id}_${필지}_c${작물}`·`${id}_${필지}_s${하위}_c${작물}`·`${id}_0_0`)다.
 * 키 형식은 그대로 두고(이미 저장된 결과와 다른 PC 호환), 수정 폼을 열 때 작물마다
 * 원래 행 키를 달아 두었다가 저장 뒤 결과를 새 키로 옮긴다.
 * ⚠️ 결과는 PC마다 로컬(IndexedDB + localStorage)에만 있다 — 다른 PC의 결과는 옮기지 못한다.
 * ⚠️ 행 펼침은 흙토람 `_rowsForLog`와 같아야 한다. 바꾸면 양쪽을 함께 바꾼다(e2e가 대조한다).
 *
 * @global window.SoilResultRekey
 */
(function () {
    'use strict';

    const ROW_KEY = '_origRowKey';

    /** @param {any} v */
    function hasData(v) {
        return !!v && typeof v === 'object'
            && Object.values(v).some(x => x != null && String(x).trim() !== '');
    }

    /** @param {any} lot */
    function lotAddressOf(lot) {
        if (lot == null) return '';
        return String((typeof lot === 'object' ? lot.lotAddress : lot) ?? '').trim();
    }

    /**
     * 레코드 1건 → 흙토람 행들 (키·표시번호·작물·지번).
     * 하위 지번은 주소와 같은 주소 안의 순번으로 가린다(옛 자료의 중복 주소 대비).
     * @param {any} log
     */
    function rowsOf(log) {
        /** @type {Array<any>} */
        const rows = [];
        if (!log) return rows;
        const id = String(log.id);
        const rn = String(log.receptionNumber || '');
        if (!Array.isArray(log.parcels) || log.parcels.length === 0) {
            rows.push({ key: `${id}_0_0`, log, logId: id, pi: 0, lot: 'p', crop: null, placeholder: true, display: rn });
            return rows;
        }
        // 표시번호는 흙토람 _rowsForLog·목록과 같다: 상위 작물은 접수번호, 하위 지번은 `{접수번호}-{하위 지번 순번}` (SAMPL-1-203)
        log.parcels.forEach((/** @type {any} */ parcel, /** @type {number} */ pi) => {
            const real = Array.isArray(parcel?.crops) && parcel.crops.length > 0;
            const crops = real ? parcel.crops : [null];
            crops.forEach((/** @type {any} */ crop, /** @type {number} */ ci) => {
                rows.push({ key: `${id}_${pi}_c${ci}`, log, logId: id, pi, lot: 'p', crop, placeholder: !real, display: rn });
            });
            /** @type {Map<string, number>} */
            const seen = new Map();
            (Array.isArray(parcel?.subLots) ? parcel.subLots : []).forEach((/** @type {any} */ sub, /** @type {number} */ si) => {
                const addr = lotAddressOf(sub);
                const occ = seen.get(addr) || 0;
                seen.set(addr, occ + 1);
                const subCrops = (sub && typeof sub === 'object' && Array.isArray(sub.crops) && sub.crops.length > 0) ? sub.crops : [null];
                subCrops.forEach((/** @type {any} */ crop, /** @type {number} */ ci) => {
                    rows.push({ key: `${id}_${pi}_s${si}_c${ci}`, log, logId: id, pi, lot: `s:${addr}#${occ}`, crop,
                        placeholder: crop == null, display: `${rn}-${si + 1}` });
                });
            });
        });
        return rows;
    }

    /**
     * 수정 폼의 필지에 원래 행 키를 단다 (제자리). 폼 필지의 crops·subLots는
     * 저장 레코드의 parcels[pi]를 같은 순서로 복사한 것이어야 한다.
     * crops가 비어 표시값으로 복원한 작물은 첫 작물만 빈 행(c0 또는 레코드 단위 0_0)을 잇는다.
     * @param {any} formParcel @param {any} log @param {number} pi
     */
    function tagFormParcel(formParcel, log, pi) {
        if (!formParcel || !log) return;
        tagCrops(formParcel.crops, log, pi);
        tagSubLots(formParcel.subLots, log, pi);
    }

    /** 하위 지번 작물에 레코드 log의 pi번 필지 행 키를 단다 @param {Array<any>} subLots @param {any} log @param {number} pi */
    function tagSubLots(subLots, log, pi) {
        if (!log || !log.parcels?.[pi]) return;
        (Array.isArray(subLots) ? subLots : []).forEach((sub, si) => {
            if (!sub || typeof sub !== 'object' || !Array.isArray(sub.crops)) return;
            sub.crops.forEach((/** @type {any} */ c, /** @type {number} */ ci) => {
                if (c && typeof c === 'object') c[ROW_KEY] = `${log.id}_${pi}_s${si}_c${ci}`;
            });
        });
    }

    /** 작물 목록에 레코드 log의 pi번 필지 행 키를 단다 @param {Array<any>} crops @param {any} log @param {number} pi */
    function tagCrops(crops, log, pi) {
        const parcel = log.parcels?.[pi];
        const real = Array.isArray(parcel?.crops) && parcel.crops.length > 0;
        (Array.isArray(crops) ? crops : []).forEach((c, ci) => {
            if (!c || typeof c !== 'object') return;
            if (real) c[ROW_KEY] = `${log.id}_${pi}_c${ci}`;
            else if (ci === 0) c[ROW_KEY] = parcel ? `${log.id}_${pi}_c0` : `${log.id}_0_0`;
        });
    }

    /** @param {any} c */
    function stripCrop(c) {
        if (!c || typeof c !== 'object' || !(ROW_KEY in c)) return c;
        const { [ROW_KEY]: _omit, ...rest } = c;
        return rest;
    }

    /**
     * 저장 레코드에서 행 키 표시를 뺀 사본 (폼 상태 객체는 건드리지 않는다 — 취소 뒤 다시 저장해도 표시가 남아야 한다)
     * @param {any} rec
     */
    function stripRowTags(rec) {
        if (!rec || !Array.isArray(rec.parcels)) return rec;
        return {
            ...rec,
            parcels: rec.parcels.map((/** @type {any} */ p) => p && typeof p === 'object' ? {
                ...p,
                crops: Array.isArray(p.crops) ? p.crops.map(stripCrop) : p.crops,
                subLots: Array.isArray(p.subLots) ? p.subLots.map((/** @type {any} */ s) =>
                    (s && typeof s === 'object' && Array.isArray(s.crops)) ? { ...s, crops: s.crops.map(stripCrop) } : s) : p.subLots
            } : p)
        };
    }

    /** a의 값이 있는 칸이 모두 b에 같은 값으로 있는가 @param {any} a @param {any} b */
    function coveredBy(a, b) {
        if (!b || typeof b !== 'object') return false;
        return Object.entries(a).every(([k, v]) => v == null || String(v).trim() === '' || String(b[k] ?? '') === String(v));
    }

    /** 레코드의 결과 행 모양 — 행 키와 작물(이름·면적·단위). 옮긴 기록의 앞뒤 확인에 쓴다 @param {any} log */
    function fingerprint(log) {
        return rowsOf(log).map(r => `${r.key}|${r.crop?.name ?? ''}|${r.crop?.area ?? ''}|${r.crop?.unit ?? ''}`).join('\n');
    }
    /** @param {string} fp @param {string} key */
    const fingerprintHasKey = (fp, key) => fp.split('\n').some(l => l.split('|')[0] === key);

    /** @param {any} log */
    const parcelCount = (log) => (Array.isArray(log?.parcels) ? log.parcels.length : 0);

    /**
     * 옛 레코드 → 새 레코드로 결과를 어떻게 옮길지 계산한다 (쓰지 않는다).
     * - 표시가 달린 작물은 어디로 옮겨졌든(하위 지번을 지워 상위로 돌아온 작물 포함) 결과를 잇는다 —
     *   작물이 남으면 결과도 따라간다. 같은 표시가 두 행 이상에 있으면 어느 쪽인지 모르므로 잇지 않는다.
     * - 작물이 없던 빈 행은 같은 레코드·같은 지번의 첫 행이 표시 없는 작물이면 그 행이 잇는다.
     *   상위 지번의 빈 행은 필지가 하나인 레코드끼리만 — 다필지는 순번으로 어느 필지인지 알 수 없다(지우고 더하면 수가 같아진다).
     * - 잇지 못한 옛 행, 이어받지 않은 새 행 자리는 모두 지운다 — 지운 작물의 결과(옛 잔재 포함)가
     *   나중에 그 자리에 들어오는 작물에 붙지 않게. 값이 없는 키를 지우는 것은 해가 없다.
     * - lost는 그렇게 지워지는 값 중 남는 행(같은 시료로 보는 행)에 같은 값이 없는 것이다.
     * @param {Array<any>} oldLogs @param {Array<any>} newLogs
     * @param {Record<string, any>|Array<Record<string, any>>|null} results null = 읽지 못함, 배열 = 저장소마다
     * @param {{isSibling?: (a: any, b: any) => boolean}} [opts] 흙토람이 결과를 함께 쓰는 레코드인가
     * @returns {{moves: Array<[string, string]>, remove: Array<string>, lost: Array<{key: string, display: string, crop: string}>, unknown: boolean, changed: boolean, before: Record<string, string>, after: Record<string, string>, reshaped: boolean}}
     */
    function planRekey(oldLogs, newLogs, results, opts = {}) {
        const unknown = results == null;
        // 저장소가 둘이면(IndexedDB·백업) 값이 어긋날 수 있다 — 어느 쪽이 새 값인지 모르므로 각각 잃는 것을 본다
        const all = Array.isArray(results) ? results : [results || {}];
        const isSibling = opts.isSibling || ((/** @type {any} */ a, /** @type {any} */ b) => String(a?.id) === String(b?.id));
        const oldRows = (oldLogs || []).flatMap(rowsOf);
        const newRows = (newLogs || []).flatMap(rowsOf);
        const oldByKey = new Map(oldRows.map(r => [r.key, r]));
        /** @type {Map<string, any>} dest → 옛 행 */
        const moves = new Map();
        const claimed = new Set();
        /** @type {Map<string, number>} */
        const tagCount = new Map();
        for (const nr of newRows) {
            const t = nr.crop && nr.crop[ROW_KEY];
            if (t != null) tagCount.set(String(t), (tagCount.get(String(t)) || 0) + 1);
        }
        for (const nr of newRows) {
            const t = nr.crop && nr.crop[ROW_KEY];
            const o = t != null && tagCount.get(String(t)) === 1 ? oldByKey.get(String(t)) : undefined;
            if (!o) continue;
            claimed.add(o.key);
            moves.set(nr.key, o);
        }
        for (const o of oldRows) {
            if (!o.placeholder || claimed.has(o.key)) continue;
            const nr = newRows.find(r => r.logId === o.logId && r.lot === o.lot && r.key.endsWith('_c0')
                && !moves.has(r.key) && !(r.crop && r.crop[ROW_KEY] != null)
                && (o.lot !== 'p' || (parcelCount(r.log) === 1 && parcelCount(o.log) <= 1)));
            if (!nr) continue;
            claimed.add(o.key);
            moves.set(nr.key, o);
        }
        const remove = new Set();
        for (const o of oldRows) if (!moves.has(o.key)) remove.add(o.key);
        for (const nr of newRows) if (!moves.has(nr.key)) remove.add(nr.key);
        /** @type {Map<string, {key: string, display: string, crop: string}>} */
        const lostByKey = new Map();
        for (const m of all) {
            const r0 = m || {};
            /** @type {Array<any>} */
            const dropped = oldRows.filter(o => hasData(r0[o.key]) && !claimed.has(o.key));
            for (const nr of newRows) {
                if (!moves.has(nr.key) && !oldByKey.has(nr.key) && hasData(r0[nr.key])) dropped.push(nr);
            }
            // 흙토람은 같은 시료로 보는 행에 같은 결과를 복사한다 — 그런 행에 같은 값이 남으면 버려지는 것이 아니다
            const kept = [...moves].map(([dest, o]) => ({ log: newRows.find(r => r.key === dest)?.log, v: r0[o.key] }))
                .filter(k => hasData(k.v));
            for (const r of dropped) {
                if (kept.some(k => isSibling(r.log, k.log) && coveredBy(r0[r.key], k.v)) || lostByKey.has(r.key)) continue;
                lostByKey.set(r.key, { key: r.key, display: r.display, crop: (r.crop && r.crop.name) || '' });
            }
        }
        const lost = [...lostByKey.values()];
        const pairs = [...moves].filter(([d, o]) => d !== o.key).map(([d, o]) => /** @type {[string, string]} */ ([o.key, d]));
        /** @param {Array<any>} logs */
        const shapes = (logs) => Object.fromEntries((logs || []).map(l => [String(l?.id), fingerprint(l)]));
        const before = shapes(oldLogs), after = shapes(newLogs);
        const reshaped = JSON.stringify(Object.entries(before).sort()) !== JSON.stringify(Object.entries(after).sort());
        return { moves: pairs, remove: [...remove], lost, unknown, changed: pairs.length > 0 || remove.size > 0, before, after, reshaped };
    }

    /** 읽지 못한 결과가 있을 때 지워질 수 있는 옛 행 (확인창용) @param {Array<any>} oldLogs @param {ReturnType<typeof planRekey>} plan */
    function unclaimedOldRows(oldLogs, plan) {
        const dests = new Set(plan.moves.map(m => m[0]));
        const removed = new Set(plan.remove);
        return (oldLogs || []).flatMap(rowsOf).filter(r => removed.has(r.key) && !dests.has(r.key));
    }

    /**
     * 계획을 결과 맵 하나에 적용한다 (제자리). 출발 값을 모두 먼저 읽고 쓴다 — c1→c0, c2→c1 같은 사슬 때문이다.
     * values가 있으면 출발 값을 거기서 먼저 찾는다(두 저장소가 어긋났을 때 한쪽에만 있는 값).
     * @param {Record<string, any>} map @param {{moves: Array<[string, string]>, remove: Array<string>}} plan
     * @param {Map<string, any>} [values]
     */
    function applyToMap(map, plan, values) {
        /** @type {Map<string, any>} */
        const src = new Map();
        for (const [s] of plan.moves) {
            const v = values && values.has(s) ? values.get(s) : map[s];
            if (v !== undefined) src.set(s, JSON.parse(JSON.stringify(v)));
        }
        for (const k of plan.remove) delete map[k];
        for (const [s] of plan.moves) delete map[s];
        for (const [s, d] of plan.moves) {
            if (src.has(s)) map[d] = src.get(s);
            else delete map[d];
        }
        return map;
    }

    /** 계획이 건드리는 키 전부 @param {{moves: Array<[string, string]>, remove: Array<string>}} plan */
    function touchedKeys(plan) {
        return [...new Set([...plan.remove, ...plan.moves.flat()])];
    }

    // ── 흙토람 저장 패치 (칸 단위) ─────────────────────────────────────
    // 흙토람 창은 결과 사본을 들고 있다가 저장한다. 연도 전체나 행 객체 통째로 쓰면, 그 사이 다른 창이
    // 옮긴 결과를 옛 값으로 되돌린다. 그래서 이 창이 실제로 바꾼 칸만 쓴다.

    /** @param {any} a @param {any} b */
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

    /**
     * 기준 사본 → 현재 사본의 칸 단위 변경. 값 undefined = 칸 지움, remove = 행 지움.
     * prev는 바꾸기 전 값 — 못 쓴 변경을 나중에 다시 쓸 때 그 칸이 그대로인지 대조한다.
     * @param {Record<string, any>|null} base @param {Record<string, any>} snap
     * @returns {Map<string, {remove?: boolean, fields?: Record<string, any>, prev?: Record<string, any>}>}
     */
    function diffOps(base, snap) {
        /** @type {Map<string, any>} */
        const ops = new Map();
        const b0 = base || {};
        for (const k of new Set([...Object.keys(b0), ...Object.keys(snap || {})])) {
            const b = b0[k], cur = snap[k];
            if (cur === undefined) { if (b !== undefined) ops.set(k, { remove: true, prevRow: b }); continue; }
            /** @type {Record<string, any>} */
            const fields = {};
            /** @type {Record<string, any>} */
            const prev = {};
            for (const f of new Set([...Object.keys(b || {}), ...Object.keys(cur || {})])) {
                if (!same(b?.[f], cur?.[f])) { fields[f] = cur?.[f]; prev[f] = b?.[f]; }
            }
            if (Object.keys(fields).length > 0) ops.set(k, { fields, prev });
        }
        return ops;
    }

    /** a 뒤에 b를 한 것과 같은 변경 (prev는 먼저 것) @param {Map<string, any>} a @param {Map<string, any>} b */
    function mergeOps(a, b) {
        const out = new Map(a);
        for (const [k, op] of b) {
            const prev = out.get(k);
            if (op.remove || !prev || prev.remove) out.set(k, op);
            else out.set(k, { fields: { ...prev.fields, ...op.fields }, prev: { ...op.prev, ...prev.prev } });
        }
        return out;
    }

    /**
     * 맵에 변경을 적용한다(제자리). 없는 행에 빈 값만 쓰는 변경은 행을 만들지 않는다.
     * opts.cas면 칸이 바꾸기 전 값(prev)과 같을 때만 쓴다 — 그 사이 다른 창이 그 자리에 다른 작물의
     * 결과를 옮겨 놓았으면 덮지 않고 opts.conflicts에 남긴다.
     * @param {Record<string, any>} map @param {Map<string, any>} ops
     * @param {{cas?: boolean, conflicts?: Array<string>}} [opts]
     */
    function applyOps(map, ops, opts = {}) {
        for (const [k, op] of ops) {
            if (op.remove) {
                if (opts.cas && map[k] !== undefined && !same(map[k], op.prevRow)) { opts.conflicts?.push(k); continue; }
                delete map[k];
                continue;
            }
            const cur = { ...(map[k] || {}) };
            let wrote = false;
            for (const [f, v] of Object.entries(op.fields || {})) {
                if (opts.cas && !same(map[k]?.[f], op.prev?.[f])) {
                    if (!same(map[k]?.[f], v)) opts.conflicts?.push(`${k}.${f}`);
                    continue;
                }
                if (v === undefined) delete cur[f];
                else cur[f] = v;
                wrote = true;
            }
            if (!wrote || (map[k] === undefined && !hasData(cur))) continue;
            map[k] = cur;
        }
        return map;
    }

    const lsKey = (/** @type {string|number} */ year) => `soilTestResults_${year}`;

    /** IndexedDB를 쓸 수 있으면 연다 (흙토람과 같은 저장소). 못 열면 localStorage만 쓴다 */
    async function openDB() {
        const DB = /** @type {any} */ (window).AnalysisDB;
        if (!DB) return null;
        if (!DB.isReady?.()) { try { await DB.init(); } catch { return null; } }
        return DB.isReady?.() ? DB : null;
    }

    /**
     * localStorage 결과·이동 기록의 읽고-고쳐-쓰기를 창끼리 한 줄로 세운다.
     * localStorage는 창마다 사본을 들고 있어, 두 창이 거의 같이 쓰면 늦게 쓴 쪽의 옛 사본이 앞 쓰기를 지운다(실측).
     * 락을 넘겨받은 창은 앞 창의 쓰기를 본다(Chromium 실측 50/50 — 명세가 보장하지는 않는다).
     * 락이 없는 환경에서는 바로 실행한다.
     * @template T @param {() => T} fn @returns {Promise<T>}
     */
    function withResultsLock(fn) {
        const locks = typeof navigator !== 'undefined' ? /** @type {any} */ (navigator).locks : null;
        if (locks?.request) return locks.request('soilTestResults', () => fn());
        try { return Promise.resolve(fn()); } catch (e) { return Promise.reject(e); }
    }

    /** @param {string|number} year @returns {Record<string, any>|null} null = 없음, 읽기 실패는 throw */
    function readLS(year) {
        const raw = localStorage.getItem(lsKey(year));
        return raw == null ? null : (JSON.parse(raw) || {});
    }

    /**
     * 이 PC의 결과. maps는 읽은 저장소마다 따로다 — 두 저장소가 어긋났을 때(한쪽 저장만 실패) 어느 쪽이 새 값인지
     * 알 수 없으므로 합쳐서 한쪽을 고르지 않는다. map은 보여 주기용으로, 값이 있는 쪽(IndexedDB 먼저)을 쓴다.
     * 한쪽이라도 읽지 못하면 complete=false — 호출부가 지워질 결과를 모른 채 저장하지 않게 한다.
     * @param {string|number} year
     * @returns {Promise<{map: Record<string, any>, maps: Array<Record<string, any>>, complete: boolean}>}
     */
    async function readResults(year) {
        let complete = true;
        /** @type {Record<string, any>} */
        let ls = {};
        try { ls = readLS(year) || {}; } catch { complete = false; }
        /** @type {Record<string, any>} */
        let idb = {};
        let haveIdb = false;
        try {
            const DB = await openDB();
            // 못 열면 흙토람도 localStorage를 읽는다 — 그때는 localStorage가 기준이다
            if (DB) { idb = (await DB.getMap('soil', year)) || {}; haveIdb = true; }
        } catch { complete = false; }
        /** @type {Record<string, any>} */
        const map = { ...ls };
        for (const [k, v] of Object.entries(idb)) if (hasData(v) || !hasData(map[k])) map[k] = v;
        return { map, maps: haveIdb ? [idb, ls] : [ls], complete };
    }

    const movesKey = (/** @type {string|number} */ year) => `soilResultMoves_${year}`;
    const MOVE_LOG_LIMIT = 50;

    // 「결과를 옮기는 중」 표시 — 토양은 접수를 먼저 쓰고 결과를 옮기므로, 그 사이 흙토람이 새 배치로 입력하면
    // 뒤이어 오는 이동이 그 칸을 덮는다. 저장마다 따로 키를 둬 두 창이 서로의 표시를 지우지 않는다.
    // 창이 옮기는 도중 닫혀 표시가 남아도 MOVING_TTL 뒤에는 보지 않는다.
    const movingPrefix = (/** @type {string|number} */ year) => `soilResultMoving_${year}:`;
    const MOVING_TTL = 10000;

    /** @param {string|number} year @returns {() => void} 표시를 지우는 함수 */
    function markMoving(year) {
        const token = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
        const key = movingPrefix(year) + token;
        try {   // 닫힌 창이 남긴 오래된 표시는 여기서 치운다
            const now = Date.now();
            const stale = [];
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (k && k.startsWith(movingPrefix(year)) && now - Number(localStorage.getItem(k)) >= MOVING_TTL) stale.push(k);
            }
            stale.forEach(k => localStorage.removeItem(k));
        } catch { /* 못 치워도 movingPending 이 무시한다 */ }
        try { localStorage.setItem(key, String(Date.now())); } catch { /* 표시를 못 남기면 흙토람은 예전처럼 곧바로 다시 읽는다 */ }
        return () => { try { localStorage.removeItem(key); } catch { /* 남아도 MOVING_TTL 뒤 무시 */ } };
    }

    /** @param {string|number} year @param {number} [now] */
    function movingPending(year, now = Date.now()) {
        const prefix = movingPrefix(year);
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith(prefix) && now - Number(localStorage.getItem(k)) < MOVING_TTL) return true;
        }
        return false;
    }

    /**
     * 옮긴 기록을 남긴다 — 흙토람 창이 아직 쓰지 못한 자기 변경(옛 키)을 새 키로 옮길 때 읽는다.
     * before·after는 레코드별 행 모양이다 — 입력 중인 칸이 어느 작물인지 끊김 없이 따라갔는지 확인한다(traceKey).
     * @param {{moves: Array<[string, string]>, remove: Array<string>, before?: Record<string, string>, after?: Record<string, string>}} plan @param {string|number} year
     * @returns {string|null} 남긴 기록 id
     */
    function recordMoves(plan, year) {
        try {
            const log = JSON.parse(localStorage.getItem(movesKey(year)) || '[]');
            const list = Array.isArray(log) ? log : [];
            const id = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
            list.push({ id, moves: plan.moves, remove: plan.remove, before: plan.before, after: plan.after });
            localStorage.setItem(movesKey(year), JSON.stringify(list.slice(-MOVE_LOG_LIMIT)));
            return id;
        } catch (e) {
            (/** @type {any} */ (window).logger?.warn || console.warn)('[SoilResultRekey] 옮긴 기록 저장 실패:', e);
            return null;
        }
    }

    /** @param {string|number} year @returns {Array<{id: string, moves: Array<[string, string]>, remove: Array<string>, before?: Record<string, string>, after?: Record<string, string>}>} */
    function readMoves(year) {
        try {
            const log = JSON.parse(localStorage.getItem(movesKey(year)) || '[]');
            return Array.isArray(log) ? log : [];
        } catch { return []; }
    }

    /**
     * 옛 키 하나가 옮긴 기록 한 건 뒤에 가리키는 키. 지운 행·다른 값이 들어선 행이면 null.
     * @param {string} key @param {{moves: Array<[string, string]>, remove: Array<string>}} entry @returns {string|null}
     */
    function remapKey(key, entry) {
        const hit = (entry.moves || []).find(([s]) => s === key);
        if (hit) return hit[1];
        if ((entry.remove || []).includes(key) || (entry.moves || []).some(([, d]) => d === key)) return null;
        return key;
    }

    /**
     * 화면에 그렸을 때의 행(key·레코드·그 레코드 모양 fp)이 지금 어느 행인지 옮긴 기록으로 따라간다.
     * 그 레코드를 건드린 기록이 그렸을 때 모양에서 지금 모양까지 끊김 없이 이어질 때만 확정한다 —
     * 모양·키가 같아 보여도 기록 없이 바뀌었으면(기록 저장 실패) 다른 작물일 수 있다.
     * @param {{key: string, logId: any, fp: string, seen: Set<string>}} from
     * @param {Array<any>} entries readMoves 결과 @param {Array<any>} logs 지금 레코드
     * @returns {{key: string, logId: string}|null|undefined} null = 지워졌거나 확정 불가, undefined = 아직 기록이 오지 않은 변경
     */
    function traceKey(from, entries, logs) {
        /** @type {string|null} */
        let key = from.key;
        let logId = String(from.logId);
        let fp = from.fp;
        for (const e of entries || []) {
            if (from.seen.has(e.id) || !e.before || !Object.prototype.hasOwnProperty.call(e.before, logId)) continue;
            if (e.before[logId] !== fp) return null;
            key = remapKey(/** @type {string} */ (key), e);
            if (key == null) return null;
            const k = key;
            const owner = Object.keys(e.after || {}).find(id => fingerprintHasKey(e.after[id], k));
            if (!owner) return null;
            logId = owner;
            fp = e.after[owner];
        }
        const log = (logs || []).find(l => String(l?.id) === logId);
        if (!log) return null;
        if (fingerprint(log) !== fp) return undefined;
        return { key: /** @type {string} */ (key), logId };
    }

    /**
     * 옛 키의 패치를 옮긴 기록 한 건에 맞춰 새 키로 옮긴다. 지운 행·다른 값이 들어선 행의 패치는 버린다.
     * @param {Map<string, any>} ops @param {{moves: Array<[string, string]>, remove: Array<string>}} entry
     */
    function remapOps(ops, entry) {
        const dest = new Map((entry.moves || []).map(([s, d]) => [s, d]));
        const taken = new Set((entry.moves || []).map(([, d]) => d));
        const removed = new Set(entry.remove || []);
        /** @type {Map<string, any>} */
        let out = new Map();
        for (const [k, op] of ops) {
            if (dest.has(k)) out = mergeOps(out, new Map([[/** @type {string} */ (dest.get(k)), op]]));
            else if (!removed.has(k) && !taken.has(k)) out = mergeOps(out, new Map([[k, op]]));
        }
        return out;
    }

    /**
     * 계획을 세운 뒤 다른 창이 같은 레코드의 결과를 옮겼는가 (seenMoveIds = 계획 때 있던 기록).
     * 그 창이 이미 옮긴 결과에 같은 이동을 또 하면 비워진 출발 칸으로 남은 결과를 지운다.
     * @param {{before?: Record<string, string>, seenMoveIds?: Array<string>}} plan @param {string|number} year
     */
    function movedSincePlan(plan, year) {
        if (!Array.isArray(plan.seenMoveIds)) return false;
        const seen = new Set(plan.seenMoveIds);
        const ids = Object.keys(plan.before || {});
        return readMoves(year).some(e => !seen.has(e.id) && e.before && ids.some(id => Object.prototype.hasOwnProperty.call(e.before, id)));
    }

    /**
     * 계획을 IndexedDB(건드리는 키만, 한 트랜잭션) → localStorage 순으로 적용한다. 창끼리 한 줄로 선다(withResultsLock).
     * 저장소마다 자기 출발 값을 옮기고, 그 키가 없을 때만 다른 저장소 값을 빌린다(한쪽에만 남은 결과도 따라간다).
     * localStorage는 쓰기 직전에 다시 읽는다 — 기다리는 동안 다른 창이 쓴 값을 옛 사본으로 지우지 않게.
     * IndexedDB가 실패하면 localStorage도 쓰지 않는다 — 두 저장소가 옛 키 그대로 남아 결과가 사라지지 않는다.
     * 백업(localStorage)만 실패하면 건드리는 키를 백업에서 뺀다(backup: 'dropped') — IndexedDB를 못 읽을 때 흙토람이
     * 백업을 읽는데, 옛 자리 값이 다른 작물 행에 보이는 것보다 비어 있는 편이 낫다. 그것도 못 하면 backup: 'stale'.
     * @param {{moves: Array<[string, string]>, remove: Array<string>, seenMoveIds?: Array<string>}} plan @param {string|number} year
     * @returns {Promise<{ok: boolean, error?: any, conflict?: boolean, backup?: 'dropped'|'stale', moveId?: string|null}>}
     */
    async function applyPlan(plan, year) {
        const keys = touchedKeys(plan);
        if (keys.length === 0) {
            // 결과는 그대로여도 행 모양이 바뀐 기록 (traceKey)
            const moveId = /** @type {any} */ (plan).reshaped ? await withResultsLock(() => recordMoves(plan, year)) : null;
            return { ok: true, moveId };
        }
        // 저장소마다 자기 값을 옮긴다. 다른 저장소 값은 이 저장소에 그 키가 아예 없을 때만 빌린다 —
        // 두 값이 어긋났으면 어느 쪽이 새 값인지 모르므로 한쪽으로 덮지 않는다(흙토람의 재시도가 맞춘다)
        /** @param {Record<string, any>|null} own @param {Record<string, any>|null} other */
        const sources = (own, other) => {
            /** @type {Map<string, any>} */
            const v = new Map();
            for (const [s] of plan.moves) {
                if (own && own[s] !== undefined) v.set(s, own[s]);
                else if (other && other[s] !== undefined) v.set(s, other[s]);
            }
            return v;
        };
        return withResultsLock(async () => {
            if (movedSincePlan(plan, year)) return { ok: false, conflict: true };
            /** @type {Record<string, any>|null} IndexedDB가 트랜잭션 안에서 읽은 출발 값 */
            let idbSeen = null;
            let DB = null;
            try {
                DB = await openDB();
                if (DB) {
                    await DB.updateKeys('soil', year, keys, (/** @type {Record<string, any>} */ partial) => {
                        idbSeen = { ...partial };
                        /** @type {Record<string, any>|null} */
                        let ls = null;
                        try { ls = readLS(year); } catch { /* 백업을 못 읽으면 IndexedDB 값만 */ }
                        return applyToMap(partial, plan, sources(partial, ls));
                    });
                }
            } catch (error) {
                return { ok: false, error };
            }
            /** @type {'dropped'|'stale'|undefined} */
            let backup;
            try {
                const ls = readLS(year);
                if (ls != null) localStorage.setItem(lsKey(year), JSON.stringify(applyToMap(ls, plan, sources(ls, idbSeen))));
            } catch (error) {
                // IndexedDB에 썼으면 그쪽이 기준(흙토람이 먼저 읽는다)이고 백업만 어긋난다. 못 썼으면 실패다
                if (!DB) return { ok: false, error };
                (/** @type {any} */ (window).logger?.warn || console.warn)('[SoilResultRekey] localStorage 백업 갱신 실패:', error);
                backup = await dropFromBackup(plan, year, DB, (ls) => sources(ls, idbSeen)) ? 'dropped' : 'stale';
            }
            const moveId = recordMoves(plan, year);
            return backup ? { ok: true, backup, moveId } : { ok: true, moveId };
        });
    }

    /**
     * 백업을 고치지 못했을 때 옮긴 행을 백업에서 뺀다. 지우는 것은 IndexedDB에 같은 값이 있는 칸뿐이다 —
     * 백업에만 있는 결과(앞선 IndexedDB 저장 실패분, 이동 대상이 아닌 접수 포함)는 유일한 사본이라 남긴다.
     * 줄이는 쓰기도 못 하면, 백업 전체가 IndexedDB에 있을 때만 통째로 지운다.
     * @param {{moves: Array<[string, string]>, remove: Array<string>}} plan @param {string|number} year @param {any} DB
     * @param {(ls: Record<string, any>) => Map<string, any>} sourcesOf
     * @returns {Promise<boolean>} 백업에 옛 자리 값이 남지 않았는가
     */
    async function dropFromBackup(plan, year, DB, sourcesOf) {
        /** @type {Record<string, any>|null} */
        let ls;
        try { ls = readLS(year); } catch { return false; }
        if (ls == null) return true;
        /** @type {Record<string, any>|null} */
        let idb = null;
        try { idb = (await DB.getMap('soil', year)) || {}; } catch { /* 대조할 수 없으면 아무것도 지우지 않는다 */ }
        if (!idb) return false;
        const known = /** @type {Record<string, any>} */ (idb);
        const after = applyToMap(JSON.parse(JSON.stringify(ls)), plan, sourcesOf(ls));
        const covered = (/** @type {string} */ k) => same(known[k], after[k]);
        for (const k of touchedKeys(plan)) if (k in after && covered(k)) delete after[k];
        try {
            localStorage.setItem(lsKey(year), JSON.stringify(after));
            return true;
        } catch { /* 아래에서 통째로 지울 수 있는지 본다 */ }
        if (Object.keys(after).some(k => !covered(k))) return false;
        try { localStorage.removeItem(lsKey(year)); return true; } catch { return false; }
    }

    // ── 옛 꼬리표 이관과 결과 (SAMPL-1-207 B) ──────────────────────────
    // 흙토람은 v1.17.10(SAMPL-1-161)부터 읽을 때마다 이관한 배치로 행 키를 만든다. 그래서 그 뒤 입력한 결과는 이관 뒤
    // 배치의 키에, 그 전 입력은 이관 전 배치의 키에 있다. 키만으로는 시기를 가릴 수 없어 결과는 옮기지 않고 확인을 권한다.

    /** 레코드에 옛 꼬리표(하위 지번을 가리키는 subLotTarget)가 있는가 @param {any} log */
    function hasLegacyTargets(log) {
        const all = /** @type {any} */ (window).SubLotIdentity?.ALL ?? 'all';
        return Array.isArray(log?.parcels) && log.parcels.some((/** @type {any} */ p) => Array.isArray(p?.crops)
            && p.crops.some((/** @type {any} */ c) => c && c.subLotTarget != null && String(c.subLotTarget) !== all));
    }

    /**
     * 이관으로 같은 키의 작물이 바뀐 화면 행(이관 뒤) 중 결과가 있는 것
     * @param {any} before @param {any} after @param {Array<Record<string, any>>} maps
     */
    function shiftedRows(before, after, maps) {
        /** @param {any} r */
        const ident = (r) => (r ? (r.crop ? `${r.crop.name ?? ''}|${r.crop.area ?? ''}|${r.crop.unit ?? ''}` : '-') : '');
        const old = new Map(rowsOf(before).map(r => [r.key, r]));
        return rowsOf(after).filter(r => ident(r) !== ident(old.get(r.key)) && (maps || []).some(m => hasData(m?.[r.key])));
    }

    /**
     * 이관한 레코드 중 결과가 다른 작물 행에 보일 수 있는 것의 경고 문구. 이미 알린 레코드(warned)는 빼고, 알린 것을 warned에 더한다.
     * @param {Array<{before: any, after: any}>} pairs @param {Array<Record<string, any>>} maps
     * @param {Set<string>} warned @param {string|number} year @returns {string|null}
     */
    function legacyShiftMessage(pairs, maps, warned, year) {
        /** @type {Array<string>} */
        const rows = [];
        /** @type {Array<string>} */
        const numbers = [];
        for (const { before, after } of pairs || []) {
            const id = `${year}:${after?.id}`;
            if (warned.has(id)) continue;
            const hit = shiftedRows(before, after, maps);
            if (hit.length === 0) continue;
            warned.add(id);
            numbers.push(String(after.receptionNumber || after.id));
            rows.push(...hit.map(r => `${r.display}${r.crop?.name ? ` ${r.crop.name}` : '(작물 없음)'}`));
        }
        if (numbers.length === 0) return null;
        const list = (/** @type {Array<string>} */ a) => (a.length > 3 ? `${a.slice(0, 3).join(', ')} 외 ${a.length - 3}건` : a.join(', '));
        return `⚠️ 접수 ${list(numbers)}은(는) 옛 하위필지 배정을 옮긴 기록이라, 이 컴퓨터에서 v1.17.10 전에 입력한 검정결과가 다른 작물 행에 보일 수 있습니다. 흙토람에서 ${list(rows)} 행의 결과를 확인하세요.`;
    }

    const api = { hasLegacyTargets, shiftedRows, legacyShiftMessage, ROW_KEY, readResults, applyPlan, withResultsLock, markMoving, movingPending, readMoves, remapKey, traceKey, fingerprint, remapOps, unclaimedOldRows, diffOps, mergeOps, applyOps, rowsOf, tagFormParcel, tagCrops, tagSubLots, stripRowTags, planRekey, applyToMap, touchedKeys, hasData };
    if (typeof window !== 'undefined') /** @type {any} */ (window).SoilResultRekey = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
