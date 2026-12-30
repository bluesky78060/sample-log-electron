// @ts-check
/**
 * 공용 날짜 입력 (SAMPL-1-194). `<input type="date" data-date-field>` 를 년-월-일 텍스트 입력 + 달력 버튼으로 바꾼다.
 * native date 칸의 순서는 Chromium 로케일이 정해 앱이 고칠 수 없다(조사: docs-internal/ai-pm/SAMPL-1-194).
 * 계약: 원래 요소(id·name·required·label)를 그대로 쓰고 type 만 text 로 바꾼다. 화면 글자 = ISO 이므로 FormData 도 ISO 다.
 * 인스턴스의 value/valueAsDate/valueAsNumber 는 native date 와 같게 동작한다 — 완성되지 않았거나 없는 날짜면 ''/null.
 * 잘못된 글자가 FormData 로 새는 길은 setCustomValidity(requestSubmit·checkValidity)와
 * BaseSampleManager.runGuardedSubmit 의 reportInvalid 가 막는다.
 * @global window.DateField
 */
(function () {
    'use strict';

    const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
    const MSG_INVALID = '날짜를 yyyy-mm-dd 형식의 실제 날짜로 입력하세요. (예: 2026-12-14)';
    const valueDesc = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'));
    /** @param {HTMLInputElement} el */
    const rawOf = (el) => /** @type {string} */ (valueDesc.get?.call(el));
    /** @param {HTMLInputElement} el @param {string} v */
    const setRaw = (el, v) => valueDesc.set?.call(el, v);

    /** @param {number} y @param {number} m 1~12 */
    function daysInMonth(y, m) {
        return new Date(Date.UTC(y, m, 0)).getUTCDate();
    }

    /** 실제로 있는 날짜의 yyyy-mm-dd 인가 @param {unknown} s */
    function isValidISO(s) {
        if (typeof s !== 'string') return false;
        const m = ISO.exec(s);
        if (!m) return false;
        const y = +m[1], mo = +m[2], d = +m[3];
        return y >= 1 && mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo);
    }

    /** @param {string} digits */
    function formatDigits(digits) {
        const d = digits.slice(0, 8);
        let out = d.slice(0, 4);
        if (d.length > 4) out += '-' + d.slice(4, 6);
        if (d.length > 6) out += '-' + d.slice(6, 8);
        return out;
    }

    const MAX = [4, 2, 2];

    /**
     * 입력 중인 글자 정리. 구분자가 없으면 숫자만 친 것으로 보고 하이픈을 넣는다(`20261214` → `2026-12-14`).
     * 구분자가 있으면 **사용자가 나눈 칸을 그대로 둔다** — 구분자 종류만 `-` 로 바꾸고 패딩하지 않는다.
     * 입력 중에 한 자리 월을 닫힌 것으로 보고 0 을 채우면, 월을 선택해 `11` 을 칠 때 첫 `1` 뒤에 `01` 이 되어 다른 날짜로 저장됐다(SAMPL-1-194 F1).
     * 한 칸이 넘쳤고 그 앞 칸이 모두 찼을 때만 숫자를 앞에서부터 다시 채운다(구분자를 지운 경우) — 앞 칸 뜻이 바뀌지 않는다.
     * @param {string} raw
     */
    function normalizeTyping(raw) {
        // 빈 칸도 칸이다: 월을 지운 `2026--14`·연도를 지운 `-12-14` 를 합치면 다음 숫자가 다른 칸으로 흘러간다
        const t = String(raw ?? '').replace(/\s+/g, '').replace(/\D/g, '-');
        if (!/\d/.test(t)) return '';
        if (!t.includes('-')) return formatDigits(t);
        const groups = t.split('-');
        const tail = groups[groups.length - 1] === '' ? groups.pop() : null;
        const over = groups.findIndex((g, i) => i < 3 && g.length > MAX[i]);
        if (over >= 0 && groups.slice(0, over).every((g, i) => g.length === MAX[i])) {
            return formatDigits(groups.join(''));
        }
        // 세 칸이 다 찬 뒤의 구분자는 버린다(`2026. 12. 14.`)
        return groups.join('-') + (tail !== null && groups.length < 3 ? '-' : '');
    }

    /** 편집을 마친 글자 — 세 칸이면 한 자리 월·일을 두 자리로(`2026-1-5` → `2026-01-05`) @param {string} raw */
    function normalizeFinal(raw) {
        const t = normalizeTyping(raw);
        const groups = t.split('-');
        if (groups.length !== 3 || groups[0].length !== 4) return t;
        return groups.map((g, i) => (i > 0 && g.length === 1 ? '0' + g : g)).join('-');
    }

    /** 완성된 날짜면 ISO, 아니면 null @param {unknown} v */
    function toISO(v) {
        if (v == null || v === '') return null;
        const s = normalizeFinal(String(v));
        return isValidISO(s) ? s : null;
    }

    /** @param {HTMLInputElement} el @returns {string} 비었으면 '' */
    function problemOf(el) {
        const raw = rawOf(el);
        if (raw === '') return '';
        if (!isValidISO(raw)) return MSG_INVALID;
        const min = el.getAttribute('min');
        const max = el.getAttribute('max');
        if (min && isValidISO(min) && raw < min) return `${min} 이후 날짜를 입력하세요.`;
        if (max && isValidISO(max) && raw > max) return `${max} 이전 날짜를 입력하세요.`;
        return '';
    }

    /** @param {HTMLInputElement} el */
    function refresh(el) {
        const p = problemOf(el);
        el.setCustomValidity(p);
        const bad = p !== '';
        el.classList.toggle('date-field-invalid', bad);
        if (bad) el.setAttribute('aria-invalid', 'true');
        else el.removeAttribute('aria-invalid');
        return !bad;
    }

    /** @param {HTMLInputElement} el */
    function labelOf(el) {
        const label = el.labels?.[0]?.textContent?.replace(/\*/g, '').replace(/\s+/g, ' ').trim();
        return label || el.getAttribute('title') || el.getAttribute('aria-label') || '날짜';
    }

    function pickerSupported() {
        return typeof HTMLInputElement.prototype.showPicker === 'function';
    }

    /** @param {HTMLInputElement} el @param {string} type */
    function fire(el, type) {
        el.dispatchEvent(new Event(type, { bubbles: true }));
    }

    /** @param {string} message */
    function notify(message) {
        if (typeof window.showToast === 'function') window.showToast(message, 'error');
    }

    /** @param {HTMLInputElement} el */
    function defineValueProps(el) {
        Object.defineProperty(el, 'value', {
            configurable: true,
            get() { const raw = rawOf(el); return isValidISO(raw) ? raw : ''; },
            set(v) { setRaw(el, toISO(v) || ''); lastRaw.set(el, rawOf(el)); refresh(el); }
        });
        // native date 와 같다: UTC 자정 기준. 「오늘」을 넣을 때 `valueAsDate = new Date()` 를 쓰면 KST 0~9시에 전날이 된다 — `BaseSampleManager.today()` 를 쓴다 (SAMPL-1-225)
        Object.defineProperty(el, 'valueAsDate', {
            configurable: true,
            get() {
                const m = ISO.exec(el.value);
                return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
            },
            set(d) {
                if (d == null) { el.value = ''; return; }
                if (!(d instanceof Date)) throw new TypeError('valueAsDate는 Date 또는 null이어야 합니다.');
                el.value = isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
            }
        });
        Object.defineProperty(el, 'valueAsNumber', {
            configurable: true,
            get() { const d = el.valueAsDate; return d ? d.getTime() : NaN; },
            set(n) { el.valueAsDate = Number.isFinite(n) ? new Date(n) : null; }
        });
    }

    const MAX_DIGITS = 8;
    /** 직전 입력 상태 — 숫자 8자를 넘는 입력을 되돌릴 기준 @type {WeakMap<HTMLInputElement, string>} */
    const lastRaw = new WeakMap();
    /** @param {string} s */
    const digitCount = (s) => s.replace(/\D/g, '').length;

    /**
     * maxlength 를 쓰지 않는다: native 길이 제한은 마스크보다 먼저 붙여넣기를 자르고(F2), 칸을 교체하는 두 번째 키를 막았다(F1).
     * 대신 숫자가 8자를 넘으면 그 입력 전체를 되돌린다 — 꽉 찬 칸에 끼운 숫자가 뒷자리를 밀어내 다른 날짜가 되지 않게.
     * @param {HTMLInputElement} el @param {InputEvent} e
     */
    function onInput(el, e) {
        if (e.isComposing) return; // 조합이 끝나면(compositionend) 다시 부른다
        const raw = rawOf(el);
        const caret = el.selectionStart ?? raw.length;
        const prev = lastRaw.get(el) ?? '';
        if (digitCount(raw) > MAX_DIGITS) {
            setRaw(el, prev);
            const back = Math.max(0, Math.min(prev.length, caret - (raw.length - prev.length)));
            try { el.setSelectionRange(back, back); } catch { /* 포커스 없는 요소 */ }
            return;
        }
        const next = normalizeTyping(raw);
        if (next !== raw) {
            setRaw(el, next);
            const digitsBefore = digitCount(raw.slice(0, caret));
            let pos = next.length;
            if (caret < raw.length) {
                pos = 0;
                for (let seen = 0; pos < next.length && seen < digitsBefore; pos++) if (/\d/.test(next[pos])) seen++;
                // 구분자만 Delete 로 지웠는데 다시 채워졌으면 커서를 그 뒤로 넘겨 다음 Delete 가 숫자를 지우게 한다
                if (e.inputType === 'deleteContentForward' && next === prev && next[pos] === '-') pos++;
            }
            try { el.setSelectionRange(pos, pos); } catch { /* 포커스 없는 요소 */ }
        }
        lastRaw.set(el, rawOf(el));
        // 입력 중에는 빨간 표시를 하지 않는다 — 완성되면 바로 풀고, 틀린 것은 change(포커스 이탈)에서 알린다
        if (problemOf(el) === '') refresh(el);
        else el.setCustomValidity(problemOf(el));
    }

    /** 편집 종료(change·제출 가드): 한 자리 월·일 패딩 후 검사 @param {HTMLInputElement} el */
    function finish(el) {
        const done = normalizeFinal(rawOf(el));
        if (done !== rawOf(el)) setRaw(el, done);
        lastRaw.set(el, rawOf(el));
        return refresh(el);
    }

    /** 같은 칸·같은 글자·같은 안내를 짧은 시간에 두 번 띄우지 않는다(이탈 change 직후 제출 가드, F3) @type {WeakMap<HTMLInputElement, {key: string, at: number}>} */
    const lastNotice = new WeakMap();
    const NOTICE_DEDUPE_MS = 2000;
    /** @param {HTMLInputElement} el */
    function notifyFor(el) {
        const msg = problemOf(el);
        const key = rawOf(el) + '\u0000' + msg;
        const seen = lastNotice.get(el);
        const now = Date.now();
        if (seen && seen.key === key && now - seen.at < NOTICE_DEDUPE_MS) return;
        lastNotice.set(el, { key, at: now });
        notify(msg);
    }

    /**
     * @param {HTMLInputElement} el
     * @returns {HTMLInputElement}
     */
    function upgrade(el) {
        if (el.dataset.dateFieldReady === '1') return el;
        const initial = toISO(rawOf(el)) || '';
        el.type = 'text';
        el.dataset.dateFieldReady = '1';
        el.setAttribute('inputmode', 'numeric');
        el.setAttribute('autocomplete', 'off');
        el.removeAttribute('maxlength');
        if (!el.getAttribute('placeholder')) el.setAttribute('placeholder', 'yyyy-mm-dd');
        el.classList.add('date-field-input');
        defineValueProps(el);
        setRaw(el, initial);
        lastRaw.set(el, initial);

        const wrap = document.createElement('span');
        wrap.className = 'date-field';
        el.parentNode?.insertBefore(wrap, el);
        wrap.appendChild(el);

        const picker = document.createElement('input');
        picker.type = 'date';
        picker.className = 'date-field-picker';
        picker.tabIndex = -1;
        picker.setAttribute('aria-hidden', 'true');
        picker.dataset.dateFieldPicker = '1';
        wrap.appendChild(picker);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'date-field-btn';
        btn.setAttribute('aria-label', `${labelOf(el)} 달력에서 선택`);
        btn.title = '달력에서 선택';
        const icon = document.createElement('span');
        icon.className = 'material-icons-outlined';
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = 'calendar_today';
        btn.appendChild(icon);
        btn.hidden = !pickerSupported();
        wrap.appendChild(btn);

        const openPicker = () => {
            if (el.disabled || el.readOnly || !pickerSupported()) return;
            picker.value = el.value;
            const min = el.getAttribute('min'); const max = el.getAttribute('max');
            if (min) picker.min = min; else picker.removeAttribute('min');
            if (max) picker.max = max; else picker.removeAttribute('max');
            try { picker.showPicker(); } catch { el.focus(); }
        };
        btn.addEventListener('click', openPicker);
        picker.addEventListener('change', () => {
            if (!isValidISO(picker.value) || picker.value === el.value) return;
            el.value = picker.value;
            fire(el, 'input');
            fire(el, 'change');
            el.focus();
        });

        el.addEventListener('input', (e) => onInput(el, /** @type {InputEvent} */ (e)));
        el.addEventListener('compositionend', () => onInput(el, /** @type {any} */ ({ isComposing: false, inputType: 'insertCompositionText' })));
        el.addEventListener('change', () => {
            if (!finish(el)) notifyFor(el);
        });
        el.addEventListener('keydown', (e) => {
            if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); openPicker(); }
        });
        el.form?.addEventListener('reset', () => setTimeout(() => { lastRaw.set(el, rawOf(el)); refresh(el); }, 0));

        refresh(el);
        return el;
    }

    /** @param {ParentNode} [root] */
    function upgradeAll(root = document) {
        const list = /** @type {NodeListOf<HTMLInputElement>} */ (root.querySelectorAll('input[data-date-field]'));
        list.forEach(upgrade);
        return list.length;
    }

    /**
     * root 안의 날짜칸 중 첫 잘못된 칸에 포커스를 주고 알린다.
     * @param {ParentNode | null | undefined} root
     * @returns {boolean} 모두 정상이면 true
     */
    function reportInvalid(root) {
        if (!root) return true;
        const list = /** @type {NodeListOf<HTMLInputElement>} */ (root.querySelectorAll('input[data-date-field-ready="1"]'));
        for (const el of list) {
            if (el.disabled) continue;
            if (!finish(el)) {
                notifyFor(el);
                el.focus();
                return false;
            }
        }
        return true;
    }

    function start() {
        upgradeAll(document);
        if (typeof MutationObserver === 'function' && document.body) {
            new MutationObserver((records) => {
                for (const r of records) r.addedNodes.forEach((n) => {
                    if (n.nodeType !== 1) return;
                    const node = /** @type {Element} */ (n);
                    if (node.matches('input[data-date-field]')) upgrade(/** @type {HTMLInputElement} */ (node));
                    else upgradeAll(node);
                });
            }).observe(document.body, { childList: true, subtree: true });
        }
    }

    window.DateField = { upgrade, upgradeAll, reportInvalid, isValidISO, normalizeTyping, normalizeFinal, toISO, MSG_INVALID };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
})();
