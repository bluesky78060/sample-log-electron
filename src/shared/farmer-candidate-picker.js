// @ts-check
/**
 * 농가 후보 선택 화면 (SAMPL-1-193 §2). 「새 농가」가 기본 선택이고, 어떤 실패도 reject하지 않는다.
 * 문자열은 모두 textContent로 넣는다. 이름·전화·주소를 로그·저장소에 쓰지 않고, 닫히면 DOM에서 지운다.
 * 계약: docs-internal/ai-pm/SAMPL-1-193/SAMPL-1-193-plan.md
 * @global window.FarmerCandidatePicker
 */
(function () {
    'use strict';

    const BUCKET = /^(soil|water|pesticide|compost|heavyMetal)SampleLogs_(\d{4})$/;
    const TYPE_LABELS = /** @type {Record<string, string>} */ ({
        soil: '토양', water: '수질', pesticide: '잔류농약', compost: '퇴비', heavyMetal: '중금속'
    });
    const SIDO_SHORT = ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원', '충북', '충남',
        '전북', '전남', '경북', '경남', '제주'];
    const SIDO_FULL = /(특별시|광역시|특별자치시|특별자치도|도)$/;
    const NO_REGION = '지역 정보 없음';
    const WHY = /** @type {Record<string, string>} */ ({
        'name-only': '이름이 같은 농가가 있습니다. 같은 농가라면 골라 주세요.',
        'producer-name': '같은 이름의 생산자가 있습니다. 같은 생산자라면 골라 주세요.',
        'applicant-type-mismatch': '이름·전화는 같지만 개인/법인 구분이 다른 농가가 있습니다. 같은 농가라면 골라 주세요.',
        'applicant-type-unknown': '이름·전화가 같은 농가가 있습니다. 개인/법인 구분을 확인하지 못해 자동으로 연결했습니다 — 맞으면 그대로 저장하세요.',
        'exact-multiple': '이름·전화가 같은 농가가 여러 건입니다. 가장 먼저 등록된 농가에 자동으로 연결했습니다 — 다른 농가라면 골라 주세요.'
    });
    // 제출 더블클릭의 둘째 클릭이 막 열린 오버레이에 닿아 「바깥 = Esc」로 저장되던 것을 막는다(e2e 관찰). 키·버튼은 즉시
    const OUTSIDE_CLICK_GRACE_MS = 450;
    const RELATION = /** @type {Record<string, string>} */ ({ same: '구분 같음', unknown: '구분 모름', different: '구분 다름' });
    // 자동 재사용 화면의 최소 화면 후보 수 — 미달이면 모달 없이 「직원 결정 없음」(§0 (b)(c))
    const REUSE_MIN = /** @type {Record<string, number>} */ ({ 'applicant-type-unknown': 1, 'exact-multiple': 2 });

    /** @param {unknown} digits */
    function maskPhone(digits) {
        const d = String(digits ?? '').replace(/\D/g, '');
        if (d === '') return '(전화번호 없음)';
        return d.length >= 4 ? `***-****-${d.slice(-4)}` : '***';
    }

    /** @param {unknown} name */
    function maskName(name) {
        const chars = Array.from(String(name ?? '').trim());
        return chars.length === 0 ? '' : chars[0] + '*'.repeat(chars.length - 1);
    }

    /** @param {string | null} sido */
    const isSejong = (sido) => sido === '세종' || sido === '세종특별자치시';

    /**
     * 주소에서 행정구역만 남긴다(§2.3). 순서가 어긋나거나 숫자·도로명 토막을 만나면 거기서 멈춘다.
     * @param {unknown} address
     */
    function regionOf(address) {
        if (typeof address !== 'string') return NO_REGION;
        const tokens = address.replace(/^\s*\(?\d{5}\)?/, ' ').replace(/\([^)]*\)/g, ' ').replace(/,/g, ' ')
            .split(/\s+/).filter(Boolean);
        /** @type {string[]} */ const out = [];
        /** @type {string | null} */ let sido = null;
        let sgg = 0;
        let stage = 0; // 0 시·군·구 받는 중, 1 읍·면·동 뒤, 2 리 뒤
        for (const tok of tokens) {
            if (!/^[가-힣]+$/.test(tok) || /(로|길)$/.test(tok)) break;
            if (out.length === 0 && (SIDO_SHORT.includes(tok) || SIDO_FULL.test(tok))) { out.push(tok); sido = tok; continue; }
            const allowLower = sgg > 0 || isSejong(sido);
            if (stage === 0 && sgg < 2 && /[시군구]$/.test(tok)) { out.push(tok); sgg++; continue; }
            if (stage === 0 && allowLower && /[읍면동]$/.test(tok)) { out.push(tok); stage = 1; continue; }
            if (stage < 2 && allowLower && /리$/.test(tok)) { out.push(tok); stage = 2; continue; }
            break;
        }
        const lower = out.length - (sido ? 1 : 0);
        if (sgg === 0 && !(isSejong(sido) && lower > 0)) return NO_REGION;
        return out.join(' ');
    }

    /** @param {unknown} v @returns {string} YYYY-MM-DD, 못 읽으면 '' */
    function ymd(v) {
        if (typeof v !== 'string' || v === '') return '';
        const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v.trim());
        if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
        const t = Date.parse(v);
        if (Number.isNaN(t)) return '';
        return new Date(t + 9 * 3600 * 1000).toISOString().slice(0, 10); // KST 업무일
    }

    /**
     * 2026년 이후 시료 버킷에서 farmerId가 있는 레코드만 읽는다.
     * @param {Storage} [storage] @returns {{ type: string, log: any }[]}
     */
    function readRecords(storage) {
        const s = storage || globalThis.localStorage;
        /** @type {{ type: string, log: any }[]} */ const out = [];
        const keys = [];
        for (let i = 0; i < s.length; i++) keys.push(s.key(i));
        for (const k of keys) {
            const m = k ? BUCKET.exec(k) : null;
            if (!m || Number(m[2]) < 2026) continue;
            let list;
            try { list = JSON.parse(/** @type {string} */ (s.getItem(/** @type {string} */ (k)))); } catch (e) { continue; }
            if (!Array.isArray(list)) continue;
            for (const log of list) if (log && typeof log === 'object' && log.farmerId) out.push({ type: m[1], log });
        }
        return out;
    }

    /**
     * 화면에 보일 후보(§2.2). 마스터에 같은 basis로 없는 ID는 뺀다.
     * @param {string[]} candidateIds @param {unknown} master @param {{ type: string, log: any }[]} records @param {string} basis
     */
    function buildCandidateViews(candidateIds, master, records, basis) {
        const list = Array.isArray(master) ? master : [];
        const views = [];
        for (const id of candidateIds) {
            const f = list.find((x) => x && x.id === id && x.basis === basis && !x.mergedInto);
            if (!f) continue;
            const mine = records.filter((r) => r.log.farmerId === id);
            const when = (/** @type {any} */ r) => ymd(r.log.date) || ymd(r.log.createdAt);
            const latest = mine.slice().sort((a, b) => (when(a) < when(b) ? 1 : when(a) > when(b) ? -1 : 0))[0];
            const addr = latest && (basis === 'producer' ? latest.log.producerAddress : latest.log.address);
            /** @type {Record<string, number>} */ const byType = {};
            for (const r of mine) byType[r.type] = (byType[r.type] || 0) + 1;
            const coName = latest && basis === 'producer' ? String(latest.log.name || '').trim() : '';
            views.push({
                id,
                name: String(f.name || ''),
                phoneMasked: basis === 'applicant' ? maskPhone(f.phoneDigits) : '',
                area: regionOf(addr || f.address),
                lastDate: latest ? when(latest) : '',
                coApplicant: coName && coName !== String(f.name || '') ? maskName(coName) : '',
                counts: basis === 'applicant' && mine.length
                    ? `접수 ${mine.length}건 · ${Object.entries(byType).map(([t, n]) => `${TYPE_LABELS[t]} ${n}`).join(', ')}`
                    : ''
            });
        }
        return views;
    }

    /**
     * @typedef {{ choice: string, confirmed: boolean, failed?: true } | { cancelled: true }} PickResult
     * choice: 'auto'(직원 결정 없음) | 'new'(새 농가 버튼) | 농가 ID
     * @param {{ reason: string, views: (ReturnType<typeof buildCandidateViews>[number] & { auto?: boolean,
     *   typeRelation?: string | null })[], defaultId?: string, returnFocus?: any }} model
     * @param {Document} [doc]
     * @returns {Promise<PickResult>}
     */
    function open(model, doc) {
        const d = doc || globalThis.document;
        return new Promise((resolve) => {
            let done = false;
            /** @type {HTMLElement | null} */ let root = null;
            /** @param {PickResult} v */
            const finish = (v) => {
                if (done) return;
                done = true;
                try {
                    if (root) root.remove();
                    if (model.returnFocus && typeof model.returnFocus.focus === 'function') model.returnFocus.focus();
                } catch (e) { /* 정리 실패도 결과는 낸다 */ }
                resolve(v);
            };
            try {
                root = build(d, model, finish);
                d.body.appendChild(root);
                const first = /** @type {HTMLInputElement | null} */ (root.querySelector('input[type="radio"]:checked')
                    || root.querySelector('input[type="radio"]'));
                if (first) first.focus();
            } catch (e) {
                finish({ choice: 'auto', confirmed: false, failed: true });
            }
        });
    }

    /**
     * @param {Document} d @param {any} model @param {(v: PickResult) => void} finish
     * @returns {HTMLElement}
     */
    function build(d, model, finish) {
        const el = (/** @type {string} */ tag, /** @type {string} */ cls, /** @type {string} */ text) => {
            const n = d.createElement(tag);
            if (cls) n.className = cls;
            if (text) n.textContent = text;
            return n;
        };
        const uid = `farmer-pick-${Date.now().toString(36)}`;
        const root = el('div', 'modal farmer-candidate-modal', '');
        root.setAttribute('role', 'dialog');
        root.setAttribute('aria-modal', 'true');
        root.setAttribute('aria-labelledby', `${uid}-title`);
        root.setAttribute('aria-describedby', `${uid}-why`);
        const overlay = el('div', 'modal-overlay', '');
        const content = el('div', 'modal-content modal-large', '');
        const header = el('div', 'modal-header', '');
        const title = el('h3', '', '같은 농가인지 확인해 주세요');
        title.id = `${uid}-title`;
        header.appendChild(title);
        const body = el('div', 'modal-body', '');
        const why = el('p', 'farmer-candidate-why', WHY[model.reason] || '비슷한 농가가 있습니다. 같은 농가라면 골라 주세요.');
        why.id = `${uid}-why`;
        const group = el('div', 'farmer-candidate-list', '');
        group.setAttribute('role', 'radiogroup');
        group.setAttribute('aria-label', '농가 선택');
        const option = (/** @type {string} */ value, /** @type {string[]} */ lines, /** @type {boolean} */ checked) => {
            const label = el('label', 'farmer-candidate-option', '');
            const input = /** @type {HTMLInputElement} */ (el('input', '', ''));
            input.type = 'radio';
            input.name = `${uid}-choice`;
            input.value = value;
            input.checked = checked;
            label.appendChild(input);
            const text = el('span', 'farmer-candidate-text', '');
            lines.forEach((line, i) => text.appendChild(el(i === 0 ? 'strong' : 'small', '', line)));
            label.appendChild(text);
            group.appendChild(label);
            return input;
        };
        const defaultId = model.defaultId || 'new';
        const autoScreen = defaultId !== 'new';
        const newOption = () => option('new', autoScreen
            ? ['새 농가로 등록', '위 농가들과 다른 농가면 고르세요.']
            : ['새 농가로 등록 (기본)', '후보와 다른 농가면 그대로 저장하세요.'], defaultId === 'new');
        if (!autoScreen) newOption();
        // 자동 연결 농가를 맨 위에
        const views = autoScreen ? [...model.views.filter((v) => v.auto), ...model.views.filter((v) => !v.auto)] : model.views;
        for (const v of views) {
            const head = `${v.name}${v.phoneMasked ? ` · ${v.phoneMasked}` : ''}`;
            const lines = [v.auto ? `${head} — 자동 연결 · 가장 먼저 등록 (기본)` : head];
            if (autoScreen && v.typeRelation && RELATION[v.typeRelation]) lines.push(RELATION[v.typeRelation]);
            lines.push(v.area, v.lastDate ? `최근 접수 ${v.lastDate}` : '최근 접수 정보 없음');
            if (v.coApplicant) lines.push(`함께 접수한 신청인 ${v.coApplicant}`);
            if (v.counts) lines.push(v.counts);
            lines.push(`농가 ID ${v.id}`);
            option(v.id, lines, v.id === defaultId);
        }
        if (autoScreen) newOption();
        body.appendChild(why);
        body.appendChild(group);
        const footer = el('div', 'modal-footer', '');
        const back = /** @type {HTMLButtonElement} */ (el('button', 'btn-cancel', '접수 화면으로 돌아가기'));
        back.type = 'button';
        const ok = /** @type {HTMLButtonElement} */ (el('button', 'btn-confirm',
            defaultId === 'new' ? '새 농가로 저장' : '선택한 농가에 묶어서 저장'));
        ok.type = 'button';
        footer.appendChild(back);
        footer.appendChild(ok);
        content.appendChild(header);
        content.appendChild(body);
        content.appendChild(footer);
        root.appendChild(overlay);
        root.appendChild(content);

        const selected = () => {
            const c = /** @type {HTMLInputElement | null} */ (group.querySelector('input:checked'));
            return c ? c.value : defaultId;
        };
        group.addEventListener('change', () => {
            ok.textContent = selected() === 'new' ? '새 농가로 저장' : '선택한 농가에 묶어서 저장';
        });
        const save = () => finish({ choice: selected(), confirmed: true });
        const dismiss = () => finish({ choice: 'auto', confirmed: false });
        ok.addEventListener('click', save);
        back.addEventListener('click', () => finish({ cancelled: true }));
        // 벽시계(Date)는 시각 보정으로 앞뒤로 뛴다 — 경과는 단조 시계로 잰다
        const openedAt = performance.now();
        const inGrace = () => performance.now() - openedAt < OUTSIDE_CLICK_GRACE_MS;
        // 무시하는 클릭이 포커스를 BODY 로 빼면 Esc·Tab 이 모달에 닿지 않는다
        overlay.addEventListener('mousedown', (e) => { if (inGrace()) e.preventDefault(); });
        overlay.addEventListener('click', () => {
            if (inGrace()) {
                const r = /** @type {HTMLElement | null} */ (group.querySelector('input:checked') || group.querySelector('input'));
                if (r && !root.contains(d.activeElement)) r.focus();
                return;
            }
            dismiss();
        });
        root.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') { e.preventDefault(); dismiss(); return; }
            if (e.key === 'Enter' && e.target !== back) { e.preventDefault(); save(); return; }
            if (e.key !== 'Tab') return;
            const items = [/** @type {HTMLElement} */ (group.querySelector('input:checked')) || group.querySelector('input'), back, ok]
                .filter(Boolean);
            const i = items.indexOf(/** @type {HTMLElement} */ (d.activeElement));
            const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : (i === -1 || i === items.length - 1 ? 0 : i + 1);
            e.preventDefault();
            /** @type {HTMLElement} */ (items[next]).focus();
        });
        return root;
    }

    /**
     * 후보를 보여 주고 직원 선택을 받는다. 화면 후보가 최소 건수 미만이면 모달 없이 「직원 결정 없음(auto)」 —
     * 확정이 최신 판정으로 다시 정한다. 처음 선택 = 자동 판정(reuse면 그 농가, new면 새 농가).
     * @param {{ current: { reason: string, action?: string, autoId?: string | null, candidateIds: string[], basis: string,
     *   typeRelations?: Record<string, string | null> } }} evidence
     * @param {{ basis: string, readMaster: () => unknown, readRecords?: () => { type: string, log: any }[],
     *   document?: Document, returnFocus?: any }} ctx
     * @returns {Promise<PickResult>}
     */
    async function pick(evidence, ctx) {
        try {
            const records = ctx.readRecords ? ctx.readRecords() : readRecords();
            const cur = evidence.current;
            const views = buildCandidateViews(cur.candidateIds, ctx.readMaster(), records, ctx.basis);
            const reuse = cur.action === 'reuse';
            const autoId = reuse ? cur.autoId : null;
            // 자동 농가가 화면에 없으면 기본을 정할 수 없다 — 새 농가를 기본으로 띄우면 Enter가 농가를 쪼갠다
            if (views.length < (reuse ? REUSE_MIN[cur.reason] || 1 : 1)
                || (reuse && !views.some((v) => v.id === autoId))) return { choice: 'auto', confirmed: false };
            const rel = cur.typeRelations || {};
            const shown = views.map((v) => ({ ...v, auto: v.id === autoId, typeRelation: rel[v.id] ?? null }));
            return await open({ reason: cur.reason, views: shown, defaultId: autoId || 'new', returnFocus: ctx.returnFocus },
                ctx.document);
        } catch (e) {
            return { choice: 'auto', confirmed: false, failed: true };
        }
    }

    window.FarmerCandidatePicker = { OUTSIDE_CLICK_GRACE_MS, pick, open, buildCandidateViews, readRecords, maskPhone, maskName, regionOf };
})();
