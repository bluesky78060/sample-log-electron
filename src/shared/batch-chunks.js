// @ts-check
/**
 * Firestore writeBatch 청크 나누기 (SAMPL-1-216).
 * 한 번 접수로 만들어진 레코드들(같은 groupId)이 청크 경계에서 갈라지면, 앞 청크만 커밋된 상태로 클라우드에 반쪽이 남을 수 있다.
 * 같은 groupId 는 같은 청크에 넣는다. groupId 가 없는 레코드는 한 건이 한 단위다.
 * 한 그룹이 청크 크기를 넘으면 어쩔 수 없이 나뉜다(원자성은 청크 크기까지만 보장한다).
 * @global window.BatchChunks
 */
(function () {
    'use strict';

    /**
     * @template {{ groupId?: unknown }} T
     * @param {T[]} documents @param {number} size
     * @returns {T[][]}
     */
    function chunkByGroup(documents, size) {
        /** @type {Map<string, T[]>} */
        const groups = new Map();
        /** @type {T[][]} 단위: 같은 그룹이면 여러 건, 아니면 한 건 — 첫 등장 순서 */
        const units = [];
        for (const doc of documents) {
            const g = doc && typeof doc.groupId === 'string' ? doc.groupId : '';
            if (!g) { units.push([doc]); continue; }
            const hit = groups.get(g);
            if (hit) { hit.push(doc); continue; }
            const unit = [doc];
            groups.set(g, unit);
            units.push(unit);
        }
        /** @type {T[][]} */
        const chunks = [];
        let cur = /** @type {T[]} */ ([]);
        for (const unit of units) {
            if (unit.length > size) { // 청크보다 큰 그룹 — 현재 청크를 닫고 그룹을 크기대로 자른다
                if (cur.length) { chunks.push(cur); cur = []; }
                for (let i = 0; i < unit.length; i += size) chunks.push(unit.slice(i, i + size));
                continue;
            }
            if (cur.length + unit.length > size) { chunks.push(cur); cur = []; }
            cur.push(...unit);
        }
        if (cur.length) chunks.push(cur);
        return chunks;
    }

    const BatchChunks = { chunkByGroup };
    if (typeof window !== 'undefined') /** @type {any} */ (window).BatchChunks = BatchChunks;
    if (typeof module !== 'undefined' && module.exports) module.exports = BatchChunks;
})();
