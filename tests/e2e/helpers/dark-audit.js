// SAMPL-1-214: 다크 모드 글자·배경 대비를 **화면에 실제로 그려진 값**에서 잰다.
//
// 규칙 파일을 읽어 판단하지 않는다. 라이트 모드 규칙이 명시도로 다크 규칙을 이겨
// (`tr:hover td.col-action` > `[data-theme=dark] .col-action`) 고정 칸이 흰색으로 돌아간
// 사고는 CSS 소스를 훑어서는 보이지 않는다 — 브라우저가 최종으로 고른 값만 정답이다.
//
// 측정 방식: 글자가 있는 모든 요소에 대해 조상으로 올라가며 배경을 알파 합성해
// 「실제로 글자 뒤에 있는 색」을 구하고 WCAG 대비를 계산한다.
//   - 투명 조상은 건너뛰고 불투명 층을 만나면 멈춘다. 끝까지 투명이면 canvas 흰색.
//   - `opacity`는 조상 것까지 곱해 글자색에 섞는다.
//   - gradient는 색 정지점마다 따로 재서 **가장 나쁜 값**을 쓴다.
//   - url() 이미지가 깔린 곳은 알 수 없으므로 `unknown`으로 따로 낸다(통과로 세지 않는다).
//
// ⚠️ 한계(재 보지 않았다): ::before/::after 가 그리는 배경·글자, 이미지 위 글자,
//    mix-blend-mode, backdrop-filter. 이런 곳은 스크린샷 눈 검토에 맡긴다.

/**
 * 페이지 안에서 실행된다 — 직렬화되므로 바깥 변수를 참조하지 않는다.
 * @param {{ scopeSelector?: string, minRatio?: number }} [opts]
 */
function auditInPage(opts) {
    // 범위 선택자에 걸리는 요소를 **전부** 잰다(첫 하나만 재면 둘째 배지·둘째 고정 칸의 결함이 통과한다)
    const scopes = (opts && opts.scopeSelector) ? Array.from(document.querySelectorAll(opts.scopeSelector)) : [document.body];
    const minRatio = (opts && opts.minRatio) || 3;
    /** @type {any[]} */
    const findings = [];
    if (!scopes.length) return findings;

    // 전환·애니메이션 도중 값(반투명 페이드, 색이 바뀌는 중)을 재면 거짓 양성이 나온다.
    // 끝난 상태로 고정하고 잰다. 이 스타일은 감사 때만 들어가고 앱 코드에는 남지 않는다.
    if (!document.getElementById('__audit-no-motion')) {
        const st = document.createElement('style');
        st.id = '__audit-no-motion';
        st.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}';
        document.head.appendChild(st);
    }

    const cv = document.createElement('canvas');
    cv.width = cv.height = 1;
    const cx = cv.getContext('2d', { willReadFrequently: true });

    /** @param {string} css @returns {[number,number,number,number]|null} */
    function parseColor(css) {
        if (!css || css === 'transparent') return [0, 0, 0, 0];
        let m = css.match(/^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+%?))?\s*\)$/);
        if (m) {
            let a = m[4] === undefined ? 1 : (m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
            return [parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]), a];
        }
        // color(srgb …)·oklch·color-mix 등: canvas가 sRGB로 풀어 준다
        if (!cx) return null;
        cx.clearRect(0, 0, 1, 1);
        cx.fillStyle = '#000';
        cx.fillStyle = css;
        cx.fillRect(0, 0, 1, 1);
        const d = cx.getImageData(0, 0, 1, 1).data;
        return [d[0], d[1], d[2], d[3] / 255];
    }
    /** @param {number[]} top @param {number[]} bottom */
    function over(top, bottom) {
        const a = top[3];
        return [
            top[0] * a + bottom[0] * (1 - a),
            top[1] * a + bottom[1] * (1 - a),
            top[2] * a + bottom[2] * (1 - a),
            1,
        ];
    }
    /** @param {number[]} c */
    function lum(c) {
        const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
        return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    }
    /** @param {number[]} a @param {number[]} b */
    function ratio(a, b) {
        const la = lum(a), lb = lum(b);
        return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    }
    /** @param {Element} el */
    function describe(el) {
        const parts = [];
        let cur = /** @type {Element|null} */ (el);
        for (let i = 0; cur && i < 4 && cur !== document.body; i++) {
            let s = cur.tagName.toLowerCase();
            if (cur.id) s += '#' + cur.id;
            else if (cur.classList.length) s += '.' + Array.from(cur.classList).slice(0, 3).join('.');
            parts.unshift(s);
            if (cur.id) break;
            cur = cur.parentElement;
        }
        return parts.join(' > ');
    }

    const canvasBase = (() => {
        for (const el of [document.documentElement, document.body]) {
            const c = parseColor(getComputedStyle(el).backgroundColor);
            if (c && c[3] > 0) return over(c, [255, 255, 255, 1]);
        }
        return [255, 255, 255, 1];
    })();

    /**
     * el 뒤에 깔린 색 후보들. gradient면 정지점별로 여러 개.
     * @param {Element} el
     * @returns {{ colors: number[][], unknown: boolean, source: string }}
     */
    function backdropOf(el) {
        /** @type {Element[]} */
        const chain = [];
        for (let cur = /** @type {Element|null} */ (el); cur; cur = cur.parentElement) chain.push(cur);
        // 위(가까운 것)에서 아래로 훑어 불투명 층까지 모은다
        /** @type {{c:number[], grad:number[][]|null, img:boolean, el:Element}[]} */
        const layers = [];
        let opaque = false;
        for (const node of chain) {
            const cs = getComputedStyle(node);
            const c = parseColor(cs.backgroundColor) || [0, 0, 0, 0];
            const bi = cs.backgroundImage;
            let grad = null;
            let img = false;
            if (bi && bi !== 'none') {
                if (/gradient\(/.test(bi)) {
                    const stops = (bi.match(/rgba?\([^)]*\)|#[0-9a-f]{3,8}\b/gi) || [])
                        .map(parseColor).filter(Boolean);
                    grad = /** @type {number[][]} */ (stops);
                    // 모든 정지점이 불투명이면 아래 층은 가려진다
                    if (grad.length && grad.every(s => s[3] >= 0.999)) opaque = true;
                } else if (c[3] < 0.999 && node.tagName !== 'SELECT'
                    && !(cs.backgroundRepeat === 'no-repeat' && !/cover|contain|100%/.test(cs.backgroundSize))) {
                    // 불투명 색 위의 url() 과 no-repeat 로 한 번만 박힌 작은 그림(화살표 아이콘)은 장식으로 본다.
                    // 색이 없는 곳에 깔리거나 면을 덮는 이미지만 「모름」.
                    img = true;
                }
            }
            if (c[3] > 0 || grad || img) layers.push({ c, grad, img, el: node });
            if (c[3] >= 0.999) { opaque = true; }
            if (opaque) break;
        }
        let unknown = false;
        // 바닥부터 합성
        /** @type {number[][]} */
        let bases = [opaque ? [0, 0, 0, 1] : canvasBase];
        let source = '';
        for (let i = layers.length - 1; i >= 0; i--) {
            const L = layers[i];
            if (L.c[3] > 0) {
                bases = bases.map(b => over(L.c, b));
                source = describe(L.el);
            }
            if (L.grad && L.grad.length) {
                /** @type {number[][]} */
                const next = [];
                bases.forEach(b => L.grad.forEach(s => next.push(over(s, b))));
                bases = next;
                source = describe(L.el) + ' (gradient)';
            }
            if (L.img) { unknown = true; source = describe(L.el) + ' (image)'; }
        }
        return { colors: bases, unknown, source };
    }

    /** @param {Element} el */
    function effectiveOpacity(el) {
        let o = 1;
        for (let cur = /** @type {Element|null} */ (el); cur; cur = cur.parentElement) {
            o *= parseFloat(getComputedStyle(cur).opacity || '1');
        }
        return o;
    }
    /** @param {Element} el */
    function isShown(el) {
        for (let cur = /** @type {Element|null} */ (el); cur; cur = cur.parentElement) {
            const cs = getComputedStyle(cur);
            if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
            if (cur.tagName === 'DETAILS' && !(/** @type {HTMLDetailsElement} */ (cur)).open
                && el.tagName !== 'SUMMARY' && !el.closest('summary')) return false;
        }
        const r = el.getBoundingClientRect();
        return r.width > 0.5 && r.height > 0.5;
    }
    /** 글자가 실제로 잘려 나가 안 보이는지(조상 overflow 바깥) — 보이지 않는 것은 재지 않는다 */
    /** @param {Element} el */
    function clippedAway(el) {
        const r = el.getBoundingClientRect();
        for (let cur = el.parentElement; cur && cur !== document.body; cur = cur.parentElement) {
            const cs = getComputedStyle(cur);
            if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
            const pr = cur.getBoundingClientRect();
            if (r.right <= pr.left || r.left >= pr.right || r.bottom <= pr.top || r.top >= pr.bottom) return true;
        }
        return false;
    }

    /** @param {Element} el @param {string} kind @param {string} text @param {number[]} fg0 @param {string} fgCss */
    function check(el, kind, text, fg0, fgCss) {
        const cs = getComputedStyle(el);
        const bd = backdropOf(el);
        const op = effectiveOpacity(el);
        if (op < 0.05) return; // 투명해서 안 보이는 것(호버 때만 뜨는 툴팁 등)은 재지 않는다
        const size = parseFloat(cs.fontSize) || 16;
        const weight = parseInt(cs.fontWeight, 10) || 400;
        const large = size >= 24 || (size >= 18.66 && weight >= 700);
        const need = large ? Math.min(minRatio, 3) : minRatio;
        if (bd.unknown) {
            findings.push({ kind: 'unknown-backdrop', el: describe(el), text, fg: fgCss, bg: bd.source, ratio: null, size, weight });
            return;
        }
        let worst = Infinity;
        let worstBg = bd.colors[0];
        let worstFg = fg0;
        bd.colors.forEach(b => {
            // 글자색에 알파가 있으면 배경과 섞는다. opacity는 글자에만 곱한다(배경은 별개 층).
            const a = fg0[3] * op;
            const fg = over([fg0[0], fg0[1], fg0[2], a], b);
            const r = ratio(fg, b);
            if (r < worst) { worst = r; worstBg = b; worstFg = fg; }
        });
        if (worst < need) {
            const r = el.getBoundingClientRect();
            findings.push({
                kind,
                el: describe(el),
                text: text.slice(0, 40),
                fg: `rgb(${worstFg.slice(0, 3).map(Math.round)})`,
                bg: `rgb(${worstBg.slice(0, 3).map(Math.round)})`,
                bgFrom: bd.source,
                ratio: Math.round(worst * 100) / 100,
                size, weight,
                rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
            });
        }
    }

    scopes.forEach((scope) => {
        // 1) 글자 노드
        const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
        const seen = new Set();
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            const t = (n.nodeValue || '').trim();
            if (!t) continue;
            const el = n.parentElement;
            if (!el || seen.has(el)) continue;
            if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'OPTION', 'TEXTAREA'].includes(el.tagName)) continue;
            seen.add(el);
            // 색 이모지는 글자색이 적용되지 않는다. ✔ ✖ ⚠ ✓ ✕ 같은 글자꼴 기호는 color 를 따르므로 건너뛰면 안 된다
            // (예전 정규식은 ✔·✖·⚠ 를 이모지로 보고 통째로 건너뛰었다). 건너뛰는 것은 색 이모지뿐이다:
            // 이모지 표시가 기본인 것, VS16(FE0F)이 붙은 것, 글자꼴이 없어 이모지 폰트로 그려지는 astral 기호.
            const COLOR_EMOJI = /\p{Emoji_Presentation}|\p{Emoji}\uFE0F|[\u{1F000}-\u{1FAFF}]|[\u200D\u20E3\uFE0F]/gu;
            if (!t.replace(COLOR_EMOJI, '').trim()) continue;
            if (!isShown(el) || clippedAway(el)) continue;
            const cs = getComputedStyle(el);
            const fg = parseColor(cs.color);
            if (!fg) continue;
            // -webkit-text-fill-color 가 color 를 덮는다(그라디언트 글자 등)
            const fill = parseColor(cs.webkitTextFillColor);
            check(el, 'text', t, fill && fill[3] > 0 ? fill : fg, cs.color);
        }
        // 2) 입력칸의 값·placeholder
        [scope, ...Array.from(scope.querySelectorAll('input, textarea, select'))].filter((e) => e.matches('input, textarea, select')).forEach((el) => {
            const inp = /** @type {HTMLInputElement} */ (el);
            if (!isShown(el) || clippedAway(el)) return;
            if (['checkbox', 'radio', 'hidden', 'file', 'range', 'color'].includes(inp.type)) return;
            const cs = getComputedStyle(el);
            const fg = parseColor(cs.color);
            if (!fg) return;
            let shown = '';
            if (el.tagName === 'SELECT') {
                const sel = /** @type {HTMLSelectElement} */ (el);
                shown = sel.selectedOptions[0] ? (sel.selectedOptions[0].textContent || '').trim() : '';
            } else {
                shown = inp.value || '';
            }
            if (shown) check(el, 'input-value', shown, fg, cs.color);
            if (inp.placeholder && !inp.value) {
                const pc = parseColor(getComputedStyle(el, '::placeholder').color);
                if (pc) check(el, 'placeholder', inp.placeholder, pc, getComputedStyle(el, '::placeholder').color);
            }
        });
        // 3) 선택지(option) — 열린 목록 배경은 select 의 것이 아니라 option 의 것이다
        [scope, ...Array.from(scope.querySelectorAll('select'))].filter((e) => e.tagName === 'SELECT').forEach((el) => {
            if (!isShown(el) || clippedAway(el)) return;
            Array.from(/** @type {HTMLSelectElement} */ (el).options).slice(0, 3).forEach((o) => {
                const cs = getComputedStyle(o);
                const fg = parseColor(cs.color);
                const bg = parseColor(cs.backgroundColor);
                if (!fg || !bg) return;
                // option 배경이 투명이면 브라우저가 select 배경을 쓴다
                const base = bg[3] > 0.99 ? bg : over(bg, backdropOf(el).colors[0]);
                const r = ratio(over(fg, base), base);
                if (r < minRatio) {
                    findings.push({ kind: 'option', el: describe(el), text: (o.textContent || '').trim().slice(0, 30),
                        fg: cs.color, bg: cs.backgroundColor, ratio: Math.round(r * 100) / 100, size: parseFloat(cs.fontSize), weight: 400 });
                }
            });
        });
        // 4) 흰 판 — 글자 대비가 통과해도 다크 화면에 흰 덩어리가 박힌 것은 따로 낸다(검토용)
        // 범위 루트 자신도 본다 — `.modal-content`·`td.col-action` 같은 한 요소를 겨눠 쓸 때 그 바탕이 대상이다
        [scope, ...Array.from(scope.querySelectorAll('*'))].forEach((el) => {
            if (!isShown(el) || clippedAway(el)) return;
            if (effectiveOpacity(el) < 0.05) return; // 호버 때만 뜨는 툴팁 등
            const cs = getComputedStyle(el);
            const c = parseColor(cs.backgroundColor);
            if (!c || c[3] < 0.95) return;
            const r = el.getBoundingClientRect();
            if (r.width * r.height < 900) return;
            // 뒤집힌 밝은 바탕이 설계인 곳: 호버 툴팁 라벨, 인쇄 미리보기 종이(출력색이라 바꾸지 않는다)
            if (el.closest('.util-btn-label, .action-btn-label, .nav-btn-label, .label-preview, .label-sheet')) return;
            if (lum(c) > 0.55) {
                findings.push({ kind: 'light-surface', el: describe(el), text: '', fg: '', bg: cs.backgroundColor,
                    ratio: null, size: 0, weight: 0, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] });
            }
        });
    });
    return findings;
}

/**
 * 다크 모드를 켜고 현재 화면을 잰다.
 * @param {import('@playwright/test').Page} page
 * @param {{ scopeSelector?: string, minRatio?: number, includeLightSurface?: boolean }} [opts]
 */
async function auditDark(page, opts = {}) {
    const found = await page.evaluate(auditInPage, { scopeSelector: opts.scopeSelector, minRatio: opts.minRatio });
    const out = found.filter((f) => opts.includeLightSurface || f.kind !== 'light-surface');
    // 같은 요소·같은 종류는 한 번만
    const seen = new Set();
    return out.filter((f) => {
        const k = `${f.kind}|${f.el}|${f.text}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
    });
}

/** 보고용 한 줄 */
function formatFinding(f) {
    return `[${f.kind}] ${f.el} "${f.text}" fg=${f.fg} bg=${f.bg}${f.bgFrom ? ` (from ${f.bgFrom})` : ''} ratio=${f.ratio}`;
}

module.exports = { auditInPage, auditDark, formatFinding };
